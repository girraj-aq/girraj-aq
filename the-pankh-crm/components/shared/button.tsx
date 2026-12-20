type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  pending?: boolean;
  pendingText?: string;
};

const VARIANTS = {
  primary: "bg-olive text-ivory hover:bg-olive-dark",
  secondary: "border border-beige-dark bg-white text-charcoal hover:bg-beige",
  ghost: "text-charcoal-soft underline-offset-4 hover:text-charcoal hover:underline",
  danger: "bg-danger text-white hover:bg-danger/90",
};

export function Button({
  variant = "primary",
  pending = false,
  pendingText = "Please wait…",
  className = "",
  children,
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      disabled={disabled || pending}
      aria-disabled={disabled || pending}
      className={`rounded-md px-4 py-3 text-sm font-medium tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${VARIANTS[variant]} ${className}`}
      {...props}
    >
      {pending ? pendingText : children}
    </button>
  );
}
