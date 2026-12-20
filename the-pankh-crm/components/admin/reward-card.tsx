"use client";

import { cancelReward, redeemReward, setVisitReward } from "@/app/admin/(protected)/rewards/actions";
import { ActionForm } from "@/components/admin/action-form";
import { Field, SelectField } from "@/components/forms/field";
import { formatDateTime } from "@/lib/format";
import { formatRupees, occasionLabel, REWARD_STATUS_LABELS, type RewardStatus } from "@/lib/rewards";

export type RewardView = {
  id: string;
  status: RewardStatus;
  selected_at: string;
  expires_at: string | null;
  bill_amount: number | string | null;
  redeemed_at: string | null;
  cancellation_reason: string | null;
  offer: {
    title: string;
    code: string;
    min_bill_amount: number | string;
    requires_occasion: boolean;
    occasion_window_days: number;
  } | null;
  visit: {
    id: string;
    visit_ref: number;
    party_size: number;
    visit_at: string;
    status: "pending" | "confirmed" | "cancelled";
    customer: { full_name: string; mobile: string; birthday: string | null; anniversary: string | null } | null;
  } | null;
  redeemer: { full_name: string } | null;
};

export type OfferOption = { id: string; title: string };

export const REWARD_STATUS_STYLES: Record<RewardStatus, string> = {
  selected: "bg-gold/15 text-charcoal",
  pending: "bg-olive text-ivory",
  redeemed: "bg-olive/15 text-olive-dark",
  cancelled: "bg-danger/10 text-danger",
  expired: "bg-beige text-charcoal-soft",
};

/** "14 May" — the year is not needed to check an occasion. */
function dayMonth(date: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "UTC", day: "numeric", month: "short" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}

/** Rewards expire at midnight IST; show the last day they can be used, e.g. "20 Dec". */
function lastDay(expiresAt: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short" }).format(
    new Date(new Date(expiresAt).getTime() - 1),
  );
}

export function RewardStatusBadge({ status }: { status: RewardStatus }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${REWARD_STATUS_STYLES[status]}`}>
      {REWARD_STATUS_LABELS[status]}
    </span>
  );
}

export function RewardCard({
  reward,
  canRedeem,
  offers,
}: {
  reward: RewardView;
  canRedeem: boolean;
  offers: OfferOption[];
}) {
  const minBill = Number(reward.offer?.min_bill_amount ?? 0);
  const customer = reward.visit?.customer;
  const hidden = <input type="hidden" name="redemptionId" value={reward.id} />;
  const open = reward.status === "selected" || reward.status === "pending";

  return (
    <article className="rounded-lg border border-beige bg-white p-4" data-testid={`reward-${reward.visit?.visit_ref}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs tracking-[0.15em] text-gold uppercase">Visit {reward.visit?.visit_ref}</p>
          <h3 className="mt-0.5 font-serif text-xl text-charcoal">{reward.offer?.title ?? "Unknown offer"}</h3>
          <p className="text-sm text-charcoal-soft">
            {customer?.full_name} · {customer?.mobile} · {reward.visit?.party_size}{" "}
            {reward.visit?.party_size === 1 ? "guest" : "guests"}
          </p>
        </div>
        <RewardStatusBadge status={reward.status} />
      </div>

      <ul className="mt-2 space-y-0.5 text-sm text-charcoal-soft">
        {minBill > 0 && <li>Minimum bill: {formatRupees(minBill)}</li>}
        {reward.offer?.requires_occasion && (
          <li>
            {occasionLabel(reward.offer.occasion_window_days)}. Registered:{" "}
            {[
              customer?.birthday && `birthday ${dayMonth(customer.birthday)}`,
              customer?.anniversary && `anniversary ${dayMonth(customer.anniversary)}`,
            ]
              .filter(Boolean)
              .join(", ") || "none"}
          </li>
        )}
        {reward.status === "selected" && <li>Confirm the visit first; then the reward can be redeemed.</li>}
        {reward.status === "pending" && reward.expires_at && <li>Redeem by the end of {lastDay(reward.expires_at)}</li>}
        {reward.status === "redeemed" && reward.redeemed_at && (
          <li>
            Redeemed {formatDateTime(reward.redeemed_at)}
            {reward.redeemer && <> by {reward.redeemer.full_name}</>}
            {reward.bill_amount != null && <> · bill {formatRupees(Number(reward.bill_amount))}</>}
          </li>
        )}
        {reward.status === "cancelled" && reward.cancellation_reason && <li>Cancelled: {reward.cancellation_reason}</li>}
      </ul>

      {canRedeem && reward.status === "pending" && (
        <div className="mt-4 max-w-sm">
          <ActionForm action={redeemReward} submitLabel="Redeem reward" pendingLabel="Redeeming…">
            {hidden}
            <Field
              label="Bill amount (₹)"
              name="billAmount"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              required
              hint={minBill > 0 ? `At least ${formatRupees(minBill)}` : "Final bill before the reward"}
            />
          </ActionForm>
        </div>
      )}

      {canRedeem && open && reward.visit && (
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-3 text-sm">
          <ChangeRewardForm visitId={reward.visit.id} offers={offers} label="Change reward" />
          <details className="w-full sm:w-auto sm:min-w-72">
            <summary className="cursor-pointer text-danger underline-offset-4 hover:underline">Cancel reward</summary>
            <div className="mt-3">
              <ActionForm action={cancelReward} submitLabel="Cancel reward" pendingLabel="Cancelling…">
                {hidden}
                <Field label="Reason" name="reason" required minLength={3} maxLength={500} placeholder="e.g. Customer declined" />
              </ActionForm>
            </div>
          </details>
        </div>
      )}
    </article>
  );
}

/** Choose or change a visit's reward; the reason is saved in the audit log. */
export function ChangeRewardForm({ visitId, offers, label }: { visitId: string; offers: OfferOption[]; label: string }) {
  return (
    <details className="w-full sm:w-auto sm:min-w-72">
      <summary className="cursor-pointer text-charcoal-soft underline-offset-4 hover:underline">{label}</summary>
      <div className="mt-3">
        <ActionForm action={setVisitReward} submitLabel="Save reward" pendingLabel="Saving…">
          <input type="hidden" name="visitId" value={visitId} />
          <SelectField
            label="Offer"
            name="offerId"
            required
            placeholder="Choose an offer…"
            options={offers.map((o) => ({ value: o.id, label: o.title }))}
          />
          <Field label="Reason" name="reason" required minLength={3} maxLength={500} placeholder="e.g. Customer asked to change" />
        </ActionForm>
      </div>
    </details>
  );
}
