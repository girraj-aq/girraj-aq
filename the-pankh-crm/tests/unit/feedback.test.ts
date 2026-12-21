import { describe, expect, it } from "vitest";
import { COMPLAINT_CATEGORIES, FOLLOWUP_RESPONSES, labelFor, RATING_ASPECTS } from "@/lib/feedback";
import { submitFeedbackSchema, updateComplaintSchema } from "@/lib/validation/feedback";

const A = "4f7c1c1e-2b3a-4d5e-8f90-123456789abc";
const B = "5f7c1c1e-2b3a-4d5e-8f90-123456789abc";

describe("feedback vocabulary", () => {
  it("covers every rating question in the plan", () => {
    expect(RATING_ASPECTS.map((a) => a.label)).toEqual([
      "Food quality",
      "Food taste",
      "Restaurant ambience",
      "Interior and decoration",
      "Staff behaviour",
      "Service speed",
      "Cleanliness",
      "Seating arrangement",
      "Garden and outdoor area",
    ]);
  });

  it("matches the database enums", () => {
    expect(COMPLAINT_CATEGORIES.map((c) => c.value)).toEqual([
      "food_quality", "food_taste", "service_speed", "staff_behaviour", "cleanliness",
      "ambience", "seating", "garden_outdoor", "billing", "other",
    ]);
    expect(FOLLOWUP_RESPONSES.map((r) => r.value)).toEqual(["improved", "partially_improved", "not_improved"]);
    expect(labelFor(FOLLOWUP_RESPONSES, "partially_improved")).toBe("Improved partially");
  });
});

describe("submitFeedbackSchema", () => {
  it("accepts full first-visit feedback and drops empty answers", () => {
    const r = submitFeedbackSchema.parse({
      feedback: {
        overall_rating: 4,
        liked_most: "  ",
        food_quality_rating: 5,
        service_speed_rating: 0,
        suggestions: "More parking",
        improvement_areas: ["service_speed"],
      },
    });
    expect(r.feedback).toMatchObject({ overall_rating: 4, food_quality_rating: 5, suggestions: "More parking" });
    expect(r.feedback?.liked_most).toBeUndefined();
    expect(r.feedback?.service_speed_rating).toBeUndefined();
    expect(r.complaints).toEqual([]);
  });

  it("requires an overall rating whenever feedback is given", () => {
    const r = submitFeedbackSchema.safeParse({ feedback: { overall_rating: 0, suggestions: "x" } });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["feedback", "overall_rating"]);
  });

  it("rejects ratings outside 1–5 and unknown areas", () => {
    expect(submitFeedbackSchema.safeParse({ feedback: { overall_rating: 6 } }).success).toBe(false);
    expect(submitFeedbackSchema.safeParse({ feedback: { overall_rating: 3, food_taste_rating: 9 } }).success).toBe(false);
    expect(submitFeedbackSchema.safeParse({ feedback: { overall_rating: 3, improvement_areas: ["parking"] } }).success).toBe(false);
  });

  it("validates complaints: category, description, one per category", () => {
    const ok = { category: "cleanliness", description: "Sticky table" };
    expect(submitFeedbackSchema.safeParse({ feedback: null, complaints: [ok] }).success).toBe(true);
    expect(submitFeedbackSchema.safeParse({ feedback: null, complaints: [{ ...ok, category: "" }] }).success).toBe(false);
    expect(submitFeedbackSchema.safeParse({ feedback: null, complaints: [{ ...ok, description: "x" }] }).success).toBe(false);
    expect(submitFeedbackSchema.safeParse({ feedback: null, complaints: [ok, ok] }).success).toBe(false);
  });

  it("validates follow-ups: one answer per earlier complaint", () => {
    const f = { complaint_id: A, response: "improved" };
    expect(submitFeedbackSchema.safeParse({ feedback: null, followups: [f, { ...f, complaint_id: B }] }).success).toBe(true);
    expect(submitFeedbackSchema.safeParse({ feedback: null, followups: [f, f] }).success).toBe(false);
    expect(submitFeedbackSchema.safeParse({ feedback: null, followups: [{ ...f, response: "maybe" }] }).success).toBe(false);
  });

  it("refuses an empty submission", () => {
    expect(submitFeedbackSchema.safeParse({ feedback: null }).success).toBe(false);
  });
});

describe("updateComplaintSchema", () => {
  it("reads the staff form", () => {
    const r = updateComplaintSchema.parse({
      complaintId: A,
      status: "in_progress",
      assignedTo: "",
      internalNotes: " Called the customer ",
      resolutionDetails: "",
    });
    expect(r).toEqual({ complaintId: A, status: "in_progress", assignedTo: null, internalNotes: "Called the customer", resolutionDetails: undefined });
  });

  it("rejects unknown statuses", () => {
    expect(updateComplaintSchema.safeParse({ complaintId: A, status: "done" }).success).toBe(false);
  });
});
