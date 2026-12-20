import { connection } from "next/server";
import { CheckInFlow } from "@/components/customer/check-in-flow";
import { CustomerHeader } from "@/components/customer/customer-header";
import { getActiveOffers } from "@/lib/services/offers";

export const metadata = { title: "Check in" };

export default async function CheckInPage() {
  // Offers change when the Owner edits them: read them on every request.
  await connection();
  const offers = await getActiveOffers();

  return (
    <>
      <CustomerHeader />
      <CheckInFlow offers={offers} />
    </>
  );
}
