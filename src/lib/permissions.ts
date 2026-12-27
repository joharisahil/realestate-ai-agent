export const ADMIN_LIKE_ROLES = ['admin', 'superadmin'] as const
export const MANAGER_LIKE_ROLES = ['admin', 'superadmin', 'sales_manager'] as const

function normalizeRole(role?: string | null) {
  return role?.trim().toLowerCase() || ''
}

export function isAdminLike(role?: string | null) {
  return ADMIN_LIKE_ROLES.some(candidate => candidate === normalizeRole(role))
}

export function isManagerLike(role?: string | null) {
  return MANAGER_LIKE_ROLES.some(candidate => candidate === normalizeRole(role))
}

export function isSuperadmin(role?: string | null) {
  return normalizeRole(role) === 'superadmin'
}
