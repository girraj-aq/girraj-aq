import Link from "next/link";
import { CustomerHeader } from "@/components/customer/customer-header";

export const metadata = { title: "Thank you" };

/** Shows only what is in the URL (the visit number); it reads no customer data. */
export default async function ThankYouPage({ searchParams }: PageProps<"/thank-you">) {
  const { ref, pending, new: isNew } = await searchParams;
  const visitRef = typeof ref === "string" && /^\d{1,12}$/.test(ref) ? ref : null;

  return (
    <>
      <CustomerHeader />
      <section className="rounded-lg border border-beige bg-white p-6 text-center shadow-sm">
        <h1 className="font-serif text-3xl text-charcoal">{isNew === "1" ? "Welcome to the family!" : "Thank you!"}</h1>
        {visitRef ? (
          <>
            <p className="mt-3 text-sm text-charcoal-soft">
              {pending === "1"
                ? "You are already checked in. Please show this number to our staff."
                : "You are checked in. Please show this number to our staff."}
            </p>
            <p className="mt-6 text-xs tracking-[0.2em] text-gold uppercase">Visit number</p>
            <p className="mt-1 font-serif text-6xl text-charcoal" data-testid="visit-ref">
              {visitRef}
            </p>
            <p className="mt-6 text-sm text-charcoal-soft">Our staff will confirm your visit at your table.</p>
          </>
        ) : (
          <p className="mt-3 text-sm text-charcoal-soft">Please ask our staff for help with your check-in.</p>
        )}
      </section>
      <Link href="/" className="mt-6 text-center text-sm text-charcoal-soft underline-offset-4 hover:underline">
        Back to start
      </Link>
    </>
  );
}
