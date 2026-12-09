import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { hasPermission } from '../auth/permissions.js';
import { AppError, errors } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import {
  deductStockBalance,
  findActiveCashAccount,
  findCashAccountById,
  findOriginalSaleCashMovement,
  getSaleRow,
  getSaleVoidRow,
  incrementStockBalance,
  insertCashMovement,
  insertSale,
  insertSaleItem,
  insertSaleVoid,
  insertStockMovement,
  listSaleItems,
  listSaleItemsWithProduct,
  listSales,
  lockActiveCosts,
  lockProducts,
  lockSaleRow,
  lockStockBalances,
  markSaleVoid,
  nextInvoiceSequence,
} from '../repositories/sales.js';
import { getSettings, lockSettings } from '../repositories/settings.js';
import { serializeSale, serializeSaleListRow, serializeSaleVoid } from '../serializers/sale.js';
import { writeAudit } from '../utils/audit.js';
import { businessDate } from '../utils/date.js';
import { hashPayload, runIdempotent } from '../utils/idempotency.js';

function safeMultiply(left, right, field) {
  const value = left * right;
  if (!Number.isSafeInteger(value)) {
    throw errors.unprocessable(
      ErrorCodes.INVALID_BUSINESS_RULE,
      'Nilai transaksi melebihi batas aman',
      [{ field, code: 'OVERFLOW', message: 'Nilai terlalu besar' }],
    );
  }
  return value;
}

function mergeItems(items) {
  const merged = new Map();
  for (const item of items) {
    merged.set(item.product_id, (merged.get(item.product_id) ?? 0) + item.qty);
  }

  return [...merged.entries()]
    .map(([product_id, qty]) => ({ product_id, qty }))
    .sort((left, right) => left.product_id.localeCompare(right.product_id));
}

