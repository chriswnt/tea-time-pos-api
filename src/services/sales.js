import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { hasPermission } from '../auth/permissions.js';
import { AppError, errors } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import {
  deductStockBalance,
  findActiveCashAccount,
  getSaleRow,
  insertCashMovement,
  insertSale,
  insertSaleItem,
  insertStockMovement,
  listSaleItems,
  lockActiveCosts,
  lockProducts,
  lockStockBalances,
  nextInvoiceSequence,
} from '../repositories/sales.js';
import { lockSettings } from '../repositories/settings.js';
import { serializeSale } from '../serializers/sale.js';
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
  };
}
