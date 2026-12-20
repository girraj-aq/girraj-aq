import { AutoRefresh } from "@/components/admin/auto-refresh";
import { FormMessage } from "@/components/forms/field";
import { VisitCard, type VisitView } from "@/components/admin/visit-card";
import { requirePermission } from "@/lib/auth/session";
import { startOfTodayInIndia } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { getOfferOptions } from "@/lib/services/rewards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Visits" };

const VISIT_COLUMNS = `
  id, visit_ref, visit_number, visit_at, party_size, status, is_first_visit, staff_notes, cancellation_reason,
  customer:customers(full_name, mobile),
  confirmer:admin_users!visits_confirmed_by_fkey(full_name),
  reward:offer_redemptions(id, status, offer:offers(title))
`;

export default async function VisitsPage() {
  const admin = await requirePermission("visits.view");
  const canManage = hasPermission(admin.role, "visits.confirm");
  const canRedeem = hasPermission(admin.role, "rewards.redeem");
  const supabase = await createSupabaseServerClient();

  const [pending, today, offers] = await Promise.all([
    supabase.from("visits").select(VISIT_COLUMNS).eq("status", "pending").order("visit_at", { ascending: true }).limit(100),
    supabase
      .from("visits")
      .select(VISIT_COLUMNS)
      .neq("status", "pending")
      .gte("visit_at", startOfTodayInIndia())
      .order("visit_at", { ascending: false })
      .limit(200),
    getOfferOptions(supabase),
  ]);

  const error = pending.error ?? today.error;
  const pendingVisits = (pending.data ?? []) as unknown as VisitView[];
  const todayVisits = (today.data ?? []) as unknown as VisitView[];

  return (
    <div className="space-y-8">
      <AutoRefresh seconds={30} />
      <header>
        <h1 className="font-serif text-3xl text-charcoal">Visits</h1>
        <p className="mt-1 text-sm text-charcoal-soft">
          Confirm each check-in once you have seen the guest at their table. This list refreshes every 30 seconds.
        </p>
      </header>

      {error && <FormMessage error="Could not load visits. Please refresh the page." />}

      <section className="space-y-3">
        <h2 className="font-serif text-xl text-charcoal">
          Waiting for confirmation <span className="text-charcoal-soft">({pendingVisits.length})</span>
        </h2>
        {pendingVisits.length === 0 ? (
          <p className="rounded-lg border border-dashed border-beige-dark p-6 text-center text-sm text-charcoal-soft">
            No check-ins are waiting.
          </p>
        ) : (
          pendingVisits.map((v) => <VisitCard key={v.id} visit={v} canManage={canManage} canRedeem={canRedeem} offers={offers} />)
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-xl text-charcoal">
          Today <span className="text-charcoal-soft">({todayVisits.length})</span>
        </h2>
        {todayVisits.length === 0 ? (
          <p className="text-sm text-charcoal-soft">No confirmed or cancelled visits yet today.</p>
        ) : (
          todayVisits.map((v) => <VisitCard key={v.id} visit={v} canManage={canManage} canRedeem={canRedeem} offers={offers} />)
        )}
      </section>
    </div>
  );
}
