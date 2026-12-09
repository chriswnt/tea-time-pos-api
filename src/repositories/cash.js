export async function findCashAccountById(queryable, id) {
  const result = await queryable.query(
    'SELECT id, name, type, active, opening_confirmed FROM cash_accounts WHERE id = $1',
    [id],
  );
  return result.rows[0] ?? null;
}

export async function findActiveCashAccount(queryable, type) {
  const result = await queryable.query(
    `SELECT id, name, type, active, opening_confirmed
     FROM cash_accounts
     WHERE active = true AND opening_confirmed = true AND type = $1
     ORDER BY id ASC
     LIMIT 1`,
    [type],
  );
  return result.rows[0] ?? null;
}

export async function insertCashMovement(queryable, movement) {
  await queryable.query(
    `INSERT INTO cash_movements
       (account_id, amount_signed, business_date, source_type, source_id, event_key,
        description, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      movement.account_id,
      movement.amount_signed,
      movement.business_date,
      movement.source_type,
      movement.source_id,
      movement.event_key,
      movement.description ?? null,
      movement.created_by,
    ],
  );
}

export async function findCashMovementBySource(queryable, sourceType, sourceId) {
  const result = await queryable.query(
    `SELECT id, account_id, amount_signed, business_date, status
     FROM cash_movements
     WHERE source_type = $1 AND source_id = $2
     ORDER BY created_at ASC
     LIMIT 1`,
    [sourceType, sourceId],
  );
  return result.rows[0] ?? null;
}
