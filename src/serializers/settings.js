function isoTimestamp(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function serializeSettings(row, { full = false } = {}) {
  const dto = {
    brand_name: row.brand_name,
    brand_address: full ? (row.brand_address ?? null) : undefined,
    brand_phone: full ? (row.brand_phone ?? null) : undefined,
    ktm_discount_per_unit: Number(row.ktm_discount_per_unit),
    ktm_enabled: row.ktm_enabled,
    timezone: row.timezone,
    inventory_mode: row.inventory_mode,
    payment_methods: Array.isArray(row.payment_methods) ? row.payment_methods : [],
    receipt_footer: row.receipt_footer ?? null,
  };

  if (!full) {
    delete dto.brand_address;
    delete dto.brand_phone;
    return dto;
  }

  return {
    ...dto,
    costing_method: row.costing_method,
    revision: Number(row.revision),
    updated_at: isoTimestamp(row.updated_at),
  };
}
