import { randomUUID } from 'node:crypto';
import Decimal from 'decimal.js';
import { errors } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import {
  getStockBalance,
  getStockMovementRow,
  insertStockMovement,
  listInventory,
  listStockMovements,
  lockInventoryItem,
  upsertStockBalance,
} from '../repositories/inventory.js';
import { getSettings, lockSettings } from '../repositories/settings.js';
import {
  serializeInventoryRow,
  serializeStockMovement,
} from '../serializers/inventory.js';
import { writeAudit } from '../utils/audit.js';
import { hashPayload, runIdempotent } from '../utils/idempotency.js';

export function createInventoryService({ db }) {
  return {
    async list({ profile, query }) {
      const settings = await getSettings(db);
      const isCashier = profile.role === 'CASHIER';
      const { rows, total } = await listInventory(db, {
        type: isCashier ? 'PRODUCT' : query.type,
        q: query.q,
        lowStock: query.low_stock,
        page: query.page,
        limit: query.limit,
      });

      return {
        items: rows.map((row) =>
          serializeInventoryRow(row, {
            inventoryMode: settings?.inventory_mode ?? 'DISABLED',
            isCashier,
          }),
        ),
        total,
      };
    },

    async movements({ query }) {
      if (query.from && query.to && query.from > query.to) {
        throw errors.invalidDate('Rentang tanggal tidak valid');
      }
      const settings = await getSettings(db);
      const { rows, total } = await listStockMovements(db, {
        itemType: query.item_type,
        itemId: query.item_id,
        from: query.from,
        to: query.to,
        type: query.type,
        timezone: settings?.timezone ?? 'Asia/Jakarta',
        page: query.page,
        limit: query.limit,
      });
      return { items: rows.map(serializeStockMovement), total };
    },

    async adjust({ profile, input, idempotencyKey, requestId }) {
      const requestHash = hashPayload(input);

      return db.withTransaction(async (tx) => {
        const outcome = await runIdempotent(
          tx,
          {
            operation: 'INVENTORY_ADJUSTMENT',
            actorId: profile.id,
            key: idempotencyKey,
            requestHash,
          },
          async () => {
            const settings = await lockSettings(tx);
            if (settings?.inventory_mode !== 'ENABLED') {
              throw errors.unprocessable(
                ErrorCodes.INVENTORY_NOT_CONFIGURED,
                'Inventory belum diaktifkan owner',
              );
            }

            const item = await lockInventoryItem(tx, input.item_type, input.item_id);
            if (!item) throw errors.notFound('Item inventory tidak ditemukan');
            if (!item.active) {
              throw errors.unprocessable(
                ErrorCodes.INVALID_BUSINESS_RULE,
                'Item inventory tidak aktif',
              );
            }
            if (input.item_type === 'PRODUCT' && item.inventory_enabled !== true) {
              throw errors.unprocessable(
                ErrorCodes.INVALID_BUSINESS_RULE,
                'Tracking stok produk tidak aktif',
              );
            }

            const balance = await getStockBalance(
              tx,
              input.item_type,
              input.item_id,
              { forUpdate: true },
            );
            const current = balance ? new Decimal(balance.qty_on_hand) : new Decimal(0);

            if (
              input.expected_qty !== undefined &&
              !new Decimal(input.expected_qty).equals(current)
            ) {
              throw errors.conflict(
                ErrorCodes.VERSION_CONFLICT,
                'Saldo stok berubah sejak dibaca',
                [
                  {
                    field: 'expected_qty',
                    code: 'VERSION_CONFLICT',
                    message: 'Saldo terkini berbeda',
                    current_qty: current.toNumber(),
                  },
                ],
              );
            }

            const actual = new Decimal(input.actual_qty);
            const delta = actual.minus(current);
            if (delta.isZero()) {
              throw errors.unprocessable(
                ErrorCodes.INVALID_BUSINESS_RULE,
                'Tidak ada perubahan stok',
              );
            }

            const movementId = randomUUID();
            await insertStockMovement(tx, {
              id: movementId,
              item_type: input.item_type,
              item_id: input.item_id,
              qty_delta: delta.toFixed(6),
              type: 'ADJUSTMENT',
              source_type: 'ADJUSTMENT',
              source_id: movementId,
              event_key: `adjustment:${movementId}`,
              actor_id: profile.id,
              reason: input.reason,
            });
            await upsertStockBalance(
              tx,
              input.item_type,
              input.item_id,
              actual.toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3),
            );

            await writeAudit(tx, {
              actorId: profile.id,
              action: 'STOCK_ADJUSTMENT',
              entity: 'stock_balances',
              entityId: input.item_id,
              before: { qty_on_hand: current.toNumber() },
              after: { qty_on_hand: actual.toNumber(), movement_id: movementId },
              reason: input.reason,
              requestId,
            });

            return { entityId: movementId, status: 200 };
          },
        );

        const movement = await getStockMovementRow(tx, outcome.entityId);
        const balance = await getStockBalance(tx, input.item_type, input.item_id);
        return {
          movement: serializeStockMovement(movement),
          balance: {
            item_type: input.item_type,
            item_id: input.item_id,
            qty_on_hand: balance ? Number(balance.qty_on_hand) : 0,
          },
          replayed: outcome.replayed,
        };
      });
    },
  };
}
