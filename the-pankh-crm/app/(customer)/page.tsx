import { Brand } from "@/components/shared/brand";

// Customer check-in (QR flow) is built in Phase 2.
export default function WelcomePage() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 py-16">
      <Brand />
      <div className="mt-10 h-px w-16 bg-gold" />
      <p className="mt-10 max-w-sm text-center font-serif text-2xl text-charcoal">Welcome</p>
      <p className="mt-3 max-w-sm text-center text-sm text-charcoal-soft">
        Guest check-in will be available here soon. Please ask our staff for assistance.
      </p>
    </main>
  );
}
