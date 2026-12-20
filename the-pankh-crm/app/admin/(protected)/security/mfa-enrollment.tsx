"use client";

import { useActionState, useState, useTransition } from "react";
import { confirmMfaEnrollment, startMfaEnrollment, type EnrollmentState } from "@/lib/auth/actions";
import { Field, FormMessage } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";

export function MfaEnrollment() {
  const [started, setStarted] = useState<EnrollmentState>(undefined);
  const [starting, startTransition] = useTransition();
  const [state, confirm] = useActionState(confirmMfaEnrollment, undefined);

  if (state?.done) {
    return <FormMessage success="Two-step verification is now on. You will need your app at your next sign in." />;
  }

  if (!started?.factorId) {
    return (
      <div className="space-y-3">
        <FormMessage error={started?.error} />
        <button
          type="button"
          disabled={starting}
          onClick={() => startTransition(async () => setStarted(await startMfaEnrollment()))}
          className="rounded-md bg-olive px-4 py-2.5 text-sm font-medium text-ivory hover:bg-olive-dark disabled:opacity-60"
        >
          {starting ? "Preparing…" : "Set up authenticator app"}
        </button>
      </div>
    );
  }

  return (
    <form action={confirm} className="space-y-4">
      <p className="text-sm text-charcoal-soft">1. Scan this QR code with your authenticator app.</p>
      {/* Supabase returns the QR code as an inline SVG data URI. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={started.qrCode} alt="MFA QR code" width={180} height={180} className="rounded border border-beige bg-white p-2" />
      <p className="text-xs break-all text-charcoal-soft">
        Can&apos;t scan? Enter this key manually: <span className="font-mono">{started.secret}</span>
      </p>
      <p className="text-sm text-charcoal-soft">2. Enter the 6-digit code shown in the app.</p>
      <input type="hidden" name="factorId" value={started.factorId} />
      <FormMessage error={state?.error} />
      <Field label="Verification code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
      <SubmitButton pendingText="Verifying…">Turn on two-step verification</SubmitButton>
    </form>
  );
}
