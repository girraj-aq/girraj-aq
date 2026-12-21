import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { ComplaintStatusBadge, FollowupBadge } from "@/components/admin/complaint-badges";
import { ComplaintUpdateForm } from "@/components/admin/complaint-update-form";
import { requirePermission } from "@/lib/auth/session";
import { COMPLAINT_CATEGORIES, COMPLAINT_STATUSES, labelFor, type ComplaintStatus, type FollowupResponse } from "@/lib/feedback";
import { formatDateTime } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Complaint" };

type Complaint = {
  id: string;
  complaint_ref: number;
  category: string;
  description: string;
  status: ComplaintStatus;
  assigned_to: string | null;
  internal_notes: string | null;
  resolution_details: string | null;
  created_at: string;
  resolved_at: string | null;
  closed_at: string | null;
  visit: { visit_ref: number; visit_at: string; customer: { full_name: string; mobile: string } | null } | null;
  resolver: { full_name: string } | null;
  closer: { full_name: string } | null;
  followups: {
    id: string;
    response: FollowupResponse;
    comment: string | null;
    created_at: string;
    visit: { visit_ref: number } | null;
  }[];
};

type AuditRow = {
  id: string;
  occurred_at: string;
  actor_type: "admin" | "customer" | "system";
  actor_id: string | null;
  action: string;
  changed_fields: string[] | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  metadata: { reason?: string } | null;
};

const FIELD_LABELS: Record<string, string> = {
  status: "status",
  assigned_to: "assignee",
  internal_notes: "internal notes",
  resolution_details: "resolution",
};

