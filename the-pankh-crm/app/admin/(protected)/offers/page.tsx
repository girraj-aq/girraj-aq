import Link from "next/link";
import { OfferRowActions } from "@/components/admin/offer-row-actions";
import { FormMessage } from "@/components/forms/field";
import { requirePermission } from "@/lib/auth/session";
import { formatDate } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { formatRupees, occasionLabel, redeemWindowLabel } from "@/lib/rewards";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Offers" };

type OfferListRow = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  terms_and_conditions: string;
  min_bill_amount: number | string;
  valid_from: string | null;
  valid_until: string | null;
  redeem_within_days: number;
  requires_occasion: boolean;
  occasion_window_days: number;
  is_active: boolean;
  display_order: number;
};

export default async function OffersPage({ searchParams }: PageProps<"/admin/offers">) {
  const admin = await requirePermission("offers.view");
  const canManage = hasPermission(admin.role, "offers.manage");
  const { saved } = await searchParams;

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("offers")
    .select(
      "id, code, title, description, terms_and_conditions, min_bill_amount, valid_from, valid_until, redeem_within_days, requires_occasion, occasion_window_days, is_active, display_order",
    )
    .order("display_order")
    .order("title");
  const offers = (data ?? []) as OfferListRow[];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-serif text-3xl text-charcoal">Offers</h1>
          <p className="mt-1 text-sm text-charcoal-soft">
            {canManage
              ? "Customers choose one active offer per visit. Changes apply to new check-ins straight away."
              : "Customers choose one active offer per visit. Only the Owner can change offers."}
          </p>
        </div>
        {canManage && (
          <Link
            href="/admin/offers/new"
            className="rounded-md bg-olive px-4 py-2.5 text-sm font-medium text-ivory hover:bg-olive-dark"
          >
            New offer
          </Link>
        )}
      </header>

      <FormMessage success={saved === "1" ? "Offer saved." : undefined} />
      {error && <FormMessage error="Could not load offers. Please refresh the page." />}

      <ul className="space-y-3">
        {offers.map((o) => (
          <li key={o.id} className="rounded-lg border border-beige bg-white p-4" data-testid={`offer-row-${o.code}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-xs text-charcoal-soft">{o.code}</p>
                <h2 className="font-serif text-xl text-charcoal">{o.title}</h2>
                {o.description && <p className="mt-1 text-sm text-charcoal-soft">{o.description}</p>}
              </div>
              <span
                className={`rounded-full px-2.5 py-1 text-xs font-medium ${
                  o.is_active ? "bg-olive/15 text-olive-dark" : "bg-beige text-charcoal-soft"
                }`}
              >
                {o.is_active ? "Active" : "Disabled"}
              </span>
            </div>

            <dl className="mt-3 grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <Detail term="Minimum bill">
                {Number(o.min_bill_amount) > 0 ? formatRupees(Number(o.min_bill_amount)) : "None"}
              </Detail>
              <Detail term="When">{redeemWindowLabel(o.redeem_within_days)}</Detail>
              <Detail term="Validity">
                {o.valid_from || o.valid_until
                  ? `${o.valid_from ? formatDate(o.valid_from) : "Any time"} – ${o.valid_until ? formatDate(o.valid_until) : "no end date"}`
                  : "No end date"}
              </Detail>
              {o.requires_occasion && <Detail term="Condition">{occasionLabel(o.occasion_window_days)}</Detail>}
            </dl>
            <details className="mt-2 text-sm">
              <summary className="cursor-pointer text-charcoal-soft">Terms and conditions</summary>
              <p className="mt-1 whitespace-pre-line text-charcoal">{o.terms_and_conditions}</p>
            </details>

            {canManage && (
              <div className="mt-4 flex flex-wrap items-start gap-3">
                <Link
                  href={`/admin/offers/${o.id}/edit`}
                  className="rounded-md border border-beige-dark px-3 py-1.5 text-sm text-charcoal hover:bg-beige"
                >
                  Edit
                </Link>
                <OfferRowActions id={o.id} isActive={o.is_active} title={o.title} />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Detail({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="text-charcoal-soft">{term}:</dt>
      <dd className="text-charcoal">{children}</dd>
    </div>
  );
}
