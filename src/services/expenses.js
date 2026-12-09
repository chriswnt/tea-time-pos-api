import { randomUUID } from 'node:crypto';
import { errors } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import {
  findCashAccountById,
  findCashMovementBySource,
  insertCashMovement,
} from '../repositories/cash.js';
import {
  deleteExpenseRow,
  getExpenseCategory,
  getExpenseRow,
  insertExpense,
  listExpenseCategories,
  listExpenses,
  lockExpenseRow,
  markExpensePosted,
  markExpenseReversed,
  updateExpenseRow,
} from '../repositories/expenses.js';
import { getSettings } from '../repositories/settings.js';
import {
  serializeExpense,
  serializeExpenseCategory,
} from '../serializers/expense.js';
import { writeAudit } from '../utils/audit.js';
import { businessDate } from '../utils/date.js';
import { hashPayload, runIdempotent } from '../utils/idempotency.js';

async function assertActiveCategory(queryable, categoryId) {
  const category = await getExpenseCategory(queryable, categoryId);
  if (!category || !category.active) {
    throw errors.unprocessable(ErrorCodes.INVALID_BUSINESS_RULE, 'Kategori expense tidak aktif', [
      {
        field: 'category_id',
        code: 'CATEGORY_INACTIVE',
        message: 'Pilih kategori aktif',
      },
    ]);
  }
  return category;
}

async function assertActiveAccount(queryable, accountId, { requireConfirmed = false } = {}) {
  if (!accountId) return null;
  const account = await findCashAccountById(queryable, accountId);
  if (!account || !account.active) {
    throw errors.unprocessable(ErrorCodes.INVALID_BUSINESS_RULE, 'Akun kas tidak aktif', [
      { field: 'account_id', code: 'ACCOUNT_INACTIVE', message: 'Pilih akun aktif' },
    ]);
  }
  if (requireConfirmed && account.opening_confirmed !== true) {
    throw errors.unprocessable(
      ErrorCodes.INVALID_BUSINESS_RULE,
      'Saldo awal akun kas belum dikonfirmasi owner',
      [{ field: 'account_id', code: 'ACCOUNT_UNCONFIGURED', message: 'Konfirmasi opening balance' }],
    );
  }
  return account;
}

