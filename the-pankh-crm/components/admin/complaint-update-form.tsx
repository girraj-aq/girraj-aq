"use client";

import { useActionState } from "react";
import { updateComplaint } from "@/app/admin/(protected)/complaints/actions";
import { FormMessage, SelectField } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { COMPLAINT_STATUSES, type ComplaintStatus } from "@/lib/feedback";

const textareaClass =
  "w-full rounded-md border border-beige-dark bg-white px-3 py-2.5 text-base text-charcoal focus:border-olive focus:outline-none";

type Props = {
  complaintId: string;
  status: ComplaintStatus;
  assignedTo: string | null;
  internalNotes: string | null;
  resolutionDetails: string | null;
  staff: { id: string; full_name: string }[];
};

export function ComplaintUpdateForm({ complaintId, status, assignedTo, internalNotes, resolutionDetails, staff }: Props) {
  const [state, action] = useActionState(updateComplaint, undefined);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="complaintId" value={complaintId} />
      <FormMessage error={state?.error} success={state?.success} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Status"
          name="status"
          defaultValue={status}
          placeholder="Choose…"
          options={COMPLAINT_STATUSES.map((s) => ({ value: s.value, label: s.label }))}
        />
        <SelectField
          label="Assigned to"
          name="assignedTo"
          defaultValue={assignedTo ?? ""}
          placeholder="Nobody"
          options={staff.map((s) => ({ value: s.id, label: s.full_name }))}
        />
      </div>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-charcoal">Internal notes (staff only)</span>
        <textarea name="internalNotes" rows={3} maxLength={4000} defaultValue={internalNotes ?? ""} className={textareaClass} />
      </label>
      <label className="block">
        <span className="mb-1.5 block text-sm font-medium text-charcoal">Resolution details</span>
        <textarea
          name="resolutionDetails"
          rows={3}
          maxLength={4000}
          defaultValue={resolutionDetails ?? ""}
          className={textareaClass}
          placeholder="Required to mark as resolved or closed"
        />
      </label>
      <div className="max-w-xs">
        <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
      </div>
    </form>
  );
}
