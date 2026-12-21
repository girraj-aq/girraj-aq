"use server";

import { revalidatePath } from "next/cache";
import { staffErrorMessage, type ActionState } from "@/lib/admin/action-error";
import { requirePermission } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { updateComplaintSchema } from "@/lib/validation/feedback";

/** Status, assignment, internal notes and resolution. Audited by the database. */
export async function updateComplaint(_prev: ActionState, formData: FormData): Promise<ActionState> {
  await requirePermission("complaints.manage");
  const parsed = updateComplaintSchema.safeParse({
    complaintId: formData.get("complaintId"),
    status: formData.get("status"),
    assignedTo: formData.get("assignedTo"),
    internalNotes: formData.get("internalNotes"),
    resolutionDetails: formData.get("resolutionDetails"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const d = parsed.data;

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("admin_update_complaint", {
    p_complaint_id: d.complaintId,
    p_status: d.status,
    p_assigned_to: d.assignedTo,
    p_internal_notes: d.internalNotes ?? null,
    p_resolution_details: d.resolutionDetails ?? null,
  });
  if (error) return { error: staffErrorMessage(error, "update complaint") };

  revalidatePath("/admin/complaints");
  revalidatePath(`/admin/complaints/${d.complaintId}`);
  return { success: "Complaint updated." };
}
