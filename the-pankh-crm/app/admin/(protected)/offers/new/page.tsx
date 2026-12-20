import Link from "next/link";
import { EMPTY_OFFER, OfferForm } from "@/components/admin/offer-form";
import { requirePermission } from "@/lib/auth/session";

export const metadata = { title: "New offer" };

export default async function NewOfferPage() {
  await requirePermission("offers.manage");
  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/admin/offers" className="text-sm text-charcoal-soft hover:underline">
        ← Offers
      </Link>
      <h1 className="font-serif text-3xl text-charcoal">New offer</h1>
      <OfferForm initial={EMPTY_OFFER} />
    </div>
  );
}
