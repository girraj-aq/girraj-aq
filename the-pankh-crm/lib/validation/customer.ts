import { z } from "zod";
import {
  DINING_PREFERENCES,
  FOOD_CATEGORIES,
  MAX_FAMILY_MEMBERS,
  MAX_PARTY_SIZE,
  optionValues,
  RELATIONS,
  SEATING_PREFERENCES,
} from "@/lib/constants/customer";

/** Accepts "98765 43210", "+91-9876543210", "09876543210"; returns 10 digits. */
export function normaliseMobile(input: unknown): unknown {
  if (typeof input !== "string") return input;
  let digits = input.replace(/[\s\-().]/g, "");
  if (digits.startsWith("+91")) digits = digits.slice(3);
  else if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

export const mobileSchema = z.preprocess(
  normaliseMobile,
  z.string().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number"),
);

export const fullNameSchema = z
  .string()
  .trim()
  .min(2, "Please enter your full name")
  .max(120, "Name is too long")
  .regex(/^[\p{L}\p{M} .'-]+$/u, "Name can only contain letters, spaces and . ' -");

/** Today's date in India (YYYY-MM-DD). */
export function todayInIndia(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(now);
}

const pastDate = (label: string) =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, `Enter a valid ${label}`)
    .refine((d) => !Number.isNaN(Date.parse(d)), `Enter a valid ${label}`)
    .refine((d) => d >= "1900-01-01", `Enter a valid ${label}`)
    .refine((d) => d <= todayInIndia(), `${label[0].toUpperCase()}${label.slice(1)} cannot be in the future`);

/** Empty string → undefined, so optional date inputs can be left blank. */
const optionalDate = (label: string) =>
  z.preprocess((v) => (v === "" || v === null ? undefined : v), pastDate(label).optional());

export const partySizeSchema = z.coerce
  .number({ error: "Enter the number of guests" })
  .int("Enter a whole number")
  .min(1, "At least 1 guest")
  .max(MAX_PARTY_SIZE, `For more than ${MAX_PARTY_SIZE} guests, please speak to our staff`);

export const familyMemberSchema = z.object({
  name: fullNameSchema,
  relation: z.preprocess((v) => (v === "" ? undefined : v), z.enum(optionValues(RELATIONS)).optional()),
  birthday: optionalDate("birthday"),
});

export const preferencesSchema = z.object({
  dining_preference: z.preprocess((v) => (v === "" ? undefined : v), z.enum(optionValues(DINING_PREFERENCES)).optional()),
  favourite_food_categories: z.array(z.enum(optionValues(FOOD_CATEGORIES))).max(FOOD_CATEGORIES.length).default([]),
  seating_preference: z.preprocess((v) => (v === "" ? undefined : v), z.enum(optionValues(SEATING_PREFERENCES)).optional()),
});

/** Step 2 for new customers. */
export const customerDetailsSchema = z.object({
  fullName: fullNameSchema,
  familyMemberCount: z.coerce
    .number({ error: "Enter how many people are in your family" })
    .int("Enter a whole number")
    .min(1, "At least 1")
    .max(50, "Please enter 50 or fewer"),
  partySize: partySizeSchema,
  birthday: optionalDate("birthday"),
  anniversary: optionalDate("anniversary date"),
});

/** The chosen reward; null means "no reward this time". */
const offerIdSchema = z.uuid({ error: "Please choose a reward" }).nullable().default(null);

export const checkInSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("returning"),
    submissionKey: z.uuid(),
    mobile: mobileSchema,
    partySize: partySizeSchema,
    offerId: offerIdSchema,
  }),
  z.object({
    kind: z.literal("new"),
    submissionKey: z.uuid(),
    mobile: mobileSchema,
    details: customerDetailsSchema,
    familyMembers: z.array(familyMemberSchema).max(MAX_FAMILY_MEMBERS).default([]),
    preferences: preferencesSchema.optional(),
    consent: z.literal(true, { error: "Please agree so we can save your details" }),
    offerId: offerIdSchema,
  }),
]);

export type CheckInInput = z.input<typeof checkInSchema>;
export type CheckInData = z.output<typeof checkInSchema>;

/** First validation message per field path, for showing next to inputs. */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in out)) out[key] = issue.message;
  }
  return out;
}
