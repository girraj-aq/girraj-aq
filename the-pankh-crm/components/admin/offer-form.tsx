"use client";

import { useActionState, useState } from "react";
import { saveOffer, type OfferFormState } from "@/app/admin/(protected)/offers/actions";
import { Field, FormMessage } from "@/components/forms/field";
import { SubmitButton } from "@/components/forms/submit-button";

export type OfferFormValues = {
  id?: string;
  code: string;
  title: string;
  description: string;
  termsAndConditions: string;
  minBillAmount: string;
  validFrom: string;
  validUntil: string;
  redeemWithinDays: string;
  requiresOccasion: boolean;
  occasionWindowDays: string;
  isActive: boolean;
  displayOrder: string;
};

export const EMPTY_OFFER: OfferFormValues = {
  code: "",
  title: "",
  description: "",
  termsAndConditions: "",
  minBillAmount: "0",
  validFrom: "",
  validUntil: "",
  redeemWithinDays: "1",
  requiresOccasion: false,
  occasionWindowDays: "3",
  isActive: true,
  displayOrder: "10",
};

const textareaClass =
  "w-full rounded-md border border-beige-dark bg-white px-3 py-2.5 text-base text-charcoal focus:border-olive focus:outline-none aria-[invalid=true]:border-danger";

/** The values to show: what was last submitted (after an error) or the saved offer. */
function currentValues(initial: OfferFormValues, submitted?: Record<string, string>): OfferFormValues {
  if (!submitted) return initial;
  const text = (k: keyof OfferFormValues) => submitted[k] ?? String(initial[k] ?? "");
  return {
    id: initial.id,
    code: text("code"),
    title: text("title"),
    description: text("description"),
    termsAndConditions: text("termsAndConditions"),
    minBillAmount: text("minBillAmount"),
    validFrom: text("validFrom"),
    validUntil: text("validUntil"),
    redeemWithinDays: text("redeemWithinDays"),
    requiresOccasion: submitted.requiresOccasion === "on",
    occasionWindowDays: text("occasionWindowDays"),
    isActive: submitted.isActive === "on",
    displayOrder: text("displayOrder"),
  };
}

export function OfferForm({ initial: saved }: { initial: OfferFormValues }) {
  const [state, action] = useActionState<OfferFormState, FormData>(saveOffer, undefined);
  // React resets the form after each submit; defaults follow the last submission.
  const initial = currentValues(saved, state?.values);
  const [requiresOccasion, setRequiresOccasion] = useState(saved.requiresOccasion);
  const e = state?.fieldErrors ?? {};

  return (
    <form action={action} className="space-y-5" noValidate>
      {initial.id && <input type="hidden" name="id" value={initial.id} />}
      <FormMessage error={state?.error} />

      <div className="grid gap-4 sm:grid-cols-[1fr_2fr]">
        <Field label="Code" name="code" defaultValue={initial.code} error={e.code} hint="e.g. FREE_DESSERT" required maxLength={40} />
        <Field label="Title (shown to customers)" name="title" defaultValue={initial.title} error={e.title} required maxLength={120} />
      </div>

      <TextArea label="Description (optional)" name="description" defaultValue={initial.description} error={e.description} rows={2} maxLength={1000} />
      <TextArea
        label="Terms and conditions (shown to customers)"
        name="termsAndConditions"
        defaultValue={initial.termsAndConditions}
        error={e.termsAndConditions}
        rows={4}
        maxLength={4000}
        required
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label="Minimum bill (₹)"
          name="minBillAmount"
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          defaultValue={initial.minBillAmount}
          error={e.minBillAmount}
          hint="0 = no minimum"
        />
        <Field
          label="Redeem within (days)"
          name="redeemWithinDays"
          type="number"
          min={1}
          max={365}
          defaultValue={initial.redeemWithinDays}
          error={e.redeemWithinDays}
          hint="1 = same day as the visit"
        />
        <Field
          label="Display order"
          name="displayOrder"
          type="number"
          min={0}
          max={999}
          defaultValue={initial.displayOrder}
          error={e.displayOrder}
          hint="Lower numbers show first"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Valid from (optional)" name="validFrom" type="date" defaultValue={initial.validFrom} error={e.validFrom} />
        <Field label="Valid until (optional)" name="validUntil" type="date" defaultValue={initial.validUntil} error={e.validUntil} />
      </div>

      <fieldset className="space-y-3 rounded-md border border-beige p-4">
        <legend className="px-1 text-sm font-medium text-charcoal">Conditions</legend>
        <Checkbox
          name="requiresOccasion"
          defaultChecked={initial.requiresOccasion}
          onChange={setRequiresOccasion}
          label="Only for a birthday or anniversary"
          hint="The customer needs a registered birthday or anniversary close to the visit date."
        />
        {requiresOccasion && (
          <div className="max-w-56">
            <Field
              label="Days before / after the occasion"
              name="occasionWindowDays"
              type="number"
              min={0}
              max={30}
              defaultValue={initial.occasionWindowDays}
              error={e.occasionWindowDays}
              hint="0 = on the day only"
            />
          </div>
        )}
        {!requiresOccasion && <input type="hidden" name="occasionWindowDays" value={initial.occasionWindowDays} />}
        <Checkbox
          name="isActive"
          defaultChecked={initial.isActive}
          label="Active (customers can choose it)"
        />
      </fieldset>

      <div className="max-w-xs">
        <SubmitButton pendingText="Saving…">{initial.id ? "Save changes" : "Create offer"}</SubmitButton>
      </div>
    </form>
  );
}

function TextArea({
  label,
  name,
  error,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; name: string; error?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-charcoal">{label}</span>
      <textarea name={name} aria-invalid={error ? true : undefined} className={textareaClass} {...props} />
      {error && <span className="mt-1 block text-sm text-danger">{error}</span>}
    </label>
  );
}

function Checkbox({
  name,
  label,
  hint,
  defaultChecked,
  onChange,
}: {
  name: string;
  label: string;
  hint?: string;
  defaultChecked: boolean;
  onChange?: (checked: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-3 text-sm text-charcoal">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        onChange={(ev) => onChange?.(ev.target.checked)}
        className="mt-0.5 h-5 w-5 shrink-0 accent-olive"
      />
      <span>
        {label}
        {hint && <span className="block text-xs text-charcoal-soft">{hint}</span>}
      </span>
    </label>
  );
}
