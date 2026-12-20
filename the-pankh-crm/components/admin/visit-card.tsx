"use client";

import { useActionState } from "react";
import { cancelVisit, confirmVisit, correctVisit, type VisitActionState } from "@/app/admin/(protected)/visits/actions";
import { Field, FormMessage } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";
import { formatDateTime, toIndiaDateTimeInput } from "@/lib/format";

export type VisitView = {
  id: string;
  visit_ref: number;
  visit_number: number;
  visit_at: string;
  party_size: number;
  status: "pending" | "confirmed" | "cancelled";
  is_first_visit: boolean;
  staff_notes: string | null;
  cancellation_reason: string | null;
  customer: { full_name: string; mobile: string } | null;
  confirmer: { full_name: string } | null;
};

const STATUS_STYLES = {
  pending: "bg-gold/15 text-charcoal",
  confirmed: "bg-olive/15 text-olive-dark",
  cancelled: "bg-danger/10 text-danger",
};

function ActionForm({
  action,
  children,
  submitLabel,
  pendingLabel,
}: {
  action: (state: VisitActionState, formData: FormData) => Promise<VisitActionState>;
  children: React.ReactNode;
  submitLabel: string;
  pendingLabel: string;
}) {
  const [state, formAction] = useActionState(action, undefined);
  return (
    <form action={formAction} className="space-y-3">
      <FormMessage error={state?.error} success={state?.success} />
      {children}
      <SubmitButton pendingText={pendingLabel}>{submitLabel}</SubmitButton>
    </form>
  );
}

export function VisitCard({ visit, canManage }: { visit: VisitView; canManage: boolean }) {
  const hidden = <input type="hidden" name="visitId" value={visit.id} />;

  return (
    <article className="rounded-lg border border-beige bg-white p-4" data-testid={`visit-${visit.visit_ref}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs tracking-[0.15em] text-gold uppercase">Visit {visit.visit_ref}</p>
          <h3 className="mt-0.5 font-serif text-xl text-charcoal">{visit.customer?.full_name ?? "Unknown customer"}</h3>
          <p className="text-sm text-charcoal-soft">
            {visit.customer?.mobile} · {visit.party_size} {visit.party_size === 1 ? "guest" : "guests"} ·{" "}
            {formatDateTime(visit.visit_at)}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-xs font-medium">
          <span className={`rounded-full px-2.5 py-1 ${visit.is_first_visit ? "bg-olive text-ivory" : "bg-beige text-charcoal"}`}>
            {visit.is_first_visit ? "First visit" : `Check-in #${visit.visit_number}`}
          </span>
          <span className={`rounded-full px-2.5 py-1 capitalize ${STATUS_STYLES[visit.status]}`}>{visit.status}</span>
        </div>
      </div>

      {(visit.staff_notes || visit.cancellation_reason || visit.confirmer) && (
        <p className="mt-2 text-sm text-charcoal-soft">
          {visit.confirmer && <>Confirmed by {visit.confirmer.full_name}. </>}
          {visit.staff_notes && <>Note: {visit.staff_notes}. </>}
          {visit.cancellation_reason && <>Cancelled: {visit.cancellation_reason}</>}
        </p>
      )}

      {canManage && visit.status === "pending" && (
        <div className="mt-4 max-w-md">
          <ActionForm action={confirmVisit} submitLabel="Confirm visit" pendingLabel="Confirming…">
            {hidden}
            <div className="grid grid-cols-[6rem_1fr] gap-3">
              <Field label="Guests" name="partySize" type="number" min={1} max={50} defaultValue={visit.party_size} />
              <Field label="Note (optional)" name="note" placeholder="e.g. Table 7" maxLength={1000} />
            </div>
          </ActionForm>
        </div>
      )}

      {canManage && visit.status !== "cancelled" && (
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-3 text-sm">
          <details className="group w-full sm:w-auto sm:min-w-72">
            <summary className="cursor-pointer text-charcoal-soft underline-offset-4 hover:underline">Correct visit</summary>
            <div className="mt-3">
              <ActionForm action={correctVisit} submitLabel="Save correction" pendingLabel="Saving…">
                {hidden}
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Guests" name="partySize" type="number" min={1} max={50} placeholder={String(visit.party_size)} />
                  <Field
                    label="Visit time"
                    name="visitAt"
                    type="datetime-local"
                    hint={`Now: ${formatDateTime(visit.visit_at)}`}
                    max={toIndiaDateTimeInput(new Date().toISOString())}
                  />
                </div>
                <Field label="Reason" name="reason" required minLength={3} maxLength={500} />
              </ActionForm>
            </div>
          </details>
          <details className="group w-full sm:w-auto sm:min-w-72">
            <summary className="cursor-pointer text-danger underline-offset-4 hover:underline">Cancel visit</summary>
            <div className="mt-3">
              <ActionForm action={cancelVisit} submitLabel="Cancel visit" pendingLabel="Cancelling…">
                {hidden}
                <Field label="Reason" name="reason" required minLength={3} maxLength={500} placeholder="e.g. Customer not present" />
              </ActionForm>
            </div>
          </details>
        </div>
      )}
    </article>
  );
}
