"use server";

import { submitFeedback } from "@/lib/services/feedback";
import { ipBucket, RATE_LIMITS, withinRateLimit } from "@/lib/services/rate-limit";
import { fieldErrors } from "@/lib/validation/customer";
import { submitFeedbackSchema } from "@/lib/validation/feedback";

export type FeedbackActionResult =
  | { ok: true; alreadySubmitted: boolean }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

const SOMETHING_WRONG = "Something went wrong. Please try again or tell our staff.";

/** Saves feedback for the visit in this phone's feedback cookie (checked by the database). */
export async function submitFeedbackAction(input: unknown): Promise<FeedbackActionResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  if (raw.website) return { ok: false, error: SOMETHING_WRONG };

  const parsed = submitFeedbackSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Please check the highlighted answers.", fieldErrors: fieldErrors(parsed.error) };
  }

  const { limit, windowSeconds } = RATE_LIMITS.feedbackPerIp;
  if (!(await withinRateLimit(await ipBucket("feedback"), limit, windowSeconds))) {
    return { ok: false, error: "Too many attempts. Please wait a few minutes." };
  }

  try {
    const outcome = await submitFeedback(parsed.data);
    if (outcome === "not_allowed") {
      return { ok: false, error: "Feedback for this visit is not open. Please ask our staff for help." };
    }
    return { ok: true, alreadySubmitted: outcome === "already_submitted" };
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return { ok: false, error: SOMETHING_WRONG };
  }
}
