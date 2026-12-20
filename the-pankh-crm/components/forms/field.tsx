import { useId } from "react";

const inputClass =
  "w-full rounded-md border bg-white px-3 py-2.5 text-base text-charcoal placeholder:text-charcoal-soft/60 focus:border-olive focus:outline-none aria-[invalid=true]:border-danger";

type FieldProps = React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  name: string;
  hint?: string;
  error?: string;
};

export function Field({ label, name, hint, error, ...input }: FieldProps) {
  const id = useId();
  return (
    <label className="block" htmlFor={id}>
      <span className="mb-1.5 block text-sm font-medium text-charcoal">{label}</span>
      <input
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${id}-msg` : undefined}
        className={`${inputClass} border-beige-dark`}
        {...input}
      />
      <FieldMessage id={`${id}-msg`} hint={hint} error={error} />
    </label>
  );
}

type SelectFieldProps = React.SelectHTMLAttributes<HTMLSelectElement> & {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  placeholder?: string;
  error?: string;
};

export function SelectField({ label, name, options, placeholder = "Select…", error, ...select }: SelectFieldProps) {
  const id = useId();
  return (
    <label className="block" htmlFor={id}>
      <span className="mb-1.5 block text-sm font-medium text-charcoal">{label}</span>
      <select
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        className={`${inputClass} border-beige-dark`}
        {...select}
      >
        <option value="">{placeholder}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <FieldMessage id={`${id}-msg`} error={error} />
    </label>
  );
}

function FieldMessage({ id, hint, error }: { id: string; hint?: string; error?: string }) {
  if (error) {
    return (
      <span id={id} className="mt-1 block text-sm text-danger">
        {error}
      </span>
    );
  }
  if (hint) {
    return (
      <span id={id} className="mt-1 block text-xs text-charcoal-soft">
        {hint}
      </span>
    );
  }
  return null;
}

export function FormMessage({ error, success }: { error?: string; success?: string }) {
  if (error) {
    return (
      <p role="alert" className="rounded-md bg-danger/10 px-3 py-2 text-sm text-danger">
        {error}
      </p>
    );
  }
  if (success) {
    return (
      <p role="status" className="rounded-md bg-olive/10 px-3 py-2 text-sm text-olive-dark">
        {success}
      </p>
    );
  }
  return null;
}
