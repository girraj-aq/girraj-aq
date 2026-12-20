import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { OfferOption, RewardView } from "@/components/admin/reward-card";

/** Columns for a reward card: offer, visit, customer and the staff member who redeemed it. */
export const REWARD_COLUMNS = `
  id, status, selected_at, expires_at, bill_amount, redeemed_at, cancellation_reason,
  offer:offers(title, code, min_bill_amount, requires_occasion, occasion_window_days),
  visit:visits!offer_redemptions_visit_fk(id, visit_ref, party_size, visit_at, status,
    customer:customers(full_name, mobile, birthday, anniversary)),
  redeemer:admin_users!offer_redemptions_redeemed_by_fkey(full_name)
`;

export function asRewards(data: unknown): RewardView[] {
  return (data ?? []) as RewardView[];
}

/** Active offers for the staff "change reward" list (the database re-checks eligibility). */
export async function getOfferOptions(supabase: SupabaseClient): Promise<OfferOption[]> {
  const { data } = await supabase
    .from("offers")
    .select("id, title")
    .eq("is_active", true)
    .order("display_order")
    .order("title");
  return (data ?? []) as OfferOption[];
}