export default async function ComplaintPage({ params }: PageProps<"/admin/complaints/[id]">) {
  const admin = await requirePermission("complaints.view");
  const canManage = hasPermission(admin.role, "complaints.manage");
  const canSeeHistory = hasPermission(admin.role, "audit.view");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const supabase = await createSupabaseServerClient();
  const [{ data }, { data: staffData }, history] = await Promise.all([
    supabase
      .from("complaints")
      .select(
        `id, complaint_ref, category, description, status, assigned_to, internal_notes, resolution_details,
         created_at, resolved_at, closed_at,
         visit:visits!complaints_visit_fk(visit_ref, visit_at, customer:customers(full_name, mobile)),
         resolver:admin_users!complaints_resolved_by_fkey(full_name),
         closer:admin_users!complaints_closed_by_fkey(full_name),
         followups:complaint_followups!complaint_followups_complaint_fk(id, response, comment, created_at,
           visit:visits!complaint_followups_visit_fk(visit_ref))`,
      )
      .eq("id", id)
      .maybeSingle(),
    supabase.from("admin_users").select("id, full_name, is_active").order("full_name"),
    canSeeHistory
      ? supabase
          .from("audit_logs")
          .select("id, occurred_at, actor_type, actor_id, action, changed_fields, old_data, new_data, metadata")
          .eq("table_name", "complaints")
          .eq("record_id", id)
          .order("occurred_at")
      : Promise.resolve({ data: null }),
  ]);
  if (!data) notFound();
  const c = data as unknown as Complaint;
  const staff = (staffData ?? []) as { id: string; full_name: string; is_active: boolean }[];
  const names = new Map(staff.map((s) => [s.id, s.full_name]));
  const followups = [...c.followups].sort((a, b) => a.created_at.localeCompare(b.created_at));

  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/admin/complaints" className="text-sm text-charcoal-soft hover:underline">
        ← Complaints
      </Link>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs tracking-[0.15em] text-gold uppercase">Complaint {c.complaint_ref}</p>
          <h1 className="font-serif text-3xl text-charcoal">{labelFor(COMPLAINT_CATEGORIES, c.category)}</h1>
          <p className="mt-1 text-sm text-charcoal-soft">
            {c.visit?.customer?.full_name} · {c.visit?.customer?.mobile} · Visit {c.visit?.visit_ref} ·{" "}
            {formatDateTime(c.created_at)}
          </p>
        </div>
        <ComplaintStatusBadge status={c.status} />
      </header>

      <section className="rounded-lg border border-beige bg-white p-4">
        <h2 className="text-sm font-medium text-charcoal-soft">What the customer said</h2>
        <p className="mt-1 whitespace-pre-line text-charcoal" data-testid="complaint-description">
          {c.description}
        </p>
        {(c.resolved_at || c.closed_at) && (
          <p className="mt-3 text-sm text-charcoal-soft">
            {c.resolved_at && (
              <>
                Resolved {formatDateTime(c.resolved_at)}
                {c.resolver && <> by {c.resolver.full_name}</>}.{" "}
              </>
            )}
            {c.closed_at && (
              <>
                Closed {formatDateTime(c.closed_at)}
                {c.closer && <> by {c.closer.full_name}</>}.
              </>
            )}
          </p>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-xl text-charcoal">Improvement history</h2>
        {followups.length === 0 ? (
          <p className="text-sm text-charcoal-soft">The customer has not been asked about this yet (they will be on their next visit).</p>
        ) : (
          <ol className="space-y-2" data-testid="followups">
            {followups.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-2 rounded-md border border-beige bg-white p-3 text-sm">
                <FollowupBadge response={f.response} />
                <span className="text-charcoal-soft">
                  Visit {f.visit?.visit_ref} · {formatDateTime(f.created_at)}
                </span>
                {f.comment && <span className="w-full text-charcoal">“{f.comment}”</span>}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-3 rounded-lg border border-beige bg-white p-4">
        <h2 className="font-serif text-xl text-charcoal">Manage</h2>
        {canManage ? (
          <ComplaintUpdateForm
            complaintId={c.id}
            status={c.status}
            assignedTo={c.assigned_to}
            internalNotes={c.internal_notes}
            resolutionDetails={c.resolution_details}
            staff={staff.filter((s) => s.is_active || s.id === c.assigned_to)}
          />
        ) : (
          <dl className="space-y-1 text-sm">
            <dt className="text-charcoal-soft">Internal notes</dt>
            <dd>{c.internal_notes ?? "—"}</dd>
            <dt className="text-charcoal-soft">Resolution</dt>
            <dd>{c.resolution_details ?? "—"}</dd>
          </dl>
        )}
      </section>

      {canSeeHistory && (
        <section className="space-y-3">
          <h2 className="font-serif text-xl text-charcoal">Change history</h2>
          <ol className="space-y-2 text-sm" data-testid="complaint-history">
            {((history.data ?? []) as AuditRow[]).map((h) => {
              const who =
                h.actor_type === "customer"
                  ? "Customer"
                  : h.actor_type === "system"
                    ? "System"
                    : (h.actor_id && names.get(h.actor_id)) || "Staff";
              const status = h.new_data?.status as string | undefined;
              const changes =
                h.action === "insert"
                  ? "reported the complaint"
                  : (h.changed_fields ?? [])
                      .filter((f) => f in FIELD_LABELS || f === "status")
                      .map((f) =>
                        f === "status"
                          ? `status → ${labelFor(COMPLAINT_STATUSES, status)}`
                          : f === "assigned_to"
                            ? `assigned to ${names.get(String(h.new_data?.assigned_to)) ?? "nobody"}`
                            : `updated ${FIELD_LABELS[f]}`,
                      )
                      .join(", ") || "updated";
              return (
                <li key={h.id} className="rounded-md border border-beige bg-white p-3">
                  <span className="text-charcoal-soft">{formatDateTime(h.occurred_at)} · </span>
                  <span className="font-medium text-charcoal">{who}</span> <span className="text-charcoal">{changes}</span>
                  {h.metadata?.reason && <span className="text-charcoal-soft"> ({h.metadata.reason})</span>}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}
