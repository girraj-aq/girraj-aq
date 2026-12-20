type FieldProps = React.InputHTMLAttributes<HTMLInputElement> & { label: string; name: string };

export function Field({ label, name, ...input }: FieldProps) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-charcoal">{label}</span>
      <input
        name={name}
        className="w-full rounded-md border border-beige-dark bg-white px-3 py-2.5 text-base text-charcoal placeholder:text-charcoal-soft/60 focus:border-olive focus:outline-none"
        {...input}
      />
    </label>
  );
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
