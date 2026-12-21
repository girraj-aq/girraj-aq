import { z } from "zod";
import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_STATUSES,
  FOLLOWUP_RESPONSES,
  IMPROVEMENT_AREAS,
  RATING_ASPECTS,
  values,
} from "@/lib/feedback";

const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().trim().max(max, `At most ${max} characters`).optional(),
  );

const rating = z.coerce
  .number({ error: "Choose 1 to 5 stars" })
  .int()
  .min(1, "Choose 1 to 5 stars")
  .max(5, "Choose 1 to 5 stars");
const optionalRating = z.preprocess((v) => (v === "" || v == null || v === 0 ? undefined : v), rating.optional());

const ratingFields = Object.fromEntries(RATING_ASPECTS.map((a) => [a.key, optionalRating])) as Record<
  (typeof RATING_ASPECTS)[number]["key"],
  typeof optionalRating
>;

export const feedbackAnswersSchema = z.object({
  overall_rating: z.preprocess((v) => (v === "" || v == null || v === 0 ? undefined : v), rating),
  liked_most: optionalText(1000),
  ...ratingFields,
  suggestions: optionalText(2000),
  improvement_areas: z.array(z.enum(values(IMPROVEMENT_AREAS))).max(20).default([]),
});

export const newComplaintSchema = z.object({
  category: z.enum(values(COMPLAINT_CATEGORIES), { error: "Choose what the complaint is about" }),
  description: z
    .string()
    .trim()
    .min(3, "Please describe the problem (at least 3 characters)")
    .max(2000, "At most 2000 characters"),
});

export const followupSchema = z.object({
  complaint_id: z.uuid(),
  response: z.enum(values(FOLLOWUP_RESPONSES), { error: "Please choose an answer" }),
  comment: optionalText(1000),
});

export const submitFeedbackSchema = z
  .object({
    feedback: feedbackAnswersSchema.nullable(),
    complaints: z
      .array(newComplaintSchema)
      .max(5)
      .default([])
      .refine((list) => new Set(list.map((c) => c.category)).size === list.length, {
        message: "Please add only one complaint per category",
      }),
    followups: z
      .array(followupSchema)
      .max(50)
      .default([])
      .refine((list) => new Set(list.map((f) => f.complaint_id)).size === list.length, {
        message: "Each earlier complaint can be answered once",
      }),
  })
  .refine((v) => v.feedback || v.complaints.length || v.followups.length, {
    message: "Please answer at least one question",
  });

export type SubmitFeedbackInput = z.input<typeof submitFeedbackSchema>;
export type SubmitFeedbackData = z.output<typeof submitFeedbackSchema>;

export const updateComplaintSchema = z.object({
  complaintId: z.uuid(),
  status: z.enum(values(COMPLAINT_STATUSES), { error: "Choose a status" }),
  assignedTo: z.preprocess((v) => (v === "" || v == null ? null : v), z.uuid().nullable()),
  internalNotes: optionalText(4000),
  resolutionDetails: optionalText(4000),
});
