"use client";

import { useFormStatus } from "react-dom";

type SubmitButtonProps = { children: React.ReactNode; pendingText?: string };

/** Disables itself while the form is submitting, preventing double submits. */
export function SubmitButton({ children, pendingText = "Please wait…" }: SubmitButtonProps) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-disabled={pending}
      className="w-full rounded-md bg-olive px-4 py-3 text-sm font-medium tracking-wide text-ivory transition-colors hover:bg-olive-dark disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? pendingText : children}
    </button>
  );
}
