export default function CustomerLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 py-8 sm:py-12">{children}</main>
      <footer className="px-4 pb-6 text-center text-xs text-charcoal-soft">
        The Pankh Restaurant &amp; Café · Jaipur
      </footer>
    </div>
  );
}
