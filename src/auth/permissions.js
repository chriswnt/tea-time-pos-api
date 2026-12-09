export const ROLE_PERMISSIONS = Object.freeze({
  OWNER: Object.freeze(['*']),
  CASHIER: Object.freeze([
    'profile:read',
    'products:read',
    'settings:read',
    'sales:create',
    'sales:read:own',
    'dashboard:read:own',
    'inventory:availability',
  ]),
  FINANCE: Object.freeze([
    'profile:read',
    'products:read',
    'ingredients:read',
    'recipes:read',
    'sales:read:all',
    'expenses:read',
    'expenses:write',
    'expense-categories:read',
    'purchases:read',
    'purchases:write',
    'inventory:read',
    'cash:read',
    'capital:read',
    'capital:write',
    'members:read',
    'members:write',
    'reports:read',
    'dashboard:read:all',
    'settings:read',
    'attachments:read',
    'attachments:write',
  ]),
});

export function permissionsForRole(role) {
  return ROLE_PERMISSIONS[role] ?? [];
}

export function hasPermission(profile, permission) {
  const permissions = permissionsForRole(profile?.role);
  return permissions.includes('*') || permissions.includes(permission);
}
