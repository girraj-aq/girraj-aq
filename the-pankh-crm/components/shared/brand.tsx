type BrandProps = { size?: "sm" | "lg" };

/** Text wordmark. Replace with the official logo (public/logo.png) when supplied. */
export function Brand({ size = "lg" }: BrandProps) {
  const large = size === "lg";
  return (
    <div className="text-center">
      <p className={`font-serif tracking-[0.2em] text-charcoal ${large ? "text-3xl" : "text-xl"}`}>THE PANKH</p>
      <p className={`mt-1 tracking-[0.3em] text-gold uppercase ${large ? "text-xs" : "text-[10px]"}`}>
        Restaurant &amp; Café
      </p>
    </div>
  );
}
