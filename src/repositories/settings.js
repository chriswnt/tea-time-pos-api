export async function lockSettings(queryable) {
  const result = await queryable.query(
    'SELECT * FROM business_settings WHERE id = 1 FOR SHARE',
  );
  return result.rows[0] ?? null;
}

export async function getSettings(queryable) {
  const result = await queryable.query('SELECT * FROM business_settings WHERE id = 1');
  return result.rows[0] ?? null;
}
