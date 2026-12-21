import Link from "next/link";
import { ComplaintStatusBadge, FollowupBadge } from "@/components/admin/complaint-badges";
import { FormMessage } from "@/components/forms/field";
import { requirePermission } from "@/lib/auth/session";
import { COMPLAINT_CATEGORIES, labelFor, type ComplaintStatus, type FollowupResponse } from "@/lib/feedback";
import { formatDateTime } from "@/lib/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Complaints" };

const FILTERS = [
  { key: "active", label: "Open & in progress", statuses: ["open", "in_progress"] },
  { key: "resolved", label: "Resolved", statuses: ["resolved"] },
  { key: "closed", label: "Closed", statuses: ["closed"] },
  { key: "all", label: "All", statuses: ["open", "in_progress", "resolved", "closed"] },
] as const;

type Row = {
  id: string;
  complaint_ref: number;
  category: string;
  description: string;
  status: ComplaintStatus;
  created_at: string;
  visit: { visit_ref: number; customer: { full_name: string; mobile: string } | null } | null;
  assignee: { full_name: string } | null;
  followups: { response: FollowupResponse; created_at: string }[];
};

export default async function ComplaintsPage({ searchParams }: PageProps<"/admin/complaints">) {
  await requirePermission("complaints.view");
  const sp = await searchParams;
  const filter = FILTERS.find((f) => f.key === sp.status) ?? FILTERS[0];
  const category = COMPLAINT_CATEGORIES.find((c) => c.value === sp.category)?.value;

  const supabase = await createSupabaseServerClient();
  let query = supabase
    .from("complaints")
    .select(
      `id, complaint_ref, category, description, status, created_at,
       visit:visits!complaints_visit_fk(visit_ref, customer:customers(full_name, mobile)),
       assignee:admin_users!complaints_assigned_to_fkey(full_name),
       followups:complaint_followups!complaint_followups_complaint_fk(response, created_at)`,
    )
    .in("status", [...filter.statuses])
    .order("created_at", { ascending: false })
    .limit(200);
  if (category) query = query.eq("category", category);
  const { data, error } = await query;
  const rows = (data ?? []) as unknown as Row[];

  const href = (status: string, cat?: string) => {
    const p = new URLSearchParams({ status });
    if (cat) p.set("category", cat);
    return `/admin/complaints?${p}`;
  };

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-serif text-3xl text-charcoal">Complaints</h1>
        <p className="mt-1 text-sm text-charcoal-soft">
          Customers report problems in their feedback. On their next visit they are asked whether it has improved.
        </p>
      </header>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2 text-sm">
        {FILTERS.map((f) => (
          <Link
            key={f.key}
            href={href(f.key, category)}
            aria-current={f.key === filter.key ? "page" : undefined}
            className={`rounded-full border px-3 py-1.5 ${
              f.key === filter.key ? "border-olive bg-olive text-ivory" : "border-beige-dark bg-white text-charcoal hover:bg-beige/50"
            }`}
          >
            {f.label}
          </Link>
        ))}
        <form className="ml-auto flex items-center gap-2">
          <input type="hidden" name="status" value={filter.key} />
          <label className="sr-only" htmlFor="category">
            Category
          </label>
          <select
            id="category"
            name="category"
            defaultValue={category ?? ""}
            className="rounded-md border border-beige-dark bg-white px-3 py-1.5 text-sm text-charcoal"
          >
            <option value="">All categories</option>
            {COMPLAINT_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
          <button className="rounded-md border border-beige-dark bg-white px-3 py-1.5 text-charcoal hover:bg-beige/50">Filter</button>
        </form>
      </nav>

      {error && <FormMessage error="Could not load complaints. Please refresh the page." />}

      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-beige-dark p-6 text-center text-sm text-charcoal-soft">
          No complaints here.
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((c) => {
            const latest = [...c.followups].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
            return (
              <li key={c.id}>
                <Link
                  href={`/admin/complaints/${c.id}`}
                  className="block rounded-lg border border-beige bg-white p-4 hover:border-olive/60"
                  data-testid={`complaint-${c.complaint_ref}`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs tracking-[0.15em] text-gold uppercase">
                        Complaint {c.complaint_ref} · {labelFor(COMPLAINT_CATEGORIES, c.category)}
                      </p>
                      <p className="mt-0.5 font-medium text-charcoal">
                        {c.visit?.customer?.full_name} <span className="font-normal text-charcoal-soft">· {c.visit?.customer?.mobile}</span>
                      </p>
                      <p className="mt-1 line-clamp-2 text-sm text-charcoal-soft">{c.description}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {latest && <FollowupBadge response={latest.response} />}
                      <ComplaintStatusBadge status={c.status} />
                    </div>
                  </div>
                  <p className="mt-2 text-xs text-charcoal-soft">
                    {formatDateTime(c.created_at)} · Visit {c.visit?.visit_ref}
                    {c.assignee && <> · Assigned to {c.assignee.full_name}</>}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
