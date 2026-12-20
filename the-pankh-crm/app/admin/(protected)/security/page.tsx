import { requireAdmin } from "@/lib/auth/session";
import { MfaEnrollment } from "./mfa-enrollment";

export const metadata = { title: "Account security" };

export default async function SecurityPage() {
  const admin = await requireAdmin();

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="font-serif text-3xl text-charcoal">Account security</h1>
      <section className="rounded-lg border border-beige bg-white p-5">
        <h2 className="font-serif text-xl text-charcoal">Two-step verification</h2>
        {admin.mfaEnabled ? (
          <p className="mt-2 text-sm text-olive-dark">
            On. You will be asked for a code from your authenticator app each time you sign in.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-charcoal-soft">
              Add a second step to your sign in using an authenticator app such as Google Authenticator or
              Microsoft Authenticator.
            </p>
            <div className="mt-4">
              <MfaEnrollment />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
