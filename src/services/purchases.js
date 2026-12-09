import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { errors } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import { findCashAccountById, insertCashMovement } from '../repositories/cash.js';
import {
  incrementStockBalance,
  insertStockMovement,
} from '../repositories/inventory.js';
import {
  deletePurchaseItems,
  getPurchaseRow,
  insertPurchase,
  insertPurchaseItem,
  insertPurchasePayment,
  listPurchaseItems,
  listPurchasePayments,
  listPurchases,
  lockPurchaseRow,
  markPurchasePaid,
  markPurchaseReceived,
  updatePurchaseDraft,
} from '../repositories/purchases.js';
import { listIngredientsByIds, lockIngredientsByIds } from '../repositories/recipes.js';
import { lockSettings } from '../repositories/settings.js';
import {
  serializePurchase,
  serializePurchaseListItem,
} from '../serializers/purchase.js';
import { writeAudit } from '../utils/audit.js';
import { hashPayload, runIdempotent } from '../utils/idempotency.js';
import { roundRupiah } from '../utils/money.js';
import { recipeQtyToBase } from '../utils/units.js';

function buildPurchaseNumber(date) {
  return `PO-${date.replaceAll('-', '')}-${randomUUID().slice(0, 8).toUpperCase()}`;
}

function sumLineTotals(items) {
  const total = items.reduce((sum, item) => sum + item.line_total, 0);
  if (!Number.isSafeInteger(total)) {
    throw errors.unprocessable(ErrorCodes.INVALID_BUSINESS_RULE, 'Total purchase melebihi batas aman');
  }
  return total;
}

async function buildPurchaseItems(queryable, items) {
  const ingredients = await listIngredientsByIds(
    queryable,
    items.map((item) => item.ingredient_id),
  );
  const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));

  return items.map((item) => {
    const ingredient = byId.get(item.ingredient_id);
    if (!ingredient) {
      throw errors.invalidRequest('Bahan purchase tidak ditemukan', [
        {
          field: 'items',
          code: 'INGREDIENT_NOT_FOUND',
          message: `Bahan ${item.ingredient_id} tidak ditemukan`,
        },
      ]);
    }
    if (!ingredient.active) {
      throw errors.unprocessable(ErrorCodes.INVALID_BUSINESS_RULE, 'Bahan purchase tidak aktif', [
        {
          field: 'items',
          code: 'INGREDIENT_INACTIVE',
          message: `Bahan ${ingredient.name} tidak aktif`,
          ingredient_id: ingredient.id,
        },
      ]);
    }

    return {
      ingredient_id: ingredient.id,
      qty: item.qty,
      unit: item.unit,
      qty_base: recipeQtyToBase(item.qty, item.unit, ingredient),
      unit_price: item.unit_price,
      line_total: roundRupiah(
        new Decimal(item.qty).mul(new Decimal(item.unit_price)).toFixed(6),
      ),
    };
  });
}

async function loadPurchaseDetail(queryable, id) {
  const row = await getPurchaseRow(queryable, id);
  if (!row) return null;
  const [items, payments] = await Promise.all([
    listPurchaseItems(queryable, id),
    listPurchasePayments(queryable, id),
  ]);
  return serializePurchase(row, { items, payments });
}

