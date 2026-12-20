import { z } from "zod";

const reason = z.string().trim().min(3, "Please give a reason (at least 3 characters)").max(500);

/** Rupees, up to 2 decimal places. */
export const amountSchema = z.coerce
  .number({ error: "Enter an amount in rupees" })
  .min(0, "Amount cannot be negative")
  .max(10_000_000, "Amount is too large")
  .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, "Use at most 2 decimal places");

export const redeemRewardSchema = z.object({
  redemptionId: z.uuid(),
  billAmount: z.preprocess((v) => (v === "" || v == null ? undefined : v), amountSchema),
});

export const cancelRewardSchema = z.object({
  redemptionId: z.uuid(),
  reason,
});

export const setVisitRewardSchema = z.object({
  visitId: z.uuid(),
  offerId: z.uuid({ error: "Choose an offer" }),
  reason,
});
