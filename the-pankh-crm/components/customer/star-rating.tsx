"use client";

import { useId } from "react";

type Props = {
  label: string;
  value: number;
  onChange: (value: number) => void;
  required?: boolean;
  error?: string;
  /** Show a "clear" link for optional questions. */
  clearable?: boolean;
};

const WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];

/** 1–5 stars as a real radio group: works with a keyboard and screen readers. */
export function StarRating({ label, value, onChange, required, error, clearable }: Props) {
  const name = useId();
  return (
    <fieldset aria-invalid={error ? true : undefined}>
      <legend className="mb-1.5 text-sm font-medium text-charcoal">
        {label}
        {required && <span className="text-danger"> *</span>}
      </legend>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className="cursor-pointer p-1" title={WORDS[n]}>
            <input
              type="radio"
              name={name}
              value={n}
              checked={value === n}
              onChange={() => onChange(n)}
              aria-label={`${n} star${n === 1 ? "" : "s"} – ${WORDS[n]}`}
              className="peer sr-only"
            />
            <span
              aria-hidden="true"
              className={`block text-3xl leading-none transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-olive ${
                n <= value ? "text-gold" : "text-beige-dark"
              }`}
            >
              ★
            </span>
          </label>
        ))}
        <span className="ml-2 text-sm text-charcoal-soft">{WORDS[value] ?? ""}</span>
        {clearable && value > 0 && (
          <button
            type="button"
            onClick={() => onChange(0)}
            className="ml-auto text-xs text-charcoal-soft underline-offset-4 hover:underline"
          >
            Clear
          </button>
        )}
      </div>
      {error && <p className="mt-1 text-sm text-danger">{error}</p>}
    </fieldset>
  );
}
