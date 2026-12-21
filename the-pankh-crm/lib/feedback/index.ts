/** Feedback and complaint vocabulary shared by the customer portal and the admin panel. */

/** The rating questions on the feedback form (plan §7), in order. */
export const RATING_ASPECTS = [
  { key: "food_quality_rating", label: "Food quality" },
  { key: "food_taste_rating", label: "Food taste" },
  { key: "ambience_rating", label: "Restaurant ambience" },
  { key: "interior_rating", label: "Interior and decoration" },
  { key: "staff_behaviour_rating", label: "Staff behaviour" },
  { key: "service_speed_rating", label: "Service speed" },
  { key: "cleanliness_rating", label: "Cleanliness" },
  { key: "seating_rating", label: "Seating arrangement" },
  { key: "garden_outdoor_rating", label: "Garden and outdoor area" },
] as const;
export type RatingKey = (typeof RATING_ASPECTS)[number]["key"];

/** "Which areas could we improve?" — must match portal_submit_feedback's list. */
export const IMPROVEMENT_AREAS = [
  { value: "food_quality", label: "Food quality" },
  { value: "food_taste", label: "Food taste" },
  { value: "ambience", label: "Ambience" },
  { value: "interior", label: "Interior" },
  { value: "staff_behaviour", label: "Staff behaviour" },
  { value: "service_speed", label: "Service speed" },
  { value: "cleanliness", label: "Cleanliness" },
  { value: "seating", label: "Seating" },
  { value: "garden_outdoor", label: "Garden / outdoor" },
  { value: "billing", label: "Billing" },
  { value: "other", label: "Something else" },
] as const;

/** Must match the database enum public.complaint_category. */
export const COMPLAINT_CATEGORIES = [
  { value: "food_quality", label: "Food quality" },
  { value: "food_taste", label: "Food taste" },
  { value: "service_speed", label: "Service speed" },
  { value: "staff_behaviour", label: "Staff behaviour" },
  { value: "cleanliness", label: "Cleanliness" },
  { value: "ambience", label: "Ambience" },
  { value: "seating", label: "Seating" },
  { value: "garden_outdoor", label: "Garden / outdoor area" },
  { value: "billing", label: "Billing" },
  { value: "other", label: "Something else" },
] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number]["value"];

export const FOLLOWUP_RESPONSES = [
  { value: "improved", label: "Yes, it has improved" },
  { value: "partially_improved", label: "Improved partially" },
  { value: "not_improved", label: "No improvement" },
] as const;
export type FollowupResponse = (typeof FOLLOWUP_RESPONSES)[number]["value"];

export const COMPLAINT_STATUSES = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "resolved", label: "Resolved" },
  { value: "closed", label: "Closed" },
] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number]["value"];

export function labelFor<T extends { value: string; label: string }>(list: readonly T[], value: string | null | undefined) {
  return list.find((x) => x.value === value)?.label ?? value ?? "";
}

export const values = <T extends { value: string }>(list: readonly T[]) =>
  list.map((x) => x.value) as [T["value"], ...T["value"][]];