async function performCheckout(tx, { profile, body, requestId }) {
  const settings = await lockSettings(tx);
  if (!settings) {
    throw errors.serviceUnavailable('Konfigurasi bisnis belum tersedia');
  }

  const enabledMethods = Array.isArray(settings.payment_methods)
    ? settings.payment_methods
    : [];
  if (!enabledMethods.includes(body.payment_method)) {
    throw errors.unprocessable(
      ErrorCodes.INVALID_BUSINESS_RULE,
      'Metode pembayaran tidak aktif',
      [
        {
          field: 'payment_method',
          code: 'PAYMENT_METHOD_DISABLED',
          message: `Metode aktif: ${enabledMethods.join(', ')}`,
        },
      ],
    );
  }

  if (body.ktm && settings.ktm_enabled !== true) {
    throw errors.unprocessable(
      ErrorCodes.INVALID_BUSINESS_RULE,
      'Diskon KTM sedang tidak aktif',
      [{ field: 'ktm', code: 'KTM_DISABLED', message: 'Hubungi owner' }],
    );
  }

  const items = mergeItems(body.items);
  const productIds = items.map((item) => item.product_id);
  const products = await lockProducts(tx, productIds);
  const productById = new Map(products.map((product) => [product.id, product]));

  const missingProducts = items.filter((item) => !productById.has(item.product_id));
  if (missingProducts.length > 0) {
    throw new AppError(
      404,
      ErrorCodes.NOT_FOUND,
      'Produk tidak ditemukan',
      missingProducts.map((item) => ({
        field: 'items',
        code: 'NOT_FOUND',
        message: `Produk ${item.product_id} tidak ditemukan`,
        product_id: item.product_id,
      })),
    );
  }

  for (const item of items) {
    const product = productById.get(item.product_id);
    if (!product.active) {
      throw errors.conflict(ErrorCodes.INVALID_STATUS, 'Produk tidak aktif', [
        {
          field: 'items',
          code: 'INVALID_STATUS',
          message: `Produk ${product.name} tidak aktif`,
          product_id: product.id,
        },
      ]);
    }
    if (item.qty > 1000) {
      throw errors.invalidRequest('Jumlah per produk melebihi batas', [
        {
          field: 'items',
          code: 'QTY_LIMIT',
          message: 'Maksimal 1000 botol per produk',
          product_id: product.id,
        },
      ]);
    }
  }

  const costs = await lockActiveCosts(tx, productIds);
  const costByProduct = new Map(costs.map((cost) => [cost.product_id, cost]));
  const missingCosts = items.filter((item) => !costByProduct.has(item.product_id));
  if (missingCosts.length > 0) {
    throw errors.unprocessable(
      ErrorCodes.HPP_NOT_APPROVED,
      'HPP produk belum disetujui owner',
      missingCosts.map((item) => ({
        field: 'items',
        code: ErrorCodes.HPP_NOT_APPROVED,
        message: 'HPP belum approved',
        product_id: item.product_id,
        product_name: productById.get(item.product_id).name,
      })),
    );
  }

  const inventoryEnabled = settings.inventory_mode === 'ENABLED';
  const trackedItems = items.filter(
    (item) => inventoryEnabled && productById.get(item.product_id).inventory_enabled,
  );

  if (trackedItems.length > 0) {
    const balances = await lockStockBalances(
      tx,
      trackedItems.map((item) => item.product_id),
    );
    const balanceByProduct = new Map(
      balances.map((balance) => [balance.product_id, balance]),
    );

    const unconfigured = trackedItems.filter(
      (item) => !balanceByProduct.has(item.product_id),
    );
    if (unconfigured.length > 0) {
      throw errors.unprocessable(
        ErrorCodes.INVENTORY_NOT_CONFIGURED,
        'Saldo stok belum dikonfigurasi owner',
        unconfigured.map((item) => ({
          field: 'items',
          code: ErrorCodes.INVENTORY_NOT_CONFIGURED,
          message: 'Opening balance belum disetujui',
          product_id: item.product_id,
        })),
      );
    }

    for (const item of trackedItems) {
      const available = new Decimal(balanceByProduct.get(item.product_id).qty_on_hand);
      if (available.lt(item.qty)) {
        throw errors.conflict(ErrorCodes.INSUFFICIENT_STOCK, 'Stok tidak mencukupi', [
          {
            field: 'items',
            code: ErrorCodes.INSUFFICIENT_STOCK,
            message: 'Stok tidak mencukupi',
            product_id: item.product_id,
            available: available.toNumber(),
            requested: item.qty,
          },
        ]);
      }
    }
  }

  const ktmRate = body.ktm ? Number(settings.ktm_discount_per_unit) : 0;
  let subtotal = 0;
  let discountTotal = 0;

  const lines = items.map((item) => {
    const product = productById.get(item.product_id);
    const cost = costByProduct.get(item.product_id);
    const unitPrice = Number(product.price);
    const lineGross = safeMultiply(item.qty, unitPrice, 'items');
    const unitDiscount = ktmRate > 0 ? Math.min(ktmRate, unitPrice) : 0;
    const discount = safeMultiply(item.qty, unitDiscount, 'items');
    subtotal += lineGross;
    discountTotal += discount;

    return {
      product_id: product.id,
      product_name_snapshot: product.name,
      qty: item.qty,
      unit_price: unitPrice,
      unit_cost: String(cost.unit_cost),
      cost_version_id: cost.id,
      discount,
      line_total: lineGross - discount,
      tracked: trackedItems.some((tracked) => tracked.product_id === product.id),
    };
  });

  if (!Number.isSafeInteger(subtotal) || !Number.isSafeInteger(discountTotal)) {
    throw errors.unprocessable(
      ErrorCodes.INVALID_BUSINESS_RULE,
      'Total transaksi melebihi batas aman',
    );
  }

  const total = subtotal - discountTotal;
  if (body.expected_total !== total) {
    throw errors.conflict(ErrorCodes.PRICE_CHANGED, 'Harga atau diskon berubah. Konfirmasi ulang.', [
      {
        field: 'expected_total',
        code: 'TOTAL_CHANGED',
        message: 'Total baru tersedia',
        current_total: total,
      },
    ]);
  }

  let amountReceived = null;
  let changeAmount = null;

  if (body.payment_method === 'CASH') {
    if (body.amount_received === undefined) {
      throw errors.invalidRequest('amount_received wajib untuk pembayaran CASH', [
        { field: 'amount_received', code: 'REQUIRED', message: 'Isi uang diterima' },
      ]);
    }
    if (body.amount_received < total) {
      throw errors.unprocessable(
        ErrorCodes.INSUFFICIENT_PAYMENT,
        'Pembayaran tunai kurang',
        [
          {
            field: 'amount_received',
            code: ErrorCodes.INSUFFICIENT_PAYMENT,
            message: 'Uang diterima kurang dari total',
            required: total,
            received: body.amount_received,
          },
        ],
      );
    }
    amountReceived = body.amount_received;
    changeAmount = amountReceived - total;
  } else {
    if (body.payment_confirmed !== true) {
      throw errors.unprocessable(
        ErrorCodes.PAYMENT_NOT_CONFIRMED,
        'Pembayaran non-tunai harus dikonfirmasi',
      );
    }
    if (body.amount_received !== undefined) {
      throw errors.invalidRequest('amount_received hanya untuk pembayaran CASH', [
        {
          field: 'amount_received',
          code: 'NOT_APPLICABLE',
          message: 'Hapus amount_received untuk pembayaran non-tunai',
        },
      ]);
    }
  }

  const now = new Date();
  const date = businessDate(now, settings.timezone);
  const sequence = await nextInvoiceSequence(tx, date);
  const invoiceNo = `TT-${date.replaceAll('-', '')}-${String(sequence).padStart(4, '0')}`;
  const saleId = randomUUID();

  await insertSale(tx, {
    id: saleId,
    invoice_no: invoiceNo,
    cashier_id: profile.id,
    business_date: date,
    subtotal,
    discount_total: discountTotal,
    total,
    payment_method: body.payment_method,
    amount_received: amountReceived,
    change_amount: changeAmount,
    ktm: body.ktm,
  });

  for (const line of lines) {
    await insertSaleItem(tx, {
      sale_id: saleId,
      product_id: line.product_id,
      product_name_snapshot: line.product_name_snapshot,
      qty: line.qty,
      unit_price: line.unit_price,
      unit_cost: line.unit_cost,
      cost_version_id: line.cost_version_id,
      discount: line.discount,
      line_total: line.line_total,
    });
  }

  for (const line of lines.filter((entry) => entry.tracked)) {
    await insertStockMovement(tx, {
      product_id: line.product_id,
      qty_delta: -line.qty,
      type: 'SALE',
      source_type: 'SALE',
      source_id: saleId,
      event_key: `sale-stock:${saleId}:${line.product_id}`,
      actor_id: profile.id,
      reason: `Checkout ${invoiceNo}`,
    });
    const updated = await deductStockBalance(tx, line.product_id, line.qty);
    if (!updated) {
      throw errors.conflict(ErrorCodes.INSUFFICIENT_STOCK, 'Stok tidak mencukupi', [
        {
          field: 'items',
          code: ErrorCodes.INSUFFICIENT_STOCK,
          message: 'Stok berubah saat checkout',
          product_id: line.product_id,
        },
      ]);
    }
  }

  if (total > 0) {
    const accountType =
      body.payment_method === 'CASH'
        ? 'CASH'
        : body.payment_method === 'QRIS'
          ? 'QRIS_PENDING'
          : 'BANK';
    const account = await findActiveCashAccount(tx, accountType);
    if (account) {
      await insertCashMovement(tx, {
        account_id: account.id,
        amount_signed: total,
        business_date: date,
        source_type: 'SALE',
        source_id: saleId,
        event_key: `sale-cash:${saleId}`,
        description: `Pembayaran ${invoiceNo}`,
        created_by: profile.id,
      });
    }
  }

  await writeAudit(tx, {
    actorId: profile.id,
    action: 'SALE_CHECKOUT',
    entity: 'sales',
    entityId: saleId,
    after: {
      invoice_no: invoiceNo,
      subtotal,
      discount_total: discountTotal,
      total,
      payment_method: body.payment_method,
      ktm: body.ktm,
      items: lines.map((line) => ({
        product_id: line.product_id,
        qty: line.qty,
        unit_cost: line.unit_cost,
        cost_version_id: line.cost_version_id,
      })),
    },
    requestId,
  });

  return saleId;
}

