"use client";

import {
  formatRupees,
  occasionLabel,
  redeemWindowLabel,
  type PublicOffer,
} from "@/lib/rewards";
import { formatDate } from "@/lib/format";

export const NO_REWARD = "none";

type Props = {
  offers: PublicOffer[];
  /** offer id, NO_REWARD, or "" when nothing is chosen yet. */
  value: string;
  onChange: (value: string) => void;
  /** Offers the customer cannot choose (e.g. no birthday near), with the reason. */
  unavailable?: Record<string, string>;
  error?: string;
};

/** One card per offer, with its conditions and terms always visible. */
export function RewardPicker({ offers, value, onChange, unavailable = {}, error }: Props) {
  return (
    <fieldset className="space-y-3" aria-describedby={error ? "reward-error" : undefined}>
      <legend className="sr-only">Choose your reward</legend>
      {offers.map((offer) => {
        const reason = unavailable[offer.id];
        const checked = value === offer.id;
        return (
          <label
            key={offer.id}
            data-testid={`offer-${offer.code}`}
            className={`block rounded-lg border p-4 transition-colors ${
              reason
                ? "cursor-not-allowed border-beige bg-beige/20 opacity-60"
                : checked
                  ? "cursor-pointer border-olive bg-olive/5 ring-1 ring-olive"
                  : "cursor-pointer border-beige bg-white hover:border-olive/60"
            }`}
          >
            <span className="flex items-start gap-3">
              <input
                type="radio"
                name="reward"
                value={offer.id}
                checked={checked}
                disabled={Boolean(reason)}
                onChange={() => onChange(offer.id)}
                className="mt-1 h-5 w-5 shrink-0 accent-olive"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium text-charcoal">{offer.title}</span>
                {offer.description && <span className="mt-0.5 block text-sm text-charcoal-soft">{offer.description}</span>}
                <span className="mt-2 flex flex-wrap gap-1.5 text-xs">
                  {offer.minBillAmount > 0 && (
                    <Tag>Minimum bill {formatRupees(offer.minBillAmount)}</Tag>
                  )}
                  {offer.requiresOccasion && <Tag>{occasionLabel(offer.occasionWindowDays)}</Tag>}
                  <Tag>{redeemWindowLabel(offer.redeemWithinDays)}</Tag>
                  {offer.validUntil && <Tag>Offer ends {formatDate(offer.validUntil)}</Tag>}
                </span>
                {reason && <span className="mt-2 block text-xs text-danger">{reason}</span>}
                <span className="mt-2 block text-xs leading-relaxed text-charcoal-soft">
                  <span className="font-medium text-charcoal">Terms: </span>
                  {offer.termsAndConditions}
                </span>
              </span>
            </span>
          </label>
        );
      })}

      <label
        className={`flex cursor-pointer items-center gap-3 rounded-lg border p-4 ${
          value === NO_REWARD ? "border-olive bg-olive/5 ring-1 ring-olive" : "border-beige bg-white"
        }`}
      >
        <input
          type="radio"
          name="reward"
          value={NO_REWARD}
          checked={value === NO_REWARD}
          onChange={() => onChange(NO_REWARD)}
          className="h-5 w-5 shrink-0 accent-olive"
        />
        <span className="text-sm text-charcoal">No reward this time</span>
      </label>

      {error && (
        <p id="reward-error" role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function Tag({ children }: { children: React.ReactNode }) {
  return <span className="rounded-full bg-beige/60 px-2 py-0.5 text-charcoal">{children}</span>;
}