export function createPurchasesService({ db }) {
  return {
    async list({ query }) {
      if (query.from && query.to && query.from > query.to) {
        throw errors.invalidDate('Rentang tanggal tidak valid');
      }
      const { rows, total } = await listPurchases(db, {
        q: query.q,
        from: query.from,
        to: query.to,
        receiptStatus: query.receipt_status,
        paymentStatus: query.payment_status,
        page: query.page,
        limit: query.limit,
      });
      return { items: rows.map(serializePurchaseListItem), total };
    },

    async get({ id }) {
      const purchase = await loadPurchaseDetail(db, id);
      if (!purchase) throw errors.notFound('Purchase tidak ditemukan');
      return purchase;
    },

    async create({ profile, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const items = await buildPurchaseItems(tx, input.items);
        const total = sumLineTotals(items);
        const id = randomUUID();

        await insertPurchase(tx, {
          id,
          number: buildPurchaseNumber(input.date),
          supplier: input.supplier,
          purchaser_id: profile.id,
          date: input.date,
          total,
          notes: input.notes ?? null,
        });
        for (const item of items) {
          await insertPurchaseItem(tx, { purchase_id: id, ...item });
        }

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'PURCHASE_CREATE',
          entity: 'purchases',
          entityId: id,
          after: { id, supplier: input.supplier, total, item_count: items.length },
          requestId,
        });

        return loadPurchaseDetail(tx, id);
      });
    },

    async update({ profile, id, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const existing = await lockPurchaseRow(tx, id);
        if (!existing) throw errors.notFound('Purchase tidak ditemukan');
        if (existing.receipt_status !== 'DRAFT' || existing.payment_status !== 'UNPAID') {
          throw errors.conflict(
            ErrorCodes.INVALID_STATUS,
            'Purchase yang sudah diterima atau dibayar tidak dapat diubah',
          );
        }

        let total;
        if (input.items) {
          const items = await buildPurchaseItems(tx, input.items);
          total = sumLineTotals(items);
          await deletePurchaseItems(tx, id);
          for (const item of items) {
            await insertPurchaseItem(tx, { purchase_id: id, ...item });
          }
        }

        await updatePurchaseDraft(tx, id, {
          ...(Object.hasOwn(input, 'supplier') ? { supplier: input.supplier } : {}),
          ...(Object.hasOwn(input, 'date') ? { date: input.date } : {}),
          ...(Object.hasOwn(input, 'notes') ? { notes: input.notes } : {}),
          ...(total !== undefined ? { total } : {}),
        });

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'PURCHASE_UPDATE',
          entity: 'purchases',
          entityId: id,
          before: { total: existing.total, receipt_status: existing.receipt_status },
          after: { ...input, ...(total !== undefined ? { total } : {}) },
          requestId,
        });

        return loadPurchaseDetail(tx, id);
      });
    },

    async receive({ profile, id, input, idempotencyKey, requestId }) {
      const requestHash = hashPayload({ purchase_id: id, operation: 'RECEIVE', ...input });

      return db.withTransaction(async (tx) => {
        const outcome = await runIdempotent(
          tx,
          {
            operation: 'PURCHASE_RECEIVE',
            actorId: profile.id,
            key: idempotencyKey,
            requestHash,
          },
          async () => {
            const purchase = await lockPurchaseRow(tx, id);
            if (!purchase) throw errors.notFound('Purchase tidak ditemukan');
            if (purchase.receipt_status === 'RECEIVED') {
              return { entityId: id, status: 200 };
            }
            if (purchase.receipt_status === 'CANCELLED') {
              throw errors.conflict(ErrorCodes.INVALID_STATUS, 'Purchase dibatalkan');
            }

            const settings = await lockSettings(tx);
            if (settings?.inventory_mode !== 'ENABLED') {
              throw errors.unprocessable(
                ErrorCodes.INVENTORY_NOT_CONFIGURED,
                'Inventory belum diaktifkan owner',
              );
            }

            const items = await listPurchaseItems(tx, id);
            if (items.length === 0) {
              throw errors.conflict(ErrorCodes.INVALID_STATUS, 'Purchase tidak memiliki item');
            }

            const ingredientIds = [...new Set(items.map((item) => item.ingredient_id))].sort();
            const ingredients = await lockIngredientsByIds(tx, ingredientIds);
            const byId = new Map(ingredients.map((ingredient) => [ingredient.id, ingredient]));

            for (const item of items) {
              if (byId.get(item.ingredient_id)?.active !== true) {
                throw errors.unprocessable(
                  ErrorCodes.INVALID_BUSINESS_RULE,
                  `Bahan ${item.ingredient_name} tidak aktif`,
                );
              }

              await insertStockMovement(tx, {
                id: randomUUID(),
                item_type: 'INGREDIENT',
                item_id: item.ingredient_id,
                qty_delta: item.qty_base,
                type: 'PURCHASE_RECEIPT',
                source_type: 'PURCHASE_RECEIPT',
                source_id: id,
                event_key: `purchase-receipt:${id}:${item.id}`,
                actor_id: profile.id,
                reason: `Penerimaan ${purchase.number}`,
              });
              await incrementStockBalance(
                tx,
                'INGREDIENT',
                item.ingredient_id,
                item.qty_base,
              );
            }

            const marked = await markPurchaseReceived(tx, id);
            if (!marked) {
              throw errors.conflict(
                ErrorCodes.INVALID_STATUS,
                'Status purchase berubah; penerimaan tidak dapat diproses',
              );
            }

            await writeAudit(tx, {
              actorId: profile.id,
              action: 'PURCHASE_RECEIVE',
              entity: 'purchases',
              entityId: id,
              before: { receipt_status: purchase.receipt_status },
              after: { receipt_status: 'RECEIVED', item_count: items.length },
              requestId,
            });

            return { entityId: id, status: 200 };
          },
        );

        return loadPurchaseDetail(tx, outcome.entityId);
      });
    },

    async pay({ profile, id, input, idempotencyKey, requestId }) {
      const requestHash = hashPayload({ purchase_id: id, operation: 'PAY', ...input });

      return db.withTransaction(async (tx) => {
        const outcome = await runIdempotent(
          tx,
          {
            operation: 'PURCHASE_PAYMENT',
            actorId: profile.id,
            key: idempotencyKey,
            requestHash,
          },
          async () => {
            const purchase = await lockPurchaseRow(tx, id);
            if (!purchase) throw errors.notFound('Purchase tidak ditemukan');
            if (purchase.payment_status === 'PAID') {
              return { entityId: id, status: 200 };
            }
            if (purchase.receipt_status === 'CANCELLED') {
              throw errors.conflict(ErrorCodes.INVALID_STATUS, 'Purchase dibatalkan');
            }
            if (input.amount !== Number(purchase.total)) {
              throw errors.unprocessable(
                ErrorCodes.UNSUPPORTED_PARTIAL_PAYMENT,
                'Pembayaran harus penuh untuk MVP',
                [
                  {
                    field: 'amount',
                    code: ErrorCodes.UNSUPPORTED_PARTIAL_PAYMENT,
                    message: 'Bayar sesuai total purchase',
                    outstanding: Number(purchase.total),
                  },
                ],
              );
            }

            const account = await findCashAccountById(tx, input.account_id);
            if (!account || !account.active || account.opening_confirmed !== true) {
              throw errors.unprocessable(
                ErrorCodes.INVALID_BUSINESS_RULE,
                'Akun kas belum aktif atau saldo awalnya belum dikonfirmasi',
              );
            }

            const paymentId = randomUUID();
            await insertPurchasePayment(tx, {
              id: paymentId,
              purchase_id: id,
              account_id: account.id,
              amount: input.amount,
              date: input.date,
              reference: input.reference ?? null,
              created_by: profile.id,
            });
            await insertCashMovement(tx, {
              account_id: account.id,
              amount_signed: -input.amount,
              business_date: input.date,
              source_type: 'PURCHASE_PAYMENT',
              source_id: paymentId,
              event_key: `purchase-payment-cash:${paymentId}`,
              description: `Pembayaran ${purchase.number}`,
              created_by: profile.id,
            });
            await markPurchasePaid(tx, id);

            await writeAudit(tx, {
              actorId: profile.id,
              action: 'PURCHASE_PAYMENT',
              entity: 'purchases',
              entityId: id,
              before: { payment_status: purchase.payment_status },
              after: {
                payment_status: 'PAID',
                amount: input.amount,
                account_id: account.id,
                payment_id: paymentId,
              },
              requestId,
            });

            return { entityId: id, status: 200 };
          },
        );

        return loadPurchaseDetail(tx, outcome.entityId);
      });
    },
  };
}
