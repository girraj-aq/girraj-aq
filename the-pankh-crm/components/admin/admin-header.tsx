import Link from "next/link";
import { signOut } from "@/lib/auth/actions";
import { hasPermission, ROLE_LABELS, type Permission } from "@/lib/permissions";
import type { AdminProfile } from "@/lib/auth/session";

type NavItem = { href: string; label: string; permission?: Permission };

// Only pages that exist are listed. Later phases add their pages here.
const NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "Dashboard", permission: "dashboard.view" },
  { href: "/admin/visits", label: "Visits", permission: "visits.view" },
  { href: "/admin/rewards", label: "Rewards", permission: "offers.view" },
  { href: "/admin/offers", label: "Offers", permission: "offers.view" },
  { href: "/admin/feedback", label: "Feedback", permission: "feedback.view" },
  { href: "/admin/complaints", label: "Complaints", permission: "complaints.view" },
  { href: "/admin/security", label: "Account security" },
];

export function AdminHeader({ admin }: { admin: AdminProfile }) {
  const items = NAV_ITEMS.filter((item) => !item.permission || hasPermission(admin.role, item.permission));

  return (
    <header className="border-b border-beige bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/admin" className="font-serif text-xl tracking-[0.15em] text-charcoal">
          THE PANKH <span className="text-xs tracking-[0.2em] text-gold">CRM</span>
        </Link>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden text-charcoal-soft sm:inline">{admin.fullName}</span>
          <span className="rounded-full bg-beige px-2.5 py-0.5 text-xs font-medium text-charcoal">
            {ROLE_LABELS[admin.role]}
          </span>
          <form action={signOut}>
            <button className="text-charcoal-soft underline-offset-4 hover:text-charcoal hover:underline">Sign out</button>
          </form>
        </div>
      </div>
      <nav aria-label="Admin" className="mx-auto max-w-6xl overflow-x-auto px-4">
        <ul className="flex gap-5 text-sm">
          {items.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="inline-block border-b-2 border-transparent py-2.5 whitespace-nowrap text-charcoal-soft hover:border-gold hover:text-charcoal"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
