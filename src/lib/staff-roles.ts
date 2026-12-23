import type { StaffRole } from '@/lib/validation';

export const ROLE_HOME_PATH: Record<StaffRole, string> = {
  admin: '/admin',
  kitchen: '/kitchen',
  waiter: '/waiter',
  billing: '/billing',
};

export function getDefaultRouteForRole(role: StaffRole): string {
  return ROLE_HOME_PATH[role];
}

export function getAllowedRolesForPath(pathname: string): StaffRole[] | null {
  if (pathname.startsWith('/admin')) return ['admin'];
  if (pathname.startsWith('/kitchen')) return ['kitchen', 'admin'];
  if (pathname.startsWith('/waiter')) return ['waiter', 'admin'];
  if (pathname.startsWith('/billing')) return ['billing', 'admin'];
  return null;
}

export function canAccessRoute(role: StaffRole, pathname: string): boolean {
  const allowed = getAllowedRolesForPath(pathname);
  if (!allowed) return true;
  return allowed.includes(role);
}

/**
 * Prevents open redirects on login ?next= parameters.
 * Allows only relative same-origin paths starting with a single '/'.
 */
export function sanitizeNextPath(
  rawNext: string | null | undefined,
  fallback: string
): string {
  if (!rawNext) return fallback;
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return fallback;
  }
  return trimmed;
}
