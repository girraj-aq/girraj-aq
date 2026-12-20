import Link from "next/link";
import { Brand } from "@/components/shared/brand";

export default function WelcomePage() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center text-center">
      <Brand />
      <div className="mt-10 h-px w-16 bg-gold" />
      <h1 className="mt-10 font-serif text-4xl text-charcoal">Welcome</h1>
      <p className="mt-3 max-w-xs text-sm text-charcoal-soft">
        Check in for your visit to enjoy our loyalty rewards and birthday surprises.
      </p>
      <Link
        href="/check-in"
        className="mt-10 w-full max-w-xs rounded-md bg-olive px-4 py-3.5 text-sm font-medium tracking-wide text-ivory transition-colors hover:bg-olive-dark"
      >
        Check in
      </Link>
      <p className="mt-4 text-xs text-charcoal-soft">Takes less than a minute.</p>
    </div>
  );
}
