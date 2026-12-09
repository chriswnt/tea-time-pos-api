import { randomUUID } from 'node:crypto';
import { errors } from '../errors/AppError.js';
import { ErrorCodes } from '../errors/codes.js';
import { findCashAccountById, insertCashMovement } from '../repositories/cash.js';
import {
  getCapitalContributionRow,
  getMember,
  insertCapitalContribution,
  insertMember,
  listCapitalContributions,
  listCashAccounts,
  listCashMovements,
  listMembers,
} from '../repositories/finance.js';
import {
  serializeCapitalContribution,
  serializeCashAccount,
  serializeCashMovement,
  serializeMember,
} from '../serializers/finance.js';
import { writeAudit } from '../utils/audit.js';
import { hashPayload, runIdempotent } from '../utils/idempotency.js';

export function createFinanceService({ db }) {
  return {
    async listMembers({ query }) {
      const { rows, total } = await listMembers(db, {
        q: query.q,
        isActive: query.is_active,
        page: query.page,
        limit: query.limit,
      });
      return { items: rows.map(serializeMember), total };
    },

    async createMember({ profile, input, requestId }) {
      return db.withTransaction(async (tx) => {
        const id = randomUUID();
        await insertMember(tx, {
          id,
          name: input.name,
          active: input.is_active ?? true,
        });
        await writeAudit(tx, {
          actorId: profile.id,
          action: 'MEMBER_CREATE',
          entity: 'members',
          entityId: id,
          after: { id, name: input.name },
          requestId,
        });
        const row = await getMember(tx, id);
        return serializeMember(row);
      });
    },

    async listCapital({ query }) {
      if (query.from && query.to && query.from > query.to) {
        throw errors.invalidDate('Rentang tanggal tidak valid');
      }
      const { rows, total } = await listCapitalContributions(db, {
        memberId: query.member_id,
        from: query.from,
        to: query.to,
        allocationPeriod: query.allocation_period,
        page: query.page,
        limit: query.limit,
      });
      return { items: rows.map(serializeCapitalContribution), total };
    },

    async createCapital({ profile, input, idempotencyKey, requestId }) {
      const requestHash = hashPayload(input);

      return db.withTransaction(async (tx) => {
        const outcome = await runIdempotent(
          tx,
          {
            operation: 'CAPITAL_CONTRIBUTION',
            actorId: profile.id,
            key: idempotencyKey,
            requestHash,
          },
          async () => {
            const member = await getMember(tx, input.member_id);
            if (!member) throw errors.notFound('Anggota tidak ditemukan');
            if (!member.active) {
              throw errors.unprocessable(ErrorCodes.INVALID_BUSINESS_RULE, 'Anggota tidak aktif');
            }

            const account = await findCashAccountById(tx, input.account_id);
            if (!account || !account.active || account.opening_confirmed !== true) {
              throw errors.unprocessable(
                ErrorCodes.INVALID_BUSINESS_RULE,
                'Akun kas belum aktif atau saldo awalnya belum dikonfirmasi',
              );
            }

            const id = randomUUID();
            await insertCapitalContribution(tx, {
              id,
              member_id: input.member_id,
              amount: input.amount,
              contribution_date: input.contribution_date,
              allocation_period: input.allocation_period,
              account_id: account.id,
              notes: input.notes ?? null,
              created_by: profile.id,
            });
            await insertCashMovement(tx, {
              account_id: account.id,
              amount_signed: input.amount,
              business_date: input.contribution_date,
              source_type: 'CAPITAL_CONTRIBUTION',
              source_id: id,
              event_key: `capital:${id}`,
              description: `Setoran modal ${member.name}`,
              created_by: profile.id,
            });

            await writeAudit(tx, {
              actorId: profile.id,
              action: 'CAPITAL_CONTRIBUTION',
              entity: 'capital_contributions',
              entityId: id,
              after: {
                member_id: input.member_id,
                amount: input.amount,
                account_id: account.id,
              },
              requestId,
            });

            return { entityId: id, status: 201 };
          },
        );

        return {
          replayed: outcome.replayed,
          contribution: serializeCapitalContribution(
            await getCapitalContributionRow(tx, outcome.entityId),
          ),
        };
      });
    },

    async listCashAccounts({ query }) {
      const rows = await listCashAccounts(db, {
        activeOnly: query.is_active === undefined ? true : query.is_active,
      });
      return rows.map(serializeCashAccount);
    },

    async listCashMovements({ query }) {
      if (query.from && query.to && query.from > query.to) {
        throw errors.invalidDate('Rentang tanggal tidak valid');
      }
      const { rows, total } = await listCashMovements(db, {
        accountId: query.account_id,
        from: query.from,
        to: query.to,
        sourceType: query.source_type,
        page: query.page,
        limit: query.limit,
      });
      return { items: rows.map(serializeCashMovement), total };
    },
  };
}
