import { z } from "zod";
import { partySizeSchema } from "@/lib/validation/customer";

const optionalPartySize = z.preprocess((v) => (v === "" || v == null ? undefined : v), partySizeSchema.optional());
const reason = z.string().trim().min(3, "Please give a reason (at least 3 characters)").max(500);

export const confirmVisitSchema = z.object({
  visitId: z.uuid(),
  partySize: optionalPartySize,
  note: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.string().trim().max(1000).optional()),
});

export const cancelVisitSchema = z.object({
  visitId: z.uuid(),
  reason,
});

export const correctVisitSchema = z
  .object({
    visitId: z.uuid(),
    reason,
    partySize: optionalPartySize,
    visitAt: z.preprocess((v) => (v === "" || v == null ? undefined : v), z.iso.datetime().optional()),
  })
  .refine((v) => v.partySize !== undefined || v.visitAt !== undefined, { message: "Change the guests or the time" });
