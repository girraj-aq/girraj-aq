import { AutoRefresh } from "@/components/admin/auto-refresh";
import { ChangeRewardForm, RewardCard } from "@/components/admin/reward-card";
import { FormMessage } from "@/components/forms/field";
import { requirePermission } from "@/lib/auth/session";
import { startOfTodayInIndia } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { asRewards, getOfferOptions, REWARD_COLUMNS } from "@/lib/services/rewards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Rewards" };

export default async function RewardsPage({ searchParams }: PageProps<"/admin/rewards">) {
  const admin = await requirePermission("offers.view");
  const canRedeem = hasPermission(admin.role, "rewards.redeem");
  const supabase = await createSupabaseServerClient();

  // Rewards past their redeem window are marked expired before listing.
  const expiry = await supabase.rpc("admin_expire_rewards");
  if (expiry.error) console.error("expire rewards failed", expiry.error.code);

  const { visit } = await searchParams;
  const searchRef = typeof visit === "string" && /^\d{1,12}$/.test(visit.trim()) ? visit.trim() : null;

  const [ready, waiting, today, offers, search] = await Promise.all([
    supabase.from("offer_redemptions").select(REWARD_COLUMNS).eq("status", "pending").order("expires_at").limit(200),
    supabase.from("offer_redemptions").select(REWARD_COLUMNS).eq("status", "selected").order("selected_at").limit(200),
    supabase
      .from("offer_redemptions")
      .select(REWARD_COLUMNS)
      .in("status", ["redeemed", "cancelled", "expired"])
      .gte("updated_at", startOfTodayInIndia())
      .order("updated_at", { ascending: false })
      .limit(100),
    getOfferOptions(supabase),
    searchRef ? findByVisitRef(supabase, searchRef) : Promise.resolve(null),
  ]);

  const error = ready.error ?? waiting.error ?? today.error;
  const sections = [
    { title: "Ready to redeem", empty: "No rewards are waiting to be redeemed.", rows: asRewards(ready.data) },
    {
      title: "Waiting for visit confirmation",
      empty: "No chosen rewards are waiting for a visit to be confirmed.",
      rows: asRewards(waiting.data),
    },
    { title: "Today’s history", empty: "Nothing redeemed, cancelled or expired yet today.", rows: asRewards(today.data) },
  ];

  return (
    <div className="space-y-8">
      <AutoRefresh seconds={30} />
      <header>
        <h1 className="font-serif text-3xl text-charcoal">Rewards</h1>
        <p className="mt-1 text-sm text-charcoal-soft">
          A reward can be redeemed once the visit is confirmed. Enter the bill amount to redeem it; each reward can be
          redeemed only once.
        </p>
      </header>

      <form className="flex max-w-sm items-end gap-2" role="search">
        <label className="block flex-1">
          <span className="mb-1.5 block text-sm font-medium text-charcoal">Find by visit number</span>
          <input
            name="visit"
            inputMode="numeric"
            defaultValue={searchRef ?? ""}
            placeholder="e.g. 1042"
            className="w-full rounded-md border border-beige-dark bg-white px-3 py-2.5 text-base text-charcoal focus:border-olive focus:outline-none"
          />
        </label>
        <button className="rounded-md bg-olive px-4 py-3 text-sm font-medium text-ivory hover:bg-olive-dark">Find</button>
      </form>

      {error && <FormMessage error="Could not load rewards. Please refresh the page." />}

      {search && (
        <section className="space-y-3" aria-label="Search result">
          <h2 className="font-serif text-xl text-charcoal">Visit {searchRef}</h2>
          {search.kind === "not_found" && <p className="text-sm text-charcoal-soft">No visit with this number.</p>}
          {search.kind === "no_reward" && (
            <div className="rounded-lg border border-beige bg-white p-4 text-sm">
              <p className="text-charcoal">
                No reward was chosen for this visit ({search.visit.customerName}, {search.visit.status}).
              </p>
              {canRedeem && search.visit.status !== "cancelled" && (
                <div className="mt-3">
                  <ChangeRewardForm visitId={search.visit.id} offers={offers} label="Add a reward" />
                </div>
              )}
            </div>
          )}
          {search.kind === "reward" && <RewardCard reward={search.reward} canRedeem={canRedeem} offers={offers} />}
        </section>
      )}

      {sections.map((s) => (
        <section key={s.title} className="space-y-3">
          <h2 className="font-serif text-xl text-charcoal">
            {s.title} <span className="text-charcoal-soft">({s.rows.length})</span>
          </h2>
          {s.rows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-beige-dark p-6 text-center text-sm text-charcoal-soft">
              {s.empty}
            </p>
          ) : (
            s.rows.map((r) => <RewardCard key={r.id} reward={r} canRedeem={canRedeem} offers={offers} />)
          )}
        </section>
      ))}
    </div>
  );
}

type SearchResult =
  | { kind: "not_found" }
  | { kind: "no_reward"; visit: { id: string; status: string; customerName: string } }
  | { kind: "reward"; reward: ReturnType<typeof asRewards>[number] };

async function findByVisitRef(
  supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>,
  ref: string,
): Promise<SearchResult> {
  const { data: visit } = await supabase
    .from("visits")
    .select("id, status, customer:customers(full_name)")
    .eq("visit_ref", ref)
    .maybeSingle();
  if (!visit) return { kind: "not_found" };

  const { data: reward } = await supabase.from("offer_redemptions").select(REWARD_COLUMNS).eq("visit_id", visit.id).maybeSingle();
  if (reward) return { kind: "reward", reward: asRewards([reward])[0] };

  const customer = visit.customer as unknown as { full_name: string } | null;
  return { kind: "no_reward", visit: { id: visit.id, status: visit.status, customerName: customer?.full_name ?? "Unknown" } };
}
