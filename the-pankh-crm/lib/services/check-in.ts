import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { CheckInData } from "@/lib/validation/customer";

export type CheckInResult =
  | {
      outcome: "created" | "duplicate" | "already_pending";
      visitId: string;
      visitRef: number;
      isNewCustomer: boolean;
      isFirstVisit: boolean;
    }
  | { outcome: "registration_required" }
  | { outcome: "offer_unavailable" };

/**
 * Whether a mobile number is registered. Returns nothing else about the
 * customer: knowing a number must never reveal their details.
 */
export async function lookupMobile(mobile: string): Promise<"new" | "returning"> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.from("customers").select("id").eq("mobile", mobile).maybeSingle();
  if (error) throw new Error(`customer lookup failed: ${error.code}`);
  return data ? "returning" : "new";
}

/** Creates the visit (and, for new customers, the profile) in one transaction. */
export async function submitCheckIn(data: CheckInData): Promise<CheckInResult> {
  const supabase = createSupabaseAdminClient();

  const args =
    data.kind === "new"
      ? {
          p_submission_key: data.submissionKey,
          p_mobile: data.mobile,
          p_party_size: data.details.partySize,
          p_full_name: data.details.fullName,
          p_birthday: data.details.birthday ?? null,
          p_anniversary: data.details.anniversary ?? null,
          p_family_member_count: data.details.familyMemberCount,
          p_family_members: data.familyMembers.map((m) => ({
            name: m.name,
            relation: m.relation ?? null,
            birthday: m.birthday ?? null,
          })),
          p_preferences: data.preferences ?? null,
          p_consent: data.consent,
          p_offer_id: data.offerId,
        }
      : {
          p_submission_key: data.submissionKey,
          p_mobile: data.mobile,
          p_party_size: data.partySize,
          p_offer_id: data.offerId,
        };

  const { data: result, error } = await supabase.rpc("portal_check_in", args);
  if (error) throw new Error(`check-in failed: ${error.code} ${error.message}`);

  const r = result as {
    outcome: CheckInResult["outcome"];
    visit_id?: string;
    visit_ref?: number;
    is_new_customer?: boolean;
    is_first_visit?: boolean;
  };
  if (r.outcome === "registration_required" || r.outcome === "offer_unavailable") return { outcome: r.outcome };
  return {
    outcome: r.outcome,
    visitId: String(r.visit_id),
    visitRef: Number(r.visit_ref),
    isNewCustomer: Boolean(r.is_new_customer),
    isFirstVisit: Boolean(r.is_first_visit),
  };
}
