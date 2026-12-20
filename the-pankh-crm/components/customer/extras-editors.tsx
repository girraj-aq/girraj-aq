"use client";

import { Field, SelectField } from "@/components/forms/field";
import {
  DINING_PREFERENCES,
  FOOD_CATEGORIES,
  MAX_FAMILY_MEMBERS,
  RELATIONS,
  SEATING_PREFERENCES,
} from "@/lib/constants/customer";

export type FamilyMemberDraft = { name: string; relation: string; birthday: string };
export type PreferencesDraft = {
  dining_preference: string;
  favourite_food_categories: string[];
  seating_preference: string;
};

export const EMPTY_PREFERENCES: PreferencesDraft = {
  dining_preference: "",
  favourite_food_categories: [],
  seating_preference: "",
};

type FamilyEditorProps = {
  members: FamilyMemberDraft[];
  onChange: (members: FamilyMemberDraft[]) => void;
  errors: Record<string, string>;
  maxDate: string;
};

export function FamilyEditor({ members, onChange, errors, maxDate }: FamilyEditorProps) {
  const update = (index: number, patch: Partial<FamilyMemberDraft>) =>
    onChange(members.map((m, i) => (i === index ? { ...m, ...patch } : m)));

  return (
    <fieldset className="space-y-4">
      <legend className="font-serif text-lg text-charcoal">Family members</legend>
      <p className="-mt-2 text-sm text-charcoal-soft">Optional. Add family members so we can celebrate their birthdays too.</p>

      {members.map((member, i) => (
        <div key={i} className="space-y-3 rounded-md border border-beige p-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-charcoal">Member {i + 1}</span>
            <button
              type="button"
              onClick={() => onChange(members.filter((_, j) => j !== i))}
              className="text-sm text-charcoal-soft underline-offset-4 hover:underline"
            >
              Remove
            </button>
          </div>
          <Field
            label="Name"
            name={`family-${i}-name`}
            value={member.name}
            onChange={(e) => update(i, { name: e.target.value })}
            error={errors[`familyMembers.${i}.name`]}
            autoComplete="off"
          />
          <div className="grid grid-cols-2 gap-3">
            <SelectField
              label="Relation"
              name={`family-${i}-relation`}
              options={RELATIONS}
              value={member.relation}
              onChange={(e) => update(i, { relation: e.target.value })}
              error={errors[`familyMembers.${i}.relation`]}
            />
            <Field
              label="Birthday"
              name={`family-${i}-birthday`}
              type="date"
              max={maxDate}
              value={member.birthday}
              onChange={(e) => update(i, { birthday: e.target.value })}
              error={errors[`familyMembers.${i}.birthday`]}
            />
          </div>
        </div>
      ))}

      {members.length < MAX_FAMILY_MEMBERS && (
        <button
          type="button"
          onClick={() => onChange([...members, { name: "", relation: "", birthday: "" }])}
          className="w-full rounded-md border border-dashed border-beige-dark py-2.5 text-sm text-olive-dark hover:bg-beige/40"
        >
          + Add family member
        </button>
      )}
    </fieldset>
  );
}

type PreferencesEditorProps = {
  value: PreferencesDraft;
  onChange: (value: PreferencesDraft) => void;
};

export function PreferencesEditor({ value, onChange }: PreferencesEditorProps) {
  const toggleFood = (food: string) =>
    onChange({
      ...value,
      favourite_food_categories: value.favourite_food_categories.includes(food)
        ? value.favourite_food_categories.filter((f) => f !== food)
        : [...value.favourite_food_categories, food],
    });

  return (
    <fieldset className="space-y-4">
      <legend className="font-serif text-lg text-charcoal">Your preferences</legend>
      <p className="-mt-2 text-sm text-charcoal-soft">Optional. Helps us serve you better.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Dining preference"
          name="dining_preference"
          options={DINING_PREFERENCES}
          value={value.dining_preference}
          onChange={(e) => onChange({ ...value, dining_preference: e.target.value })}
        />
        <SelectField
          label="Seating preference"
          name="seating_preference"
          options={SEATING_PREFERENCES}
          value={value.seating_preference}
          onChange={(e) => onChange({ ...value, seating_preference: e.target.value })}
        />
      </div>
      <div>
        <span className="mb-2 block text-sm font-medium text-charcoal">Favourite food</span>
        <div className="flex flex-wrap gap-2">
          {FOOD_CATEGORIES.map((food) => {
            const selected = value.favourite_food_categories.includes(food.value);
            return (
              <button
                key={food.value}
                type="button"
                aria-pressed={selected}
                onClick={() => toggleFood(food.value)}
                className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                  selected ? "border-olive bg-olive text-ivory" : "border-beige-dark bg-white text-charcoal hover:bg-beige/50"
                }`}
              >
                {food.label}
              </button>
            );
          })}
        </div>
      </div>
    </fieldset>
  );
}
