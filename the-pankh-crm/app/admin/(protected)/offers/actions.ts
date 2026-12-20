"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { staffErrorMessage, type ActionState } from "@/lib/admin/action-error";
import { requirePermission } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { fieldErrors } from "@/lib/validation/customer";
import { offerFromForm, offerToRow } from "@/lib/validation/offer";

export type OfferFormState =
  | {
      error?: string;
      fieldErrors?: Record<string, string>;
      /** What was submitted, so the form can show it again after an error. */
      values?: Record<string, string>;
    }
  | undefined;

const idSchema = z.uuid();

function refresh() {
  revalidatePath("/admin/offers");
  revalidatePath("/admin/rewards");
  revalidatePath("/admin/visits");
  revalidatePath("/check-in");
}

/** Create (no id) or update (with id) an offer. Owner only; RLS enforces it again. */
export async function saveOffer(_prev: OfferFormState, formData: FormData): Promise<OfferFormState> {
  await requirePermission("offers.manage");

  const id = formData.get("id");
  const parsedId = id ? idSchema.safeParse(id) : null;
  if (parsedId && !parsedId.success) return { error: "Unknown offer." };

  const values: Record<string, string> = {};
  for (const [k, v] of formData) if (typeof v === "string" && !k.startsWith("$")) values[k] = v;

  const parsed = offerFromForm(formData);
  if (!parsed.success) {
    return { error: "Please check the highlighted fields.", fieldErrors: fieldErrors(parsed.error), values };
  }

  const supabase = await createSupabaseServerClient();
  const row = offerToRow(parsed.data);
  const { data, error } = parsedId
    ? await supabase.from("offers").update(row).eq("id", parsedId.data).select("id")
    : await supabase.from("offers").insert(row).select("id");

  if (error) {
    if (error.code === "23505") {
      return { error: "Another offer already uses this code.", fieldErrors: { code: "Code already in use" }, values };
    }
    return { error: staffErrorMessage(error, "save offer"), values };
  }
  if (!data?.length) return { error: "You do not have permission to change offers.", values };

  refresh();
  redirect("/admin/offers?saved=1");
}

export async function setOfferActive(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePermission("offers.manage");
  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return { error: "Unknown offer." };
  const active = formData.get("active") === "true";

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("offers").update({ is_active: active }).eq("id", id.data).select("id");
  if (error) return { error: staffErrorMessage(error, "toggle offer") };
  if (!data?.length) return { error: "You do not have permission to change offers." };

  refresh();
  return { success: active ? "Offer enabled." : "Offer disabled. Customers no longer see it." };
}

export async function deleteOffer(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePermission("offers.manage");
  const id = idSchema.safeParse(formData.get("id"));
  if (!id.success) return { error: "Unknown offer." };

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.from("offers").delete().eq("id", id.data).select("id");
  if (error) {
    if (error.code === "23503") {
      return { error: "This offer has rewards in its history, so it cannot be deleted. Disable it instead." };
    }
    return { error: staffErrorMessage(error, "delete offer") };
  }
  if (!data?.length) return { error: "You do not have permission to delete offers." };

  refresh();
  return { success: "Offer deleted." };
}
