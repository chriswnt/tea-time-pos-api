function isoTimestamp(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function serializeAttachment(row) {
  return {
    id: row.id,
    owner_entity: row.owner_entity,
    owner_id: row.owner_id,
    mime_type: row.mime_type,
    size_bytes: Number(row.size_bytes),
    created_at: isoTimestamp(row.created_at),
  };
}
