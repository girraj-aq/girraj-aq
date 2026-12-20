"use server";

import { revalidatePath } from "next/cache";
import type { PostgrestError } from "@supabase/supabase-js";
import { requirePermission } from "@/lib/auth/session";
import { fromIndiaDateTimeInput } from "@/lib/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cancelVisitSchema, confirmVisitSchema, correctVisitSchema } from "@/lib/validation/visit";

export type VisitActionState = { error?: string; success?: string } | undefined;

/** Turns database errors into messages for staff, without leaking internals. */
function message(error: PostgrestError): string {
  if (error.code === "42501") return "You do not have permission to do this.";
  if (error.code === "P0002" || error.code === "22023") return error.message;
  console.error("visit action failed", error.code, error.message);
  return "Something went wrong. Please refresh and try again.";
}

export async function confirmVisit(_prev: VisitActionState, formData: FormData): Promise<VisitActionState> {
  await requirePermission("visits.confirm");
  const parsed = confirmVisitSchema.safeParse({
    visitId: formData.get("visitId"),
    partySize: formData.get("partySize"),
    note: formData.get("note"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_confirm_visit", {
    p_visit_id: parsed.data.visitId,
    p_party_size: parsed.data.partySize ?? null,
    p_note: parsed.data.note ?? null,
  });
  if (error) return { error: message(error) };

  revalidatePath("/admin/visits");
  return { success: "Visit confirmed." };
}

export async function cancelVisit(_prev: VisitActionState, formData: FormData): Promise<VisitActionState> {
  await requirePermission("visits.confirm");
  const parsed = cancelVisitSchema.safeParse({ visitId: formData.get("visitId"), reason: formData.get("reason") });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_cancel_visit", {
    p_visit_id: parsed.data.visitId,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: message(error) };

  revalidatePath("/admin/visits");
  return { success: "Visit cancelled." };
}

export async function correctVisit(_prev: VisitActionState, formData: FormData): Promise<VisitActionState> {
  await requirePermission("visits.confirm");
  const rawTime = String(formData.get("visitAt") ?? "");
  const visitAt = rawTime ? fromIndiaDateTimeInput(rawTime) : null;
  if (rawTime && !visitAt) return { error: "Enter a valid date and time." };

  const parsed = correctVisitSchema.safeParse({
    visitId: formData.get("visitId"),
    reason: formData.get("reason"),
    partySize: formData.get("partySize"),
    visitAt,
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_correct_visit", {
    p_visit_id: parsed.data.visitId,
    p_reason: parsed.data.reason,
    p_party_size: parsed.data.partySize ?? null,
    p_visit_at: parsed.data.visitAt ?? null,
  });
  if (error) return { error: message(error) };

  revalidatePath("/admin/visits");
  return { success: "Visit corrected. The change and reason are saved in the audit log." };
}
