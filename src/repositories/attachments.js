export async function insertAttachment(queryable, attachment) {
  await queryable.query(
    `INSERT INTO attachments
       (id, owner_entity, owner_id, storage_path, mime_type, size_bytes, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      attachment.id,
      attachment.owner_entity,
      attachment.owner_id,
      attachment.storage_path,
      attachment.mime_type,
      attachment.size_bytes,
      attachment.created_by,
    ],
  );
}

export async function getAttachmentRow(queryable, id) {
  const result = await queryable.query(
    `SELECT id, owner_entity, owner_id, storage_path, mime_type, size_bytes,
            created_by, created_at
     FROM attachments WHERE id = $1`,
    [id],
  );
  return result.rows[0] ?? null;
}

export async function ownerEntityExists(queryable, table, id) {
  const result = await queryable.query(`SELECT 1 FROM ${table} WHERE id = $1`, [id]);
  return result.rowCount > 0;
}
