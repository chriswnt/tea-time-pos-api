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

export async function lockSettingsForUpdate(queryable) {
  const result = await queryable.query(
    'SELECT * FROM business_settings WHERE id = 1 FOR UPDATE',
  );
  return result.rows[0] ?? null;
}

export async function updateSettings(queryable, changes) {
  const columns = {
    brand_name: 'brand_name',
    brand_address: 'brand_address',
    brand_phone: 'brand_phone',
    ktm_discount_per_unit: 'ktm_discount_per_unit',
    ktm_enabled: 'ktm_enabled',
    timezone: 'timezone',
    inventory_mode: 'inventory_mode',
    costing_method: 'costing_method',
    payment_methods: 'payment_methods',
    receipt_footer: 'receipt_footer',
  };

  const params = [];
  const sets = [];
  for (const [field, column] of Object.entries(columns)) {
    if (!Object.hasOwn(changes, field)) continue;
    params.push(
      field === 'payment_methods' ? JSON.stringify(changes[field]) : changes[field],
    );
    sets.push(`${column} = $${params.length}${field === 'payment_methods' ? '::jsonb' : ''}`);
  }
  sets.push('revision = revision + 1');

  await queryable.query(
    `UPDATE business_settings SET ${sets.join(', ')} WHERE id = 1`,
    params,
  );
}
