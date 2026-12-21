import { FormMessage } from "@/components/forms/field";
import { requirePermission } from "@/lib/auth/session";
import { IMPROVEMENT_AREAS, labelFor, RATING_ASPECTS, type RatingKey } from "@/lib/feedback";
import { daysAgo, formatDateTime } from "@/lib/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Feedback" };

type FeedbackRow = Record<RatingKey, number | null> & {
  id: string;
  overall_rating: number;
  liked_most: string | null;
  suggestions: string | null;
  improvement_areas: string[];
  created_at: string;
  visit: { visit_ref: number; is_first_visit: boolean; customer: { full_name: string } | null } | null;
};

const DAYS = 30;

function average(values: (number | null)[]) {
  const v = values.filter((x): x is number => typeof x === "number");
  return v.length ? { value: v.reduce((a, b) => a + b, 0) / v.length, count: v.length } : null;
}

function Stars({ value }: { value: number }) {
  return (
    <span className="text-gold" aria-label={`${value} out of 5`}>
      {"★".repeat(value)}
      <span className="text-beige-dark">{"★".repeat(5 - value)}</span>
    </span>
  );
}

export default async function FeedbackPage() {
  await requirePermission("feedback.view");
  const supabase = await createSupabaseServerClient();
  const since = daysAgo(DAYS);

  const { data, error } = await supabase
    .from("feedback")
    .select(
      `id, overall_rating, liked_most, suggestions, improvement_areas, created_at,
       ${RATING_ASPECTS.map((a) => a.key).join(", ")},
       visit:visits!feedback_visit_fk(visit_ref, is_first_visit, customer:customers(full_name))`,
    )
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(1000);
  const rows = (data ?? []) as unknown as FeedbackRow[];

  const overall = average(rows.map((r) => r.overall_rating));
  const aspects = RATING_ASPECTS.map((a) => ({ ...a, avg: average(rows.map((r) => r[a.key])) }));
  const areaCounts = IMPROVEMENT_AREAS.map((a) => ({
    ...a,
    count: rows.filter((r) => r.improvement_areas.includes(a.value)).length,
  }))
    .filter((a) => a.count > 0)
    .sort((a, b) => b.count - a.count);

  return (
    <div className="space-y-8">
      <header>
        <h1 className="font-serif text-3xl text-charcoal">Feedback</h1>
        <p className="mt-1 text-sm text-charcoal-soft">The last {DAYS} days. Detailed reports and exports arrive in Phase 5.</p>
      </header>

      {error && <FormMessage error="Could not load feedback. Please refresh the page." />}

      <section className="grid gap-4 sm:grid-cols-[14rem_1fr]">
        <div className="rounded-lg border border-beige bg-white p-5 text-center">
          <p className="text-xs tracking-[0.15em] text-gold uppercase">Overall</p>
          <p className="mt-1 font-serif text-5xl text-charcoal" data-testid="overall-average">
            {overall ? overall.value.toFixed(1) : "—"}
          </p>
          <p className="text-sm text-charcoal-soft">
            {rows.length} {rows.length === 1 ? "response" : "responses"}
          </p>
        </div>
        <div className="rounded-lg border border-beige bg-white p-5">
          <ul className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            {aspects.map((a) => (
              <li key={a.key} className="flex items-baseline justify-between gap-3">
                <span className="text-charcoal-soft">{a.label}</span>
                <span className={`font-medium ${a.avg && a.avg.value < 3 ? "text-danger" : "text-charcoal"}`}>
                  {a.avg ? `${a.avg.value.toFixed(1)} (${a.avg.count})` : "—"}
                </span>
              </li>
            ))}
          </ul>
          {areaCounts.length > 0 && (
            <p className="mt-4 text-sm text-charcoal-soft">
              Most requested improvements:{" "}
              {areaCounts
                .slice(0, 4)
                .map((a) => `${a.label} (${a.count})`)
                .join(", ")}
            </p>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-xl text-charcoal">Latest</h2>
        {rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-beige-dark p-6 text-center text-sm text-charcoal-soft">
            No feedback in the last {DAYS} days.
          </p>
        ) : (
          rows.slice(0, 100).map((r) => {
            const low = RATING_ASPECTS.filter((a) => (r[a.key] ?? 5) <= 2);
            return (
              <article key={r.id} className="rounded-lg border border-beige bg-white p-4" data-testid={`feedback-${r.visit?.visit_ref}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-medium text-charcoal">{r.visit?.customer?.full_name}</p>
                    <p className="text-xs text-charcoal-soft">
                      Visit {r.visit?.visit_ref} · {r.visit?.is_first_visit ? "First visit" : "Returning"} ·{" "}
                      {formatDateTime(r.created_at)}
                    </p>
                  </div>
                  <Stars value={r.overall_rating} />
                </div>
                <dl className="mt-2 space-y-1 text-sm">
                  {r.liked_most && (
                    <div>
                      <dt className="inline text-charcoal-soft">Liked most: </dt>
                      <dd className="inline text-charcoal">{r.liked_most}</dd>
                    </div>
                  )}
                  {r.suggestions && (
                    <div>
                      <dt className="inline text-charcoal-soft">Suggestions: </dt>
                      <dd className="inline text-charcoal">{r.suggestions}</dd>
                    </div>
                  )}
                  {low.length > 0 && (
                    <div>
                      <dt className="inline text-charcoal-soft">Low ratings: </dt>
                      <dd className="inline text-danger">{low.map((a) => `${a.label} (${r[a.key]})`).join(", ")}</dd>
                    </div>
                  )}
                  {r.improvement_areas.length > 0 && (
                    <div>
                      <dt className="inline text-charcoal-soft">Could improve: </dt>
                      <dd className="inline text-charcoal">
                        {r.improvement_areas.map((a) => labelFor(IMPROVEMENT_AREAS, a)).join(", ")}
                      </dd>
                    </div>
                  )}
                </dl>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
