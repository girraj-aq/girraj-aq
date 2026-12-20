import { redirect } from "next/navigation";
import { Brand } from "@/components/shared/brand";
import { FormMessage } from "@/components/forms/field";
import { getAdminSession } from "@/lib/auth/session";
import { LoginForm } from "./login-form";

export const metadata = { title: "Admin Login" };

export default async function AdminLoginPage({ searchParams }: PageProps<"/admin/login">) {
  const state = await getAdminSession();
  if (state.status === "ok") redirect("/admin");
  if (state.status === "mfa_required") redirect("/admin/mfa");

  const { error } = await searchParams;
  const notice = error === "not_authorized" ? "This account does not have admin access." : undefined;

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-12">
      <div className="w-full max-w-sm">
        <Brand />
        <div className="mt-10 rounded-lg border border-beige bg-white p-6 shadow-sm">
          <h1 className="font-serif text-2xl text-charcoal">Staff sign in</h1>
          <p className="mt-1 text-sm text-charcoal-soft">For authorised restaurant staff only.</p>
          <div className="mt-6 space-y-4">
            <FormMessage error={notice} />
            <LoginForm />
          </div>
        </div>
      </div>
    </main>
  );
}
