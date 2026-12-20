/**
 * Choices shown on the customer forms. The Owner can ask for these lists to be
 * changed; values are stored as the `value` strings.
 */
export type Option = { value: string; label: string };

export const RELATIONS: Option[] = [
  { value: "spouse", label: "Spouse" },
  { value: "child", label: "Child" },
  { value: "parent", label: "Parent" },
  { value: "sibling", label: "Brother / Sister" },
  { value: "grandparent", label: "Grandparent" },
  { value: "other", label: "Other" },
];

export const DINING_PREFERENCES: Option[] = [
  { value: "vegetarian", label: "Vegetarian" },
  { value: "jain", label: "Jain" },
  { value: "vegan", label: "Vegan" },
  { value: "eggetarian", label: "Eggetarian" },
  { value: "non_vegetarian", label: "Non-vegetarian" },
  { value: "no_preference", label: "No preference" },
];

export const FOOD_CATEGORIES: Option[] = [
  { value: "north_indian", label: "North Indian" },
  { value: "rajasthani", label: "Rajasthani" },
  { value: "south_indian", label: "South Indian" },
  { value: "chinese", label: "Chinese" },
  { value: "italian", label: "Italian" },
  { value: "continental", label: "Continental" },
  { value: "snacks", label: "Snacks & Starters" },
  { value: "desserts", label: "Desserts" },
  { value: "beverages", label: "Beverages & Coffee" },
];

export const SEATING_PREFERENCES: Option[] = [
  { value: "indoor", label: "Indoor" },
  { value: "garden", label: "Garden / Outdoor" },
  { value: "window", label: "Window side" },
  { value: "family_area", label: "Family area" },
  { value: "no_preference", label: "No preference" },
];

export const MAX_FAMILY_MEMBERS = 20;
export const MAX_PARTY_SIZE = 50;

export function optionValues(options: Option[]): [string, ...string[]] {
  return options.map((o) => o.value) as [string, ...string[]];
}
