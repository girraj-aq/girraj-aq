"use server";

import { revalidatePath } from "next/cache";
import { staffErrorMessage, type ActionState } from "@/lib/admin/action-error";
import { requirePermission } from "@/lib/auth/session";
import { formatRupees } from "@/lib/rewards";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cancelRewardSchema, redeemRewardSchema, setVisitRewardSchema } from "@/lib/validation/reward";

function refresh() {
  revalidatePath("/admin/rewards");
  revalidatePath("/admin/visits");
}

/** Staff redeem a reward against the bill. Only the database decides if it is allowed. */
export async function redeemReward(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePermission("rewards.redeem");
  const parsed = redeemRewardSchema.safeParse({
    redemptionId: formData.get("redemptionId"),
    billAmount: formData.get("billAmount"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_redeem_reward", {
    p_redemption_id: parsed.data.redemptionId,
    p_bill_amount: parsed.data.billAmount,
  });
  if (error) {
    if (error.code === "PK003") {
      const min = Number(/[\d.]+$/.exec(error.message)?.[0]);
      return { error: `The bill is below this offer's minimum of ${Number.isFinite(min) ? formatRupees(min) : "the set amount"}.` };
    }
    return { error: staffErrorMessage(error, "redeem reward") };
  }

  refresh();
  return { success: "Reward redeemed." };
}

export async function cancelReward(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePermission("rewards.redeem");
  const parsed = cancelRewardSchema.safeParse({
    redemptionId: formData.get("redemptionId"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_cancel_reward", {
    p_redemption_id: parsed.data.redemptionId,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: staffErrorMessage(error, "cancel reward") };

  refresh();
  return { success: "Reward cancelled." };
}

/** Choose or change the reward for a visit (e.g. the customer changed their mind). */
export async function setVisitReward(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePermission("rewards.redeem");
  const parsed = setVisitRewardSchema.safeParse({
    visitId: formData.get("visitId"),
    offerId: formData.get("offerId"),
    reason: formData.get("reason"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_set_visit_reward", {
    p_visit_id: parsed.data.visitId,
    p_offer_id: parsed.data.offerId,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: staffErrorMessage(error, "set visit reward") };

  refresh();
  return { success: "Reward updated." };
}
