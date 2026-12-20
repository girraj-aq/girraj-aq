"use server";

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAdmin, resolveAdminSession } from "@/lib/auth/session";
import { loginSchema, mfaEnrollmentSchema, totpCodeSchema } from "@/lib/validation/auth";

export type FormState = { error?: string; success?: string } | undefined;

const GENERIC_LOGIN_ERROR = "Invalid email or password.";

export async function signIn(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = loginSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });
  if (!parsed.success) return { error: GENERIC_LOGIN_ERROR };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    // Supabase Auth applies its own rate limits to repeated failures.
    return { error: error.status === 429 ? "Too many attempts. Please wait and try again." : GENERIC_LOGIN_ERROR };
  }

  const state = await resolveAdminSession(supabase);
  if (state.status === "not_authorized") {
    await supabase.auth.signOut();
    return { error: "This account does not have admin access." };
  }
  if (state.status === "mfa_required") redirect("/admin/mfa");
  if (state.status !== "ok") return { error: GENERIC_LOGIN_ERROR };

  redirect("/admin");
}

export async function signOut(): Promise<void> {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/admin/login");
}

/** Second step of login for admins who have an authenticator app enrolled. */
export async function verifyMfa(_prev: FormState, formData: FormData): Promise<FormState> {
  const code = totpCodeSchema.safeParse(formData.get("code"));
  if (!code.success) return { error: code.error.issues[0]?.message };

  const supabase = await createSupabaseServerClient();
  const { data: factors, error: listError } = await supabase.auth.mfa.listFactors();
  if (listError) redirect("/admin/login");

  const factor = factors?.totp?.[0];
  if (!factor) redirect("/admin");

  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.data });
  if (error) return { error: "That code is not valid. Try the latest code." };

  redirect("/admin");
}

export type EnrollmentState =
  | { error?: string; factorId?: string; qrCode?: string; secret?: string; done?: boolean }
  | undefined;

/** Step 1 of turning on MFA: create a TOTP factor and show its QR code. */
export async function startMfaEnrollment(): Promise<EnrollmentState> {
  await requireAdmin();
  const supabase = await createSupabaseServerClient();

  // Remove abandoned, never-verified factors from earlier attempts.
  const { data: factors } = await supabase.auth.mfa.listFactors();
  for (const factor of factors?.all ?? []) {
    if (factor.status === "unverified") {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `Authenticator ${new Date().toISOString().slice(0, 10)}`,
  });
  if (error || !data) return { error: "Could not start MFA setup. Please try again." };

  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

/** Step 2 of turning on MFA: confirm the first code from the app. */
export async function confirmMfaEnrollment(prev: EnrollmentState, formData: FormData): Promise<EnrollmentState> {
  await requireAdmin();
  const parsed = mfaEnrollmentSchema.safeParse({
    factorId: formData.get("factorId"),
    code: formData.get("code"),
  });
  if (!parsed.success) return { ...prev, error: parsed.error.issues[0]?.message };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.mfa.challengeAndVerify(parsed.data);
  if (error) return { ...prev, error: "That code is not valid. Try the latest code." };

  return { done: true };
}
