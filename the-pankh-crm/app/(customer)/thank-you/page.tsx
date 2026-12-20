import Link from "next/link";
import { CustomerHeader } from "@/components/customer/customer-header";
import { formatRupees, redeemWindowLabel } from "@/lib/rewards";
import { getActiveOffers } from "@/lib/services/offers";

export const metadata = { title: "Thank you" };

/**
 * Shows only what is in the URL (visit number, chosen offer code). It reads no
 * customer data: the offer details shown are the public ones from the menu of offers.
 */
export default async function ThankYouPage({ searchParams }: PageProps<"/thank-you">) {
  const { ref, pending, new: isNew, reward } = await searchParams;
  const visitRef = typeof ref === "string" && /^\d{1,12}$/.test(ref) ? ref : null;
  const offer =
    visitRef && typeof reward === "string" && /^[A-Z0-9_]{2,40}$/.test(reward)
      ? (await getActiveOffers()).find((o) => o.code === reward)
      : undefined;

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
            {offer && (
              <div className="mt-6 rounded-md bg-beige/40 p-4 text-left" data-testid="chosen-reward">
                <p className="text-xs tracking-[0.2em] text-gold uppercase">Your reward</p>
                <p className="mt-1 font-medium text-charcoal">{offer.title}</p>
                <p className="mt-1 text-xs text-charcoal-soft">
                  {offer.minBillAmount > 0 && <>Minimum bill {formatRupees(offer.minBillAmount)} · </>}
                  {redeemWindowLabel(offer.redeemWithinDays)}
                </p>
              </div>
            )}
            <p className="mt-6 text-sm text-charcoal-soft">
              {offer
                ? "Our staff will confirm your visit at your table and apply your reward to the bill."
                : "Our staff will confirm your visit at your table."}
            </p>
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
