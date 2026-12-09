import { describe, expect, it } from 'vitest';
import { hasPermission, permissionsForRole } from '../../src/auth/permissions.js';

describe('role permission matrix', () => {
  it('grants every permission to OWNER', () => {
    expect(hasPermission({ role: 'OWNER' }, 'products:write')).toBe(true);
    expect(hasPermission({ role: 'OWNER' }, 'anything:at-all')).toBe(true);
  });

  it('allows CASHIER to sell and read own sales only', () => {
    expect(hasPermission({ role: 'CASHIER' }, 'sales:create')).toBe(true);
    expect(hasPermission({ role: 'CASHIER' }, 'sales:read:own')).toBe(true);
    expect(hasPermission({ role: 'CASHIER' }, 'sales:read:all')).toBe(false);
    expect(hasPermission({ role: 'CASHIER' }, 'reports:read')).toBe(false);
    expect(hasPermission({ role: 'CASHIER' }, 'products:write')).toBe(false);
  });

  it('allows FINANCE to manage expenses and read reports, but not checkout', () => {
    expect(hasPermission({ role: 'FINANCE' }, 'expenses:write')).toBe(true);
    expect(hasPermission({ role: 'FINANCE' }, 'reports:read')).toBe(true);
    expect(hasPermission({ role: 'FINANCE' }, 'sales:create')).toBe(false);
    expect(hasPermission({ role: 'FINANCE' }, 'products:write')).toBe(false);
  });

  it('returns an empty permission list for unknown roles', () => {
    expect(permissionsForRole('UNKNOWN')).toEqual([]);
  });
});
