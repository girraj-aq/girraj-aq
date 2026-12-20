/**
 * Role-based access control for the admin panel.
 *
 * This is the application-side half of RBAC: it decides which pages and
 * actions an admin may use. The database enforces the same rules again with
 * Row Level Security (supabase/migrations/*_security.sql), so a bug or a
 * bypassed UI check here can never expose data the role should not see.
 */

export const ADMIN_ROLES = ["owner", "manager"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const PERMISSIONS = [
  "dashboard.view",
  "customers.view",
  "customers.manage",
  "customers.delete",
  "visits.view",
  "visits.confirm",
  "offers.view",
  "offers.manage",
  "rewards.redeem",
  "feedback.view",
  "complaints.view",
  "complaints.manage",
  "reports.view",
  "reports.export",
  "admins.manage",
  "settings.manage",
  "audit.view",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const MANAGER_PERMISSIONS: readonly Permission[] = [
  "dashboard.view",
  "customers.view",
  "customers.manage",
  "visits.view",
  "visits.confirm",
  "offers.view",
  "rewards.redeem",
  "feedback.view",
  "complaints.view",
  "complaints.manage",
  "reports.view",
];

const ROLE_PERMISSIONS: Record<AdminRole, ReadonlySet<Permission>> = {
  owner: new Set(PERMISSIONS),
  manager: new Set(MANAGER_PERMISSIONS),
};

export function isAdminRole(value: unknown): value is AdminRole {
  return typeof value === "string" && (ADMIN_ROLES as readonly string[]).includes(value);
}

export function hasPermission(role: AdminRole | null | undefined, permission: Permission): boolean {
  if (!role || !isAdminRole(role)) return false;
  return ROLE_PERMISSIONS[role].has(permission);
}

export function permissionsFor(role: AdminRole): Permission[] {
  return PERMISSIONS.filter((p) => ROLE_PERMISSIONS[role].has(p));
}

/** Which roles the given admin may assign when creating/editing staff. */
export function assignableRoles(role: AdminRole): AdminRole[] {
  return role === "owner" ? [...ADMIN_ROLES] : [];
}

export const ROLE_LABELS: Record<AdminRole, string> = {
  owner: "Owner",
  manager: "Manager",
};
