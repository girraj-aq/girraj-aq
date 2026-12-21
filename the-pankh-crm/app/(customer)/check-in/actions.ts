"use server";

import { lookupMobile, submitCheckIn } from "@/lib/services/check-in";
import { issueFeedbackAccess } from "@/lib/services/feedback";
import { ipBucket, mobileBucket, RATE_LIMITS, withinRateLimit } from "@/lib/services/rate-limit";
import { checkInSchema, fieldErrors, mobileSchema } from "@/lib/validation/customer";

const TOO_MANY = "Too many attempts. Please wait a few minutes or ask our staff for help.";
const SOMETHING_WRONG = "Something went wrong. Please try again or ask our staff for help.";

export type LookupResult = { ok: true; status: "new" | "returning"; mobile: string } | { ok: false; error: string };

export async function lookupMobileAction(input: { mobile: string; website?: string }): Promise<LookupResult> {
  // Honeypot: real people never fill this hidden field.
  if (input?.website) return { ok: false, error: SOMETHING_WRONG };

  const mobile = mobileSchema.safeParse(input?.mobile);
  if (!mobile.success) return { ok: false, error: mobile.error.issues[0].message };

  const { limit, windowSeconds } = RATE_LIMITS.lookupPerIp;
  if (!(await withinRateLimit(await ipBucket("lookup"), limit, windowSeconds))) {
    return { ok: false, error: TOO_MANY };
  }

  try {
    return { ok: true, status: await lookupMobile(mobile.data), mobile: mobile.data };
  } catch (e) {
    console.error(e);
    return { ok: false, error: SOMETHING_WRONG };
  }
}

export type CheckInActionResult =
  | { ok: true; visitRef: number; alreadyPending: boolean; isNewCustomer: boolean }
  | {
      ok: false;
      error: string;
      fieldErrors?: Record<string, string>;
      registrationRequired?: boolean;
      offerUnavailable?: boolean;
    };

export async function submitCheckInAction(input: unknown): Promise<CheckInActionResult> {
  const raw = (input ?? {}) as Record<string, unknown>;
  if (raw.website) return { ok: false, error: SOMETHING_WRONG };

  const parsed = checkInSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, error: "Please check the highlighted fields.", fieldErrors: fieldErrors(parsed.error) };
  }
  const data = parsed.data;

  const perIp = RATE_LIMITS.checkInPerIp;
  const perMobile = RATE_LIMITS.checkInPerMobile;
  if (
    !(await withinRateLimit(await ipBucket("checkin"), perIp.limit, perIp.windowSeconds)) ||
    !(await withinRateLimit(mobileBucket("checkin", data.mobile), perMobile.limit, perMobile.windowSeconds))
  ) {
    return { ok: false, error: TOO_MANY };
  }

  try {
    const result = await submitCheckIn(data);
    if (result.outcome === "registration_required") {
      return { ok: false, error: "Please register first.", registrationRequired: true };
    }
    if (result.outcome === "offer_unavailable") {
      return {
        ok: false,
        error: "This reward isn't available for this visit. Please choose another.",
        offerUnavailable: true,
      };
    }
    // This phone (and only this phone) may give feedback for the visit.
    // A check-in from another phone for an already-waiting visit gets nothing.
    if (result.outcome !== "already_pending") {
      try {
        await issueFeedbackAccess(result.visitId, data.submissionKey);
      } catch (e) {
        console.error(e instanceof Error ? e.message : e);
      }
    }
    return {
      ok: true,
      visitRef: result.visitRef,
      alreadyPending: result.outcome === "already_pending",
      isNewCustomer: result.isNewCustomer,
    };
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return { ok: false, error: SOMETHING_WRONG };
  }
}
