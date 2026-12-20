/**
 * Row types for the tables the app reads directly.
 * Mirrors supabase/migrations — update both together.
 */
import type { AdminRole } from "@/lib/permissions";

export type AdminUserRow = {
  id: string;
  email: string;
  full_name: string;
  role: AdminRole;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};