export function createSalesService({ db }) {
  return {
    async checkout({ profile, body, idempotencyKey, requestId }) {
      const requestHash = hashPayload(body);

      return db.withTransaction(async (tx) => {
        const outcome = await runIdempotent(
          tx,
          {
            operation: 'SALES_CHECKOUT',
            actorId: profile.id,
            key: idempotencyKey,
            requestHash,
          },
          async () => {
            const saleId = await performCheckout(tx, { profile, body, requestId });
            return { entityId: saleId, status: 201 };
          },
        );

        const sale = await getSaleRow(tx, outcome.entityId);
        if (!sale) {
          throw errors.conflict(
            ErrorCodes.IDEMPOTENCY_CONFLICT,
            'Hasil checkout sebelumnya tidak dapat ditemukan',
          );
        }
        const items = await listSaleItems(tx, sale.id);

        return {
          replayed: outcome.replayed,
          sale: serializeSale(sale, items, {
            includeCost: hasPermission(profile, 'recipes:read'),
          }),
        };
      });
    },

    async list({ profile, query }) {
      if (query.from && query.to && query.from > query.to) {
        throw errors.invalidDate('Rentang tanggal tidak valid');
      }

      const includeCost = hasPermission(profile, 'recipes:read');
      const cashierId = profile.role === 'CASHIER' ? profile.id : query.cashier_id;
      const { rows, total } = await listSales(db, {
        q: query.q,
        from: query.from,
        to: query.to,
        status: query.status,
        paymentMethod: query.payment_method,
        cashierId,
        page: query.page,
        limit: query.limit,
        includeCost,
      });

      return {
        items: rows.map((row) => serializeSaleListRow(row, { includeCost })),
        total,
      };
    },

    async get({ profile, id }) {
      const sale = await getSaleRow(db, id);
      if (!sale) throw errors.notFound('Penjualan tidak ditemukan');
      if (profile.role === 'CASHIER' && sale.cashier_id !== profile.id) {
        throw errors.notFound('Penjualan tidak ditemukan');
      }

      const items = await listSaleItems(db, id);
      const dto = serializeSale(sale, items, {
        includeCost: hasPermission(profile, 'recipes:read'),
      });
      const voidRow = await getSaleVoidRow(db, id);
      dto.void = serializeSaleVoid(voidRow);
      return dto;
    },

    async voidSale({ profile, id, input, idempotencyKey, requestId }) {
      const requestHash = hashPayload({ sale_id: id, ...input });

      return db.withTransaction(async (tx) => {
        const outcome = await runIdempotent(
          tx,
          {
            operation: 'SALE_VOID',
            actorId: profile.id,
            key: idempotencyKey,
            requestHash,
          },
          async () => {
            const sale = await lockSaleRow(tx, id);
            if (!sale) throw errors.notFound('Penjualan tidak ditemukan');

            if (sale.status === 'VOID') {
              const existing = await getSaleVoidRow(tx, id);
              if (!existing) {
                throw errors.conflict(
                  ErrorCodes.INVALID_STATUS,
                  'Penjualan sudah berstatus VOID tanpa catatan void',
                );
              }
              return { entityId: id, status: 200 };
            }
            if (sale.status !== 'POSTED') {
              throw errors.conflict(
                ErrorCodes.INVALID_STATUS,
                'Hanya penjualan POSTED yang dapat di-void',
              );
            }

            const settings = await getSettings(tx);
            const date = businessDate(new Date(), settings?.timezone ?? 'Asia/Jakarta');

            const saleItems = await listSaleItemsWithProduct(tx, id);
            const itemById = new Map(saleItems.map((item) => [item.id, item]));
            const seen = new Set();
            const positiveReturns = [];
            const returnItems = input.return_items ?? [];

            for (const entry of returnItems) {
              if (seen.has(entry.sale_item_id)) {
                throw errors.invalidRequest('Item retur tidak boleh duplikat', [
                  {
                    field: 'return_items',
                    code: 'DUPLICATE_ITEM',
                    message: `Item ${entry.sale_item_id} muncul lebih dari sekali`,
                  },
                ]);
              }
              seen.add(entry.sale_item_id);

              const item = itemById.get(entry.sale_item_id);
              if (!item) {
                throw errors.invalidRequest('Item penjualan tidak ditemukan', [
                  {
                    field: 'return_items',
                    code: 'SALE_ITEM_NOT_FOUND',
                    message: `Item ${entry.sale_item_id} bukan bagian dari penjualan ini`,
                  },
                ]);
              }
              if (entry.qty_good_returned > item.qty) {
                throw errors.invalidRequest('Jumlah retur melebihi qty penjualan', [
                  {
                    field: 'return_items',
                    code: 'QTY_EXCEEDED',
                    message: `Maksimal ${item.qty}`,
                    sale_item_id: item.id,
                  },
                ]);
              }
              if (entry.qty_good_returned > 0) {
                positiveReturns.push({ entry, item });
              }
            }

            if (positiveReturns.length > 0) {
              if (settings?.inventory_mode !== 'ENABLED') {
                throw errors.unprocessable(
                  ErrorCodes.INVALID_BUSINESS_RULE,
                  'Inventory tidak aktif; return_items tidak dapat diproses',
                );
              }

              const productIds = [
                ...new Set(positiveReturns.map(({ item }) => item.product_id)),
              ].sort();
              const products = await lockProducts(tx, productIds);
              const productById = new Map(products.map((product) => [product.id, product]));

              for (const { item } of positiveReturns) {
                if (productById.get(item.product_id)?.inventory_enabled !== true) {
                  throw errors.unprocessable(
                    ErrorCodes.INVALID_BUSINESS_RULE,
                    `Produk ${item.product_name_snapshot} tidak memakai tracking stok`,
                  );
                }
              }

              const balances = await lockStockBalances(tx, productIds);
              if (balances.length !== productIds.length) {
                throw errors.unprocessable(
                  ErrorCodes.INVENTORY_NOT_CONFIGURED,
                  'Saldo stok belum dikonfigurasi owner',
                );
              }
            }

            if (input.refund_account_id && !input.refund_confirmed) {
              throw errors.invalidRequest(
                'refund_account_id hanya boleh diisi bila refund_confirmed true',
              );
            }

            const refundAmount = input.refund_confirmed ? Number(sale.total) : 0;
            let refundAccountId = null;

            if (input.refund_confirmed && refundAmount > 0) {
              if (input.refund_account_id) {
                const account = await findCashAccountById(tx, input.refund_account_id);
                if (!account || !account.active) {
                  throw errors.unprocessable(
                    ErrorCodes.INVALID_BUSINESS_RULE,
                    'Akun refund tidak ditemukan atau tidak aktif',
                  );
                }
                refundAccountId = account.id;
              } else {
                const originalMovement = await findOriginalSaleCashMovement(tx, id);
                if (originalMovement) {
                  refundAccountId = originalMovement.account_id;
                } else {
                  const accountType =
                    sale.payment_method === 'CASH'
                      ? 'CASH'
                      : sale.payment_method === 'QRIS'
                        ? 'QRIS_PENDING'
                        : 'BANK';
                  const account = await findActiveCashAccount(tx, accountType);
                  if (!account) {
                    throw errors.unprocessable(
                      ErrorCodes.INVALID_BUSINESS_RULE,
                      'Akun refund belum dikonfigurasi',
                    );
                  }
                  refundAccountId = account.id;
                }
              }
            }

            const voidId = randomUUID();
            const marked = await markSaleVoid(tx, id);
            if (!marked) {
              throw errors.conflict(
                ErrorCodes.INVALID_STATUS,
                'Status penjualan berubah; void tidak dapat diproses',
              );
            }

            await insertSaleVoid(tx, {
              id: voidId,
              sale_id: id,
              actor_id: profile.id,
              reason: input.reason,
              return_details: returnItems,
              refund_amount: refundAmount,
              refund_account_id: refundAccountId,
              business_date: date,
            });

            for (const { entry, item } of positiveReturns) {
              await insertStockMovement(tx, {
                product_id: item.product_id,
                qty_delta: entry.qty_good_returned,
                type: 'RETURN',
                source_type: 'SALE_VOID',
                source_id: voidId,
                event_key: `void-stock:${id}:${item.id}`,
                actor_id: profile.id,
                reason: `Return void ${sale.invoice_no}`,
              });
              const updated = await incrementStockBalance(
                tx,
                item.product_id,
                entry.qty_good_returned,
              );
              if (!updated) {
                throw errors.unprocessable(
                  ErrorCodes.INVENTORY_NOT_CONFIGURED,
                  'Saldo stok belum dikonfigurasi owner',
                );
              }
            }

            if (refundAmount > 0) {
              await insertCashMovement(tx, {
                account_id: refundAccountId,
                amount_signed: -refundAmount,
                business_date: date,
                source_type: 'SALE_VOID',
                source_id: voidId,
                event_key: `void-cash:${id}`,
                description: `Refund void ${sale.invoice_no}`,
                created_by: profile.id,
              });
            }

            await writeAudit(tx, {
              actorId: profile.id,
              action: 'SALE_VOID',
              entity: 'sales',
              entityId: id,
              before: { status: 'POSTED' },
              after: {
                status: 'VOID',
                void_id: voidId,
                refund_amount: refundAmount,
                refund_account_id: refundAccountId,
                return_items: returnItems,
              },
              reason: input.reason,
              requestId,
            });

            return { entityId: id, status: 200 };
          },
        );

        const sale = await getSaleRow(tx, outcome.entityId);
        if (!sale) throw errors.notFound('Penjualan tidak ditemukan');
        const items = await listSaleItems(tx, sale.id);
        const voidRow = await getSaleVoidRow(tx, sale.id);
        const dto = serializeSale(sale, items, {
          includeCost: hasPermission(profile, 'recipes:read'),
        });
        dto.void = serializeSaleVoid(voidRow);

        return { replayed: outcome.replayed, sale: dto };
      });
    },
  };
}
