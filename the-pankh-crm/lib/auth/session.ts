import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient, type SupabaseServerClient } from "@/lib/supabase/server";
import { hasPermission, isAdminRole, type AdminRole, type Permission } from "@/lib/permissions";
import type { AdminUserRow } from "@/types/database";

export type AdminProfile = {
  id: string;
  email: string;
  fullName: string;
  role: AdminRole;
  mfaEnabled: boolean;
};

export type AdminSessionState =
  | { status: "signed_out" }
  | { status: "mfa_required" }
  | { status: "not_authorized" }
  | { status: "ok"; admin: AdminProfile };

/**
 * Works out who is signed in, using a Supabase client bound to the request.
 * getUser() asks the Supabase Auth server, so revoked or deleted accounts are
 * rejected immediately rather than trusted until their token expires.
 */
export async function resolveAdminSession(supabase: SupabaseServerClient): Promise<AdminSessionState> {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { status: "signed_out" };

  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const mfaEnabled = aal?.nextLevel === "aal2";
  if (mfaEnabled && aal?.currentLevel !== "aal2") return { status: "mfa_required" };

  // RLS: this row is only visible to an active admin (with MFA satisfied).
  const { data: row, error } = await supabase
    .from("admin_users")
    .select("id, email, full_name, role, is_active")
    .eq("id", user.id)
    .maybeSingle<Pick<AdminUserRow, "id" | "email" | "full_name" | "role" | "is_active">>();

  if (error || !row || !row.is_active || !isAdminRole(row.role)) {
    return { status: "not_authorized" };
  }

  return {
    status: "ok",
    admin: { id: row.id, email: row.email, fullName: row.full_name, role: row.role, mfaEnabled },
  };
}

/** Session state for the current request (memoised per request). */
export const getAdminSession = cache(async (): Promise<AdminSessionState> => {
  const supabase = await createSupabaseServerClient();
  return resolveAdminSession(supabase);
});

/** Use at the top of every admin page, layout and server action. */
export async function requireAdmin(): Promise<AdminProfile> {
  const state = await getAdminSession();
  switch (state.status) {
    case "ok":
      return state.admin;
    case "mfa_required":
      redirect("/admin/mfa");
    case "not_authorized":
      redirect("/admin/login?error=not_authorized");
    default:
      redirect("/admin/login");
  }
}

export async function requirePermission(permission: Permission): Promise<AdminProfile> {
  const admin = await requireAdmin();
  if (!hasPermission(admin.role, permission)) {
    redirect("/admin?error=forbidden");
  }
  return admin;
}
