import { z } from "zod";
import { amountSchema } from "@/lib/validation/reward";

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const isoDate = z.iso.date({ error: "Enter a valid date" });

/** Offer form (Owner only). Mirrors the checks on public.offers. */
export const offerSchema = z
  .object({
    code: z
      .string()
      .trim()
      .transform((v) => v.toUpperCase().replace(/[\s-]+/g, "_"))
      .pipe(z.string().regex(/^[A-Z0-9_]{2,40}$/, "2–40 letters, digits or underscores, e.g. FREE_DESSERT")),
    title: z.string().trim().min(2, "Enter a title").max(120),
    description: z.preprocess(blankToUndefined, z.string().trim().max(1000).optional()),
    termsAndConditions: z.string().trim().min(10, "Terms and conditions are shown to customers; please add them").max(4000),
    minBillAmount: z.preprocess((v) => blankToUndefined(v) ?? 0, amountSchema),
    validFrom: z.preprocess(blankToUndefined, isoDate.optional()),
    validUntil: z.preprocess(blankToUndefined, isoDate.optional()),
    redeemWithinDays: z.coerce
      .number({ error: "Enter a number of days" })
      .int("Enter a whole number")
      .min(1, "At least 1 day")
      .max(365, "At most 365 days"),
    requiresOccasion: z.boolean(),
    occasionWindowDays: z.coerce.number().int("Enter a whole number").min(0, "0 or more").max(30, "At most 30 days"),
    isActive: z.boolean(),
    displayOrder: z.coerce.number().int("Enter a whole number").min(0).max(999),
  })
  .refine((o) => !o.validFrom || !o.validUntil || o.validUntil >= o.validFrom, {
    path: ["validUntil"],
    message: "End date must be on or after the start date",
  });

export type OfferInput = z.output<typeof offerSchema>;

/** Reads the offer form. Checkboxes are present only when ticked. */
export function offerFromForm(formData: FormData) {
  const get = (k: string) => formData.get(k) ?? undefined;
  return offerSchema.safeParse({
    code: get("code"),
    title: get("title"),
    description: get("description"),
    termsAndConditions: get("termsAndConditions"),
    minBillAmount: get("minBillAmount"),
    validFrom: get("validFrom"),
    validUntil: get("validUntil"),
    redeemWithinDays: get("redeemWithinDays"),
    requiresOccasion: formData.get("requiresOccasion") === "on",
    occasionWindowDays: get("occasionWindowDays") ?? 0,
    isActive: formData.get("isActive") === "on",
    displayOrder: get("displayOrder") ?? 0,
  });
}

/** Offer form values -> public.offers columns. */
export function offerToRow(o: OfferInput) {
  return {
    code: o.code,
    title: o.title,
    description: o.description ?? null,
    terms_and_conditions: o.termsAndConditions,
    min_bill_amount: o.minBillAmount,
    valid_from: o.validFrom ?? null,
    valid_until: o.validUntil ?? null,
    redeem_within_days: o.redeemWithinDays,
    requires_occasion: o.requiresOccasion,
    occasion_window_days: o.occasionWindowDays,
    is_active: o.isActive,
    display_order: o.displayOrder,
  };
}
