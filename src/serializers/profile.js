export function serializeProfile(profile, { permissions = [], email } = {}) {
  return {
    id: profile.id,
    name: profile.name,
    email: email ?? profile.email ?? null,
    role: profile.role,
    permissions,
    active: profile.active,
  };
}
