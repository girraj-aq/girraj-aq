import Link from "next/link";
import { CustomerHeader } from "@/components/customer/customer-header";
import { FeedbackForm } from "@/components/customer/feedback-form";
import { StepShell } from "@/components/customer/step-shell";
import { getFeedbackContext } from "@/lib/services/feedback";

export const metadata = { title: "Feedback" };

/**
 * Feedback for the visit this phone checked in for. Works only with the
 * phone's feedback cookie and only after staff confirmed the visit.
 */
export default async function FeedbackPage() {
  const ctx = await getFeedbackContext();

  return (
    <>
      <CustomerHeader />
      {ctx.state === "ready" ? (
        <StepShell
          title={ctx.is_first_visit ? "How was your first visit?" : "How was your visit?"}
          subtitle={`Visit ${ctx.visit_ref}. Your feedback goes straight to our manager.`}
        >
          <FeedbackForm isFirstVisit={ctx.is_first_visit} complaints={ctx.complaints} />
        </StepShell>
      ) : (
        <section className="rounded-lg border border-beige bg-white p-6 text-center shadow-sm" data-testid={`feedback-${ctx.state}`}>
          <h1 className="font-serif text-2xl text-charcoal">{TITLES[ctx.state]}</h1>
          <p className="mt-3 text-sm text-charcoal-soft">{MESSAGES[ctx.state]}</p>
          {ctx.state === "awaiting_confirmation" && (
            <Link
              href="/feedback"
              prefetch={false}
              className="mt-5 inline-block rounded-md bg-olive px-4 py-3 text-sm font-medium text-ivory hover:bg-olive-dark"
            >
              Check again
            </Link>
          )}
        </section>
      )}
    </>
  );
}

const TITLES = {
  none: "Feedback",
  invalid: "Feedback",
  cancelled: "Feedback",
  awaiting_confirmation: "Almost there",
  submitted: "Thank you!",
  closed: "Feedback closed",
} as const;

const MESSAGES = {
  none: "Feedback opens on the phone you checked in with. Please check in first, or ask our staff for help.",
  invalid: "Feedback opens on the phone you checked in with. Please ask our staff for help.",
  cancelled: "This visit was cancelled, so feedback is not available.",
  awaiting_confirmation:
    "Feedback opens once our staff confirm your visit at your table. Please check again in a few minutes.",
  submitted: "We have received your feedback for this visit.",
  closed: "Feedback for this visit is closed. We look forward to seeing you again!",
} as const;
