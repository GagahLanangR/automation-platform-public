export const ROLE_STORAGE_KEY = 'dashboard-role';
export const LEGACY_ROLE_STORAGE_KEY = 'app_role';
export const USER_ID_STORAGE_KEY = 'user_id';
export const LOGIN_ID_STORAGE_KEY = 'login_id';
export const AUTH_ID_STORAGE_KEY = 'auth_id';
export const WORKSPACE_CODE_STORAGE_KEY = 'workspace_code';
export const SUPER_ADMIN_ROLE = 'Super Admin';

const adminRoles = new Set([
  'QA as (Admin)',
  'Admin',
  SUPER_ADMIN_ROLE,
]);

export function isSuperAdminRole(role: string | null | undefined) {
  if (!role) return false;
  return role.trim() === SUPER_ADMIN_ROLE;
}

export function isAdminRole(role: string | null | undefined) {
  if (!role) return false;
  return adminRoles.has(role.trim());
}

export function getStoredRole(storage: Storage) {
  return (
    storage.getItem(ROLE_STORAGE_KEY) ||
    storage.getItem(LEGACY_ROLE_STORAGE_KEY)
  );
}
