import Link from "next/link";
import { FormMessage } from "@/components/forms/field";
import { requirePermission } from "@/lib/auth/session";
import { permissionsFor, ROLE_LABELS } from "@/lib/permissions";

export const metadata = { title: "Dashboard" };

export default async function AdminDashboardPage({ searchParams }: PageProps<"/admin">) {
  const admin = await requirePermission("dashboard.view");
  const { error } = await searchParams;

  return (
    <div className="space-y-6">
      <FormMessage error={error === "forbidden" ? "You do not have permission to open that page." : undefined} />

      <section>
        <h1 className="font-serif text-3xl text-charcoal">Welcome, {admin.fullName}</h1>
        <p className="mt-1 text-sm text-charcoal-soft">
          Signed in as {admin.email} · {ROLE_LABELS[admin.role]}
        </p>
      </section>

      {!admin.mfaEnabled && (
        <section className="rounded-lg border border-gold/40 bg-gold/10 p-4 text-sm text-charcoal">
          Two-step verification is not turned on for your account.{" "}
          <Link href="/admin/security" className="font-medium text-olive-dark underline underline-offset-4">
            Turn it on
          </Link>{" "}
          to protect customer data.
        </section>
      )}

      <section className="rounded-lg border border-beige bg-white p-5">
        <h2 className="font-serif text-xl text-charcoal">Your access</h2>
        <p className="mt-1 text-sm text-charcoal-soft">
          Visits, rewards, offers, feedback and complaints are ready. Dashboard statistics, customers and reports are
          added in the next phase.
        </p>
        <ul className="mt-4 flex flex-wrap gap-2">
          {permissionsFor(admin.role).map((p) => (
            <li key={p} className="rounded-full bg-beige px-2.5 py-1 font-mono text-xs text-charcoal">
              {p}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
