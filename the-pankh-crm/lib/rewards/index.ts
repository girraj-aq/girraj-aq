/**
 * Reward rules and labels shared by the customer portal and the admin panel.
 * The database is the authority (supabase/migrations/*_rewards.sql); the
 * helpers here only decide what to show before a request is made.
 */

export const REWARD_STATUSES = ["selected", "pending", "redeemed", "cancelled", "expired"] as const;
export type RewardStatus = (typeof REWARD_STATUSES)[number];

export const REWARD_STATUS_LABELS: Record<RewardStatus, string> = {
  selected: "Selected",
  pending: "Ready to redeem",
  redeemed: "Redeemed",
  cancelled: "Cancelled",
  expired: "Expired",
};

/** The fields of an offer that customers may see (portal_active_offers). */
export type PublicOffer = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  termsAndConditions: string;
  minBillAmount: number;
  validUntil: string | null;
  redeemWithinDays: number;
  requiresOccasion: boolean;
  occasionWindowDays: number;
};

const DAY_MS = 86_400_000;

function utcDate(y: number, m: number, d: number): number {
  // 29 Feb falls back to 28 Feb in non-leap years, as in the database.
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Date.UTC(y, m - 1, Math.min(d, last));
}

/**
 * Days between `on` and the nearest yearly recurrence of `date` (both
 * YYYY-MM-DD). Mirrors app_private.days_from_occasion. Null without a date.
 */
export function daysFromOccasion(date: string | null | undefined, on: string): number | null {
  if (!date) return null;
  const [, m, d] = date.split("-").map(Number);
  const [y, om, od] = on.split("-").map(Number);
  const target = Date.UTC(y, om - 1, od);
  let best = Infinity;
  for (const year of [y - 1, y, y + 1]) {
    best = Math.min(best, Math.abs(utcDate(year, m, d) - target) / DAY_MS);
  }
  return Math.round(best);
}

/** Whether an occasion offer can be chosen with these dates (mirrors the database rule). */
export function meetsOccasionRule(
  offer: Pick<PublicOffer, "requiresOccasion" | "occasionWindowDays">,
  dates: { birthday?: string | null; anniversary?: string | null },
  on: string,
): boolean {
  if (!offer.requiresOccasion) return true;
  return [dates.birthday, dates.anniversary].some((d) => {
    const days = daysFromOccasion(d, on);
    return days !== null && days <= offer.occasionWindowDays;
  });
}

export function formatRupees(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

/** e.g. "Redeem on the day of your visit" / "Redeem within 7 days of your visit". */
export function redeemWindowLabel(days: number): string {
  return days <= 1 ? "Redeem on the day of your visit" : `Redeem within ${days} days of your visit`;
}

export function occasionLabel(windowDays: number): string {
  return windowDays === 0
    ? "On your birthday or anniversary"
    : `Within ${windowDays} day${windowDays === 1 ? "" : "s"} of your birthday or anniversary`;
}

/** Why an occasion offer cannot be chosen, e.g. "Needs a birthday or anniversary within 3 days." */
export function occasionRequirement(windowDays: number): string {
  return windowDays === 0
    ? "Needs a birthday or anniversary today."
    : `Needs a birthday or anniversary within ${windowDays} day${windowDays === 1 ? "" : "s"}.`;
}
