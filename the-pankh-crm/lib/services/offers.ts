import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { PublicOffer } from "@/lib/rewards";

type OfferRow = {
  id: string;
  code: string;
  title: string;
  description: string | null;
  terms_and_conditions: string;
  min_bill_amount: number | string;
  valid_until: string | null;
  redeem_within_days: number;
  requires_occasion: boolean;
  occasion_window_days: number;
};

/** Offers a customer can choose today: active and inside their validity dates. */
export async function getActiveOffers(): Promise<PublicOffer[]> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.rpc("portal_active_offers");
  if (error) throw new Error(`offers lookup failed: ${error.code}`);
  return ((data ?? []) as OfferRow[]).map((o) => ({
    id: o.id,
    code: o.code,
    title: o.title,
    description: o.description,
    termsAndConditions: o.terms_and_conditions,
    minBillAmount: Number(o.min_bill_amount),
    validUntil: o.valid_until,
    redeemWithinDays: o.redeem_within_days,
    requiresOccasion: o.requires_occasion,
    occasionWindowDays: o.occasion_window_days,
  }));
}
