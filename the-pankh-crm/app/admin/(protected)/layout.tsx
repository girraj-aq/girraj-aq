import { AdminHeader } from "@/components/admin/admin-header";
import { requireAdmin } from "@/lib/auth/session";

/** Every page in this group requires a signed-in, active admin (MFA checked). */
export default async function ProtectedAdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdmin();
  return (
    <div className="flex flex-1 flex-col bg-ivory">
      <AdminHeader admin={admin} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:py-8">{children}</main>
    </div>
  );
}
