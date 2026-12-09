export async function writeAudit(
  queryable,
  { actorId, action, entity, entityId, before, after, reason, requestId },
) {
  await queryable.query(
    `INSERT INTO audit_events
       (actor_id, action, entity, entity_id, before_json, after_json, reason, request_id)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8)`,
    [
      actorId ?? null,
      action,
      entity,
      entityId ?? null,
      before === undefined || before === null ? null : JSON.stringify(before),
      after === undefined || after === null ? null : JSON.stringify(after),
      reason ?? null,
      requestId ?? null,
    ],
  );
}
