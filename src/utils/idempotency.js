import { createHash } from 'node:crypto';
import { errors } from '../errors/AppError.js';

function canonicalize(value) {
  if (Array.isArray(value)) {
    return `[${value.map((entry) => canonicalize(entry)).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalize(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function hashPayload(payload) {
  return createHash('sha256').update(canonicalize(payload)).digest('hex');
}

export async function runIdempotent(
  queryable,
  { operation, actorId, key, requestHash },
  handler,
) {
  const inserted = await queryable.query(
    `INSERT INTO idempotency_requests
       (operation, actor_id, idempotency_key, request_hash, status)
     VALUES ($1, $2, $3, $4, 'IN_PROGRESS')
     ON CONFLICT (operation, actor_id, idempotency_key) DO NOTHING
     RETURNING id`,
    [operation, actorId, key, requestHash],
  );

  if (inserted.rowCount === 0) {
    const existing = await queryable.query(
      `SELECT * FROM idempotency_requests
       WHERE operation = $1 AND actor_id = $2 AND idempotency_key = $3
       FOR UPDATE`,
      [operation, actorId, key],
    );
    const record = existing.rows[0];
    if (!record) {
      throw errors.conflict(
        'REQUEST_IN_PROGRESS',
        'Permintaan dengan idempotency key yang sama sedang diproses',
      );
    }
    if (record.request_hash !== requestHash) {
      throw errors.conflict(
        'IDEMPOTENCY_CONFLICT',
        'Idempotency key sudah dipakai untuk payload yang berbeda',
      );
    }
    if (record.status === 'COMPLETED') {
      return {
        replayed: true,
        entityId: record.result_entity_id,
        responseStatus: record.response_status,
      };
    }
    throw errors.conflict(
      'REQUEST_IN_PROGRESS',
      'Permintaan dengan idempotency key yang sama sedang diproses',
    );
  }

  const rowId = inserted.rows[0].id;
  const result = await handler();
  await queryable.query(
    `UPDATE idempotency_requests
     SET status = 'COMPLETED', result_entity_id = $2, response_status = $3
     WHERE id = $1`,
    [rowId, result.entityId, result.status ?? 200],
  );

  return {
    replayed: false,
    entityId: result.entityId,
    responseStatus: result.status ?? 200,
  };
}
