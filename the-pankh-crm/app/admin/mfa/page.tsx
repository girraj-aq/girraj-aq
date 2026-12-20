import { redirect } from "next/navigation";
import { Brand } from "@/components/shared/brand";
import { getAdminSession } from "@/lib/auth/session";
import { signOut } from "@/lib/auth/actions";
import { MfaForm } from "./mfa-form";

export const metadata = { title: "Verify sign in" };

export default async function MfaPage() {
  const state = await getAdminSession();
  if (state.status === "ok") redirect("/admin");
  if (state.status !== "mfa_required") redirect("/admin/login");

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <Brand />
        <div className="mt-10 rounded-lg border border-beige bg-white p-6 shadow-sm">
          <h1 className="font-serif text-2xl text-charcoal">Two-step verification</h1>
          <p className="mt-1 text-sm text-charcoal-soft">Enter the 6-digit code from your authenticator app.</p>
          <div className="mt-6">
            <MfaForm />
          </div>
          <form action={signOut} className="mt-4 text-center">
            <button className="text-sm text-charcoal-soft underline underline-offset-4">Cancel and sign out</button>
          </form>
        </div>
      </div>
    </main>
  );
}
