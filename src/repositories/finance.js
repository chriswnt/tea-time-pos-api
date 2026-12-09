export async function listMembers(queryable, { q, isActive, page, limit }) {
  const params = [];
  const conditions = [];
  if (q) {
    params.push(`%${q}%`);
    conditions.push(`name ILIKE $${params.length}`);
  }
  if (isActive !== undefined) {
    params.push(isActive);
    conditions.push(`active = $${params.length}`);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM members ${where}`,
    params,
  );
  const dataParams = [...params, limit, (page - 1) * limit];
  const result = await queryable.query(
    `SELECT id, name, active, created_at, updated_at
     FROM members ${where}
     ORDER BY name ASC, id ASC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );
  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}

export async function getMember(queryable, id) {
  const result = await queryable.query(
    'SELECT id, name, active FROM members WHERE id = $1',
    [id],
  );
  return result.rows[0] ?? null;
}

export async function insertMember(queryable, member) {
  await queryable.query('INSERT INTO members (id, name, active) VALUES ($1, $2, $3)', [
    member.id,
    member.name,
    member.active,
  ]);
}

export async function listCapitalContributions(
  queryable,
  { memberId, from, to, allocationPeriod, page, limit },
) {
  const params = [];
  const conditions = [];
  if (memberId) {
    params.push(memberId);
    conditions.push(`c.member_id = $${params.length}`);
  }
  if (from) {
    params.push(from);
    conditions.push(`c.contribution_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`c.contribution_date <= $${params.length}::date`);
  }
  if (allocationPeriod) {
    params.push(allocationPeriod);
    conditions.push(`c.allocation_period = $${params.length}`);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM capital_contributions c ${where}`,
    params,
  );
  const dataParams = [...params, limit, (page - 1) * limit];
  const result = await queryable.query(
    `SELECT c.id, c.member_id, m.name AS member_name, c.amount,
            to_char(c.contribution_date, 'YYYY-MM-DD') AS contribution_date,
            c.allocation_period, c.account_id, c.status, c.notes, c.created_at
     FROM capital_contributions c
     JOIN members m ON m.id = c.member_id
     ${where}
     ORDER BY c.contribution_date DESC, c.created_at DESC, c.id DESC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );
  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}

export async function insertCapitalContribution(queryable, contribution) {
  await queryable.query(
    `INSERT INTO capital_contributions
       (id, member_id, amount, contribution_date, allocation_period, account_id,
        status, notes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, 'POSTED', $7, $8)`,
    [
      contribution.id,
      contribution.member_id,
      contribution.amount,
      contribution.contribution_date,
      contribution.allocation_period,
      contribution.account_id,
      contribution.notes ?? null,
      contribution.created_by,
    ],
  );
}

export async function getCapitalContributionRow(queryable, id) {
  const result = await queryable.query(
    `SELECT c.id, c.member_id, m.name AS member_name, c.amount,
            to_char(c.contribution_date, 'YYYY-MM-DD') AS contribution_date,
            c.allocation_period, c.account_id, c.status, c.notes, c.created_at
     FROM capital_contributions c
     JOIN members m ON m.id = c.member_id
     WHERE c.id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function listCashAccounts(queryable, { activeOnly = true } = {}) {
  const result = await queryable.query(
    `SELECT id, name, type, active, opening_confirmed
     FROM cash_accounts
     ${activeOnly ? 'WHERE active = true' : ''}
     ORDER BY name ASC, id ASC`,
  );
  return result.rows;
}

export async function listCashMovements(
  queryable,
  { accountId, from, to, sourceType, page, limit },
) {
  const params = [];
  const conditions = [];
  if (accountId) {
    params.push(accountId);
    conditions.push(`cm.account_id = $${params.length}`);
  }
  if (from) {
    params.push(from);
    conditions.push(`cm.business_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`cm.business_date <= $${params.length}::date`);
  }
  if (sourceType) {
    params.push(sourceType);
    conditions.push(`cm.source_type = $${params.length}`);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countResult = await queryable.query(
    `SELECT count(*)::bigint AS total FROM cash_movements cm ${where}`,
    params,
  );
  const dataParams = [...params, limit, (page - 1) * limit];
  const result = await queryable.query(
    `SELECT cm.id, cm.account_id, ca.name AS account_name, ca.type AS account_type,
            cm.amount_signed, to_char(cm.business_date, 'YYYY-MM-DD') AS business_date,
            cm.source_type, cm.source_id, cm.status, cm.reversal_of, cm.description,
            cm.created_by, cm.created_at
     FROM cash_movements cm
     JOIN cash_accounts ca ON ca.id = cm.account_id
     ${where}
     ORDER BY cm.business_date DESC, cm.created_at DESC, cm.id DESC
     LIMIT $${dataParams.length - 1} OFFSET $${dataParams.length}`,
    dataParams,
  );
  return { rows: result.rows, total: Number(countResult.rows[0]?.total ?? 0) };
}
