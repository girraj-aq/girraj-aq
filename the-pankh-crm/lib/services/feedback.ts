import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import type { ComplaintCategory, ComplaintStatus } from "@/lib/feedback";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { SubmitFeedbackData } from "@/lib/validation/feedback";

/**
 * Feedback access. At check-in the phone receives a random secret in an
 * HTTP-only cookie; the database keeps only its SHA-256. The feedback page
 * works only with that cookie, and only after staff confirmed the visit.
 */
const COOKIE = "pankh_feedback";
const MAX_AGE_SECONDS = 48 * 60 * 60; // matches app_private.feedback_window()

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const cookieValue = z.string().regex(/^[0-9a-f-]{36}\.[A-Za-z0-9_-]{43}$/);

/** Creates the visit's feedback secret and stores it in this phone's cookie. */
export async function issueFeedbackAccess(visitId: string, submissionKey: string): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.rpc("portal_set_feedback_token", {
    p_visit_id: visitId,
    p_submission_key: submissionKey,
    p_token_hash: sha256(token),
  });
  if (error || data !== true) throw new Error(`feedback token failed: ${error?.code ?? "not set"}`);

  (await cookies()).set(COOKIE, `${visitId}.${token}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

async function readAccess(): Promise<{ visitId: string; tokenHash: string } | null> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw || !cookieValue.safeParse(raw).success) return null;
  const [visitId, token] = raw.split(".");
  if (!z.uuid().safeParse(visitId).success) return null;
  return { visitId, tokenHash: sha256(token) };
}

export async function hasFeedbackAccess(): Promise<boolean> {
  return (await readAccess()) !== null;
}

export type FollowupComplaint = { id: string; ref: number; category: ComplaintCategory; status: ComplaintStatus; created_at: string };

export type FeedbackContext =
  | { state: "none" | "invalid" }
  | { state: "cancelled" | "awaiting_confirmation" | "submitted" | "closed"; visit_ref: number }
  | { state: "ready"; visit_ref: number; is_first_visit: boolean; complaints: FollowupComplaint[] };

export async function getFeedbackContext(): Promise<FeedbackContext> {
  const access = await readAccess();
  if (!access) return { state: "none" };
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.rpc("portal_feedback_context", {
    p_visit_id: access.visitId,
    p_token_hash: access.tokenHash,
  });
  if (error) throw new Error(`feedback context failed: ${error.code}`);
  return data as FeedbackContext;
}

export type SubmitFeedbackOutcome = "submitted" | "already_submitted" | "not_allowed";

export async function submitFeedback(input: SubmitFeedbackData): Promise<SubmitFeedbackOutcome> {
  const access = await readAccess();
  if (!access) return "not_allowed";
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.rpc("portal_submit_feedback", {
    p_visit_id: access.visitId,
    p_token_hash: access.tokenHash,
    p_feedback: input.feedback,
    p_complaints: input.complaints,
    p_followups: input.followups,
  });
  if (error) throw new Error(`feedback submit failed: ${error.code} ${error.message}`);
  return (data as { outcome: SubmitFeedbackOutcome }).outcome;
}
