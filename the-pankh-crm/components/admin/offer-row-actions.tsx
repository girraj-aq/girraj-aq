"use client";

import { useActionState } from "react";
import { deleteOffer, setOfferActive } from "@/app/admin/(protected)/offers/actions";
import { FormMessage } from "@/components/forms/field";

/** Enable / disable / delete buttons for one offer (Owner only). */
export function OfferRowActions({ id, isActive, title }: { id: string; isActive: boolean; title: string }) {
  const [toggleState, toggle, toggling] = useActionState(setOfferActive, undefined);
  const [deleteState, remove, deleting] = useActionState(deleteOffer, undefined);
  const state = deleteState ?? toggleState;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2 text-sm">
        <form action={toggle}>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="active" value={String(!isActive)} />
          <button
            disabled={toggling}
            className="rounded-md border border-beige-dark px-3 py-1.5 text-charcoal hover:bg-beige disabled:opacity-60"
          >
            {isActive ? "Disable" : "Enable"}
          </button>
        </form>
        <form
          action={remove}
          onSubmit={(e) => {
            if (!window.confirm(`Delete “${title}”? This cannot be undone.`)) e.preventDefault();
          }}
        >
          <input type="hidden" name="id" value={id} />
          <button
            disabled={deleting}
            className="rounded-md border border-danger/40 px-3 py-1.5 text-danger hover:bg-danger/5 disabled:opacity-60"
          >
            Delete
          </button>
        </form>
      </div>
      <FormMessage error={state?.error} success={state?.success} />
    </div>
  );
}
