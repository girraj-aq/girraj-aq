import { CheckInFlow } from "@/components/customer/check-in-flow";
import { CustomerHeader } from "@/components/customer/customer-header";

export const metadata = { title: "Check in" };

export default function CheckInPage() {
  return (
    <>
      <CustomerHeader />
      <CheckInFlow />
    </>
  );
}
