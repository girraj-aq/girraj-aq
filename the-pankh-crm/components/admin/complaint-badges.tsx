import { COMPLAINT_STATUSES, FOLLOWUP_RESPONSES, labelFor, type ComplaintStatus, type FollowupResponse } from "@/lib/feedback";

const STATUS_STYLES: Record<ComplaintStatus, string> = {
  open: "bg-danger/10 text-danger",
  in_progress: "bg-gold/20 text-charcoal",
  resolved: "bg-olive/15 text-olive-dark",
  closed: "bg-beige text-charcoal-soft",
};

const RESPONSE_STYLES: Record<FollowupResponse, string> = {
  improved: "bg-olive/15 text-olive-dark",
  partially_improved: "bg-gold/20 text-charcoal",
  not_improved: "bg-danger/10 text-danger",
};

export function ComplaintStatusBadge({ status }: { status: ComplaintStatus }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${STATUS_STYLES[status]}`}>
      {labelFor(COMPLAINT_STATUSES, status)}
    </span>
  );
}

export function FollowupBadge({ response }: { response: FollowupResponse }) {
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${RESPONSE_STYLES[response]}`}>
      {labelFor(FOLLOWUP_RESPONSES, response)}
    </span>
  );
}
