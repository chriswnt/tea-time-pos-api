export async function findProfileById(db, id) {
  const result = await db.query(
    'SELECT id, email, name, role, active FROM profiles WHERE id = $1',
    [id],
  );
  return result.rows[0] ?? null;
}
