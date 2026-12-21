"use client";

import { useState, useTransition } from "react";
import { submitFeedbackAction } from "@/app/(customer)/feedback/actions";
import { FormMessage, SelectField } from "@/components/forms/field";
import { Button } from "@/components/shared/button";
import {
  COMPLAINT_CATEGORIES,
  FOLLOWUP_RESPONSES,
  IMPROVEMENT_AREAS,
  labelFor,
  RATING_ASPECTS,
  type RatingKey,
} from "@/lib/feedback";
import { fieldErrors } from "@/lib/validation/customer";
import { submitFeedbackSchema } from "@/lib/validation/feedback";
import type { FollowupComplaint } from "@/lib/services/feedback";
import { StarRating } from "./star-rating";

const textareaClass =
  "w-full rounded-md border border-beige-dark bg-white px-3 py-2.5 text-base text-charcoal placeholder:text-charcoal-soft/60 focus:border-olive focus:outline-none aria-[invalid=true]:border-danger";

type Props = { isFirstVisit: boolean; complaints: FollowupComplaint[] };

function dateLabel(iso: string) {
  return new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }).format(
    new Date(iso),
  );
}

export function FeedbackForm({ isFirstVisit, complaints }: Props) {
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);
  const [website, setWebsite] = useState("");

  const [overall, setOverall] = useState(0);
  const [ratings, setRatings] = useState<Partial<Record<RatingKey, number>>>({});
  const [likedMost, setLikedMost] = useState("");
  const [suggestions, setSuggestions] = useState("");
  const [areas, setAreas] = useState<string[]>([]);
  const [reportProblem, setReportProblem] = useState(false);
  const [complaint, setComplaint] = useState({ category: "", description: "" });
  const [answers, setAnswers] = useState<Record<string, { response: string; comment: string }>>({});

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();

  function buildPayload() {
    const anyFeedback = isFirstVisit || overall > 0 || suggestions.trim() !== "";
    return {
      feedback: anyFeedback
        ? {
            overall_rating: overall,
            liked_most: likedMost,
            ...ratings,
            suggestions,
            improvement_areas: areas,
          }
        : null,
      complaints: reportProblem ? [complaint] : [],
      followups: complaints
        .filter((c) => answers[c.id]?.response)
        .map((c) => ({ complaint_id: c.id, response: answers[c.id].response, comment: answers[c.id].comment })),
      website,
    };
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(undefined);
    const payload = buildPayload();
    const parsed = submitFeedbackSchema.safeParse(payload);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      setFormError("Please check the highlighted answers.");
      return;
    }
    setErrors({});
    startTransition(async () => {
      const result = await submitFeedbackAction(payload);
      if (result.ok) {
        setDone(true);
        window.scrollTo({ top: 0 });
        return;
      }
      setErrors(result.fieldErrors ?? {});
      setFormError(result.error);
    });
  }

  if (done) {
    return (
      <section className="rounded-lg border border-beige bg-white p-6 text-center shadow-sm" data-testid="feedback-thanks">
        <h1 className="font-serif text-3xl text-charcoal">Thank you!</h1>
        <p className="mt-3 text-sm text-charcoal-soft">
          {reportProblem
            ? "We are sorry about the problem. Our team will look into it, and we will ask you about it on your next visit."
            : "Your feedback helps us make every visit better."}
        </p>
      </section>
    );
  }

  const toggleArea = (value: string) =>
    setAreas((a) => (a.includes(value) ? a.filter((x) => x !== value) : [...a, value]));

  return (
    <form onSubmit={submit} className="relative space-y-6" noValidate>
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </label>
      </div>

      {complaints.length > 0 && (
        <section className="space-y-4 rounded-lg border border-gold/40 bg-gold/5 p-4" aria-labelledby="followups-title">
          <div>
            <h2 id="followups-title" className="font-serif text-xl text-charcoal">
              Your earlier feedback
            </h2>
            <p className="text-sm text-charcoal-soft">You told us about these problems before. Has it improved?</p>
          </div>
          {complaints.map((c, i) => {
            const answer = answers[c.id] ?? { response: "", comment: "" };
            const set = (patch: Partial<typeof answer>) => setAnswers((a) => ({ ...a, [c.id]: { ...answer, ...patch } }));
            return (
              <fieldset key={c.id} className="space-y-2 rounded-md bg-white p-3" data-testid={`followup-${c.ref}`}>
                <legend className="sr-only">Complaint {c.ref}</legend>
                <p className="text-sm text-charcoal">
                  <span className="font-medium">{labelFor(COMPLAINT_CATEGORIES, c.category)}</span>
                  <span className="text-charcoal-soft"> · reported {dateLabel(c.created_at)}</span>
                </p>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Has the problem improved?">
                  {FOLLOWUP_RESPONSES.map((r) => (
                    <label
                      key={r.value}
                      className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm ${
                        answer.response === r.value
                          ? "border-olive bg-olive text-ivory"
                          : "border-beige-dark bg-white text-charcoal"
                      }`}
                    >
                      <input
                        type="radio"
                        name={`followup-${c.id}`}
                        value={r.value}
                        checked={answer.response === r.value}
                        onChange={() => set({ response: r.value })}
                        className="sr-only"
                      />
                      {r.label}
                    </label>
                  ))}
                </div>
                {answer.response && (
                  <textarea
                    aria-label="Anything to add? (optional)"
                    placeholder="Anything to add? (optional)"
                    rows={2}
                    maxLength={1000}
                    value={answer.comment}
                    onChange={(e) => set({ comment: e.target.value })}
                    className={textareaClass}
                  />
                )}
                {errors[`followups.${i}.response`] && <p className="text-sm text-danger">{errors[`followups.${i}.response`]}</p>}
              </fieldset>
            );
          })}
        </section>
      )}

      <section className="space-y-5">
        <StarRating
          label={isFirstVisit ? "Overall, how was your visit?" : "How was today? (optional)"}
          value={overall}
          onChange={setOverall}
          required={isFirstVisit}
          clearable={!isFirstVisit}
          error={errors["feedback.overall_rating"]}
        />

        {isFirstVisit && (
          <>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-charcoal">What did you like most?</span>
              <textarea
                rows={2}
                maxLength={1000}
                value={likedMost}
                onChange={(e) => setLikedMost(e.target.value)}
                className={textareaClass}
              />
            </label>

            <div className="space-y-4">
              <p className="text-sm text-charcoal-soft">Rate what you experienced (optional):</p>
              {RATING_ASPECTS.map((a) => (
                <StarRating
                  key={a.key}
                  label={a.label}
                  value={ratings[a.key] ?? 0}
                  onChange={(n) => setRatings((r) => ({ ...r, [a.key]: n || undefined }))}
                  clearable
                />
              ))}
            </div>

            <div>
              <span className="mb-2 block text-sm font-medium text-charcoal">What could we improve? (optional)</span>
              <div className="flex flex-wrap gap-2">
                {IMPROVEMENT_AREAS.map((a) => {
                  const selected = areas.includes(a.value);
                  return (
                    <button
                      key={a.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleArea(a.value)}
                      className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
                        selected ? "border-olive bg-olive text-ivory" : "border-beige-dark bg-white text-charcoal hover:bg-beige/50"
                      }`}
                    >
                      {a.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </>
        )}

        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-charcoal">Suggestions (optional)</span>
          <textarea
            rows={2}
            maxLength={2000}
            value={suggestions}
            onChange={(e) => setSuggestions(e.target.value)}
            aria-invalid={errors["feedback.suggestions"] ? true : undefined}
            className={textareaClass}
          />
        </label>
      </section>

      <section className="space-y-3 rounded-md border border-beige p-4">
        <label className="flex items-start gap-3 text-sm text-charcoal">
          <input
            type="checkbox"
            checked={reportProblem}
            onChange={(e) => setReportProblem(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-olive"
          />
          <span>
            I would like to report a problem
            <span className="block text-xs text-charcoal-soft">Our manager reads every complaint.</span>
          </span>
        </label>
        {reportProblem && (
          <>
            <SelectField
              label="What was the problem about?"
              name="complaintCategory"
              value={complaint.category}
              onChange={(e) => setComplaint((c) => ({ ...c, category: e.target.value }))}
              options={COMPLAINT_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))}
              error={errors["complaints.0.category"]}
            />
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-charcoal">Please describe the problem</span>
              <textarea
                rows={3}
                maxLength={2000}
                value={complaint.description}
                onChange={(e) => setComplaint((c) => ({ ...c, description: e.target.value }))}
                aria-invalid={errors["complaints.0.description"] ? true : undefined}
                className={textareaClass}
              />
              {errors["complaints.0.description"] && (
                <span className="mt-1 block text-sm text-danger">{errors["complaints.0.description"]}</span>
              )}
            </label>
          </>
        )}
      </section>

      <FormMessage error={formError ?? errors[""]} />
      <Button type="submit" className="w-full" pending={pending} pendingText="Sending…">
        Send feedback
      </Button>
    </form>
  );
}
