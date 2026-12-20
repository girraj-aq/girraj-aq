import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { OfferForm } from "@/components/admin/offer-form";
import { requirePermission } from "@/lib/auth/session";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Edit offer" };

export default async function EditOfferPage({ params }: PageProps<"/admin/offers/[id]/edit">) {
  await requirePermission("offers.manage");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createSupabaseServerClient();
  const { data: o } = await supabase.from("offers").select("*").eq("id", id).maybeSingle();
  if (!o) notFound();

  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/admin/offers" className="text-sm text-charcoal-soft hover:underline">
        ← Offers
      </Link>
      <h1 className="font-serif text-3xl text-charcoal">Edit offer</h1>
      <p className="text-sm text-charcoal-soft">
        Changes apply to new check-ins. Rewards already chosen keep their offer; the minimum bill is checked when the
        reward is redeemed.
      </p>
      <OfferForm
        initial={{
          id: o.id,
          code: o.code,
          title: o.title,
          description: o.description ?? "",
          termsAndConditions: o.terms_and_conditions,
          minBillAmount: String(o.min_bill_amount),
          validFrom: o.valid_from ?? "",
          validUntil: o.valid_until ?? "",
          redeemWithinDays: String(o.redeem_within_days),
          requiresOccasion: o.requires_occasion,
          occasionWindowDays: String(o.occasion_window_days),
          isActive: o.is_active,
          displayOrder: String(o.display_order),
        }}
      />
    </div>
  );
}
