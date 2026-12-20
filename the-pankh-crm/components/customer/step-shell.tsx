type StepShellProps = {
  step?: { current: number; total: number };
  title: string;
  subtitle?: string;
  children: React.ReactNode;
};

/** Card layout shared by every check-in step. */
export function StepShell({ step, title, subtitle, children }: StepShellProps) {
  return (
    <section className="rounded-lg border border-beige bg-white p-5 shadow-sm sm:p-6">
      {step && (
        <p className="text-xs tracking-[0.2em] text-gold uppercase">
          Step {step.current} of {step.total}
        </p>
      )}
      <h1 className="mt-1 font-serif text-2xl text-charcoal">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-charcoal-soft">{subtitle}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}