export function createExpensesService({ db }) {
  return {
    async listCategories({ query }) {
      const rows = await listExpenseCategories(db, { isActive: query.is_active });
      return rows.map(serializeExpenseCategory);
    },

    async list({ query }) {
      if (query.from && query.to && query.from > query.to) {
        throw errors.invalidDate('Rentang tanggal tidak valid');
      }
      const { rows, total } = await listExpenses(db, {
        q: query.q,
        from: query.from,
        to: query.to,
        status: query.status,
        categoryId: query.category_id,
        page: query.page,
        limit: query.limit,
      });
      return { items: rows.map(serializeExpense), total };
    },

    async get({ id }) {
      const row = await getExpenseRow(db, id);
      if (!row) throw errors.notFound('Expense tidak ditemukan');
      return serializeExpense(row);
    },

    async create({ profile, input, requestId }) {
      await assertActiveCategory(db, input.category_id);
      await assertActiveAccount(db, input.account_id);

      return db.withTransaction(async (tx) => {
        const id = randomUUID();
        await insertExpense(tx, {
          id,
          category_id: input.category_id,
          description: input.description,
          amount: input.amount,
          date: input.date,
          account_id: input.account_id ?? null,
          notes: input.notes ?? null,
          created_by: profile.id,
        });

        await writeAudit(tx, {
          actorId: profile.id,
          action: 'EXPENSE_CREATE',
          entity: 'expenses',
          entityId: id,
          after: { id, ...input },
          requestId,
        });

        return serializeExpense(await getExpenseRow(tx, id));
      });
    },

    async update({ profile, id, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const existing = await lockExpenseRow(tx, id);
        if (!existing) throw errors.notFound('Expense tidak ditemukan');
        if (existing.status !== 'DRAFT') {
          throw errors.conflict(
            ErrorCodes.INVALID_STATUS,
            'Hanya expense DRAFT yang dapat diubah',
            [{ field: 'status', code: 'INVALID_STATUS', message: existing.status }],
          );
        }

        if (input.category_id) await assertActiveCategory(tx, input.category_id);
        if (Object.hasOwn(input, 'account_id')) {
          await assertActiveAccount(tx, input.account_id);
        }

        await updateExpenseRow(tx, id, input);
        await writeAudit(tx, {
          actorId: profile.id,
          action: 'EXPENSE_UPDATE',
          entity: 'expenses',
          entityId: id,
          before: { amount: existing.amount, status: existing.status },
          after: input,
          requestId,
        });

        return serializeExpense(await getExpenseRow(tx, id));
      });
    },

    async remove({ profile, id, requestId }) {
      return db.withTransaction(async (tx) => {
        const existing = await lockExpenseRow(tx, id);
        if (!existing) throw errors.notFound('Expense tidak ditemukan');
        if (existing.status !== 'DRAFT') {
          throw errors.conflict(
            ErrorCodes.INVALID_STATUS,
            'Hanya expense DRAFT yang dapat dihapus',
            [{ field: 'status', code: 'INVALID_STATUS', message: existing.status }],
          );
        }

        await deleteExpenseRow(tx, id);
        await writeAudit(tx, {
          actorId: profile.id,
          action: 'EXPENSE_DELETE',
          entity: 'expenses',
          entityId: id,
          before: { amount: existing.amount, description: existing.description },
          requestId,
        });
        return { id, action: 'DELETED' };
      });
    },

    async post({ profile, id, idempotencyKey, requestId }) {
      const requestHash = hashPayload({ expense_id: id, operation: 'POST' });

      return db.withTransaction(async (tx) => {
        const outcome = await runIdempotent(
          tx,
          { operation: 'EXPENSE_POST', actorId: profile.id, key: idempotencyKey, requestHash },
          async () => {
            const expense = await lockExpenseRow(tx, id);
            if (!expense) throw errors.notFound('Expense tidak ditemukan');
            if (expense.status === 'POSTED') return { entityId: id, status: 200 };
            if (expense.status !== 'DRAFT') {
              throw errors.conflict(
                ErrorCodes.INVALID_STATUS,
                'Expense yang sudah REVERSED tidak dapat diposting ulang',
              );
            }

            await assertActiveCategory(tx, expense.category_id);
            const account = await assertActiveAccount(tx, expense.account_id, {
              requireConfirmed: true,
            });

            const settings = await getSettings(tx);
            const date = businessDate(new Date(), settings?.timezone ?? 'Asia/Jakarta');
            const marked = await markExpensePosted(tx, id);
            if (!marked) {
              throw errors.conflict(
                ErrorCodes.INVALID_STATUS,
                'Status expense berubah; posting tidak dapat diproses',
              );
            }

            if (account) {
              await insertCashMovement(tx, {
                account_id: account.id,
                amount_signed: -Number(expense.amount),
                business_date: date,
                source_type: 'EXPENSE',
                source_id: id,
                event_key: `expense-cash:${id}`,
                description: `Expense ${expense.description}`,
                created_by: profile.id,
              });
            }

            await writeAudit(tx, {
              actorId: profile.id,
              action: 'EXPENSE_POST',
              entity: 'expenses',
              entityId: id,
              before: { status: 'DRAFT' },
              after: { status: 'POSTED', amount: expense.amount, account_id: account?.id ?? null },
              requestId,
            });

            return { entityId: id, status: 200 };
          },
        );

        return {
          replayed: outcome.replayed,
          expense: serializeExpense(await getExpenseRow(tx, outcome.entityId)),
        };
      });
    },

    async reverse({ profile, id, input, idempotencyKey, requestId }) {
      const requestHash = hashPayload({ expense_id: id, ...input, operation: 'REVERSE' });

      return db.withTransaction(async (tx) => {
        const outcome = await runIdempotent(
          tx,
          {
            operation: 'EXPENSE_REVERSE',
            actorId: profile.id,
            key: idempotencyKey,
            requestHash,
          },
          async () => {
            const expense = await lockExpenseRow(tx, id);
            if (!expense) throw errors.notFound('Expense tidak ditemukan');
            if (expense.status === 'REVERSED') return { entityId: id, status: 200 };
            if (expense.status !== 'POSTED') {
              throw errors.conflict(
                ErrorCodes.INVALID_STATUS,
                'Hanya expense POSTED yang dapat di-reverse',
              );
            }

            const settings = await getSettings(tx);
            const date = input.date ?? businessDate(new Date(), settings?.timezone ?? 'Asia/Jakarta');
            const originalMovement = await findCashMovementBySource(tx, 'EXPENSE', id);

            const marked = await markExpenseReversed(tx, id, {
              date,
              reason: input.reason,
            });
            if (!marked) {
              throw errors.conflict(
                ErrorCodes.INVALID_STATUS,
                'Status expense berubah; reversal tidak dapat diproses',
              );
            }

            if (originalMovement) {
              await insertCashMovement(tx, {
                account_id: originalMovement.account_id,
                amount_signed: Number(expense.amount),
                business_date: date,
                source_type: 'EXPENSE_REVERSAL',
                source_id: id,
                event_key: `expense-reverse-cash:${id}`,
                description: `Reversal expense ${expense.description}`,
                created_by: profile.id,
              });
            }

            await writeAudit(tx, {
              actorId: profile.id,
              action: 'EXPENSE_REVERSE',
              entity: 'expenses',
              entityId: id,
              before: { status: 'POSTED' },
              after: {
                status: 'REVERSED',
                reversal_date: date,
                reason: input.reason,
                cash_reversed: Boolean(originalMovement),
              },
              reason: input.reason,
              requestId,
            });

            return { entityId: id, status: 200 };
          },
        );

        return {
          replayed: outcome.replayed,
          expense: serializeExpense(await getExpenseRow(tx, outcome.entityId)),
        };
      });
    },
  };
}
