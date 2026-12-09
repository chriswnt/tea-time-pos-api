function isoTimestamp(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function serializeMember(row) {
  return {
    id: row.id,
    name: row.name,
    active: row.active,
    created_at: isoTimestamp(row.created_at),
  };
}

export function serializeCapitalContribution(row) {
  return {
    id: row.id,
    member_id: row.member_id,
    member_name: row.member_name,
    amount: Number(row.amount),
    contribution_date: row.contribution_date,
    allocation_period: row.allocation_period,
    account_id: row.account_id,
    status: row.status,
    notes: row.notes ?? null,
    created_at: isoTimestamp(row.created_at),
  };
}

export function serializeCashAccount(row) {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    is_active: row.active,
    opening_confirmed: row.opening_confirmed,
    configuration_status: row.opening_confirmed ? 'CONFIGURED' : 'UNCONFIGURED',
  };
}

export function serializeCashMovement(row) {
  return {
    id: row.id,
    account_id: row.account_id,
    account_name: row.account_name,
    account_type: row.account_type,
    amount_signed: Number(row.amount_signed),
    business_date: row.business_date,
    source_type: row.source_type,
    source_id: row.source_id ?? null,
    status: row.status,
    reversal_of: row.reversal_of ?? null,
    description: row.description ?? null,
    created_at: isoTimestamp(row.created_at),
  };
}
