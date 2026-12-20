"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { lookupMobileAction, submitCheckInAction } from "@/app/(customer)/check-in/actions";
import { Field, FormMessage } from "@/components/forms/field";
import { Button } from "@/components/shared/button";
import { MAX_PARTY_SIZE } from "@/lib/constants/customer";
import { meetsOccasionRule, occasionRequirement, type PublicOffer } from "@/lib/rewards";
import {
  checkInSchema,
  customerDetailsSchema,
  fieldErrors,
  mobileSchema,
  partySizeSchema,
  todayInIndia,
} from "@/lib/validation/customer";
import {
  EMPTY_PREFERENCES,
  FamilyEditor,
  PreferencesEditor,
  type FamilyMemberDraft,
  type PreferencesDraft,
} from "./extras-editors";
import { NO_REWARD, RewardPicker } from "./reward-picker";
import { StepShell } from "./step-shell";

type Step = "mobile" | "details" | "extras" | "returning" | "reward";

type DetailsDraft = {
  fullName: string;
  familyMemberCount: string;
  partySize: string;
  birthday: string;
  anniversary: string;
};

/** RFC 4122 v4 UUID; also works on plain-HTTP LAN addresses. */
function newSubmissionKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function CheckInFlow({ offers }: { offers: PublicOffer[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [done, setDone] = useState(false);

  const [step, setStep] = useState<Step>("mobile");
  // One key per check-in: resubmitting (double tap, retry) can never create a second visit.
  const [submissionKey] = useState(newSubmissionKey);
  const [mobileInput, setMobileInput] = useState("");
  const [mobile, setMobile] = useState("");
  const [website, setWebsite] = useState(""); // honeypot for bots

  const [details, setDetails] = useState<DetailsDraft>({
    fullName: "",
    familyMemberCount: "",
    partySize: "",
    birthday: "",
    anniversary: "",
  });
  const [family, setFamily] = useState<FamilyMemberDraft[]>([]);
  const [preferences, setPreferences] = useState<PreferencesDraft>(EMPTY_PREFERENCES);
  const [consent, setConsent] = useState(false);
  const [returningPartySize, setReturningPartySize] = useState("");
  // Which form the reward step continues: a new registration or a returning visit.
  const [origin, setOrigin] = useState<"new" | "returning">("new");
  const [reward, setReward] = useState(""); // offer id, NO_REWARD, or "" (not chosen)
  // Offers the server said are not available for this visit.
  const [refused, setRefused] = useState<Record<string, string>>({});

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string>();
  const busy = pending || done;
  const newSteps = offers.length > 0 ? 3 : 2;
  const today = todayInIndia();

  function go(next: Step) {
    setErrors({});
    setFormError(undefined);
    setStep(next);
    window.scrollTo({ top: 0 });
  }

  function finish(visitRef: number, alreadyPending: boolean, isNewCustomer: boolean, offerCode?: string) {
    setDone(true);
    const params = new URLSearchParams({ ref: String(visitRef) });
    if (alreadyPending) params.set("pending", "1");
    if (isNewCustomer) params.set("new", "1");
    if (offerCode && !alreadyPending) params.set("reward", offerCode);
    router.replace(`/thank-you?${params}`);
  }

  // ---- Step 1: mobile number -------------------------------------------------
  function submitMobile(e: React.FormEvent) {
    e.preventDefault();
    const parsed = mobileSchema.safeParse(mobileInput);
    if (!parsed.success) {
      setErrors({ mobile: parsed.error.issues[0].message });
      return;
    }
    startTransition(async () => {
      const result = await lookupMobileAction({ mobile: parsed.data as string, website });
      if (!result.ok) {
        setFormError(result.error);
        return;
      }
      setMobile(result.mobile);
      go(result.status === "returning" ? "returning" : "details");
    });
  }

  // ---- Returning customer -----------------------------------------------------
  function submitReturning(e: React.FormEvent) {
    e.preventDefault();
    const parsed = partySizeSchema.safeParse(returningPartySize);
    if (!parsed.success) {
      setErrors({ partySize: parsed.error.issues[0].message });
      return;
    }
    setOrigin("returning");
    if (offers.length > 0) go("reward");
    else send(returningPayload(null));
  }

  function returningPayload(offerId: string | null) {
    return { kind: "returning" as const, submissionKey, mobile, partySize: returningPartySize, offerId, website };
  }

  // ---- New customer: details -> extras ------------------------------------------
  function submitDetails(e: React.FormEvent) {
    e.preventDefault();
    const parsed = customerDetailsSchema.safeParse(details);
    if (!parsed.success) {
      setErrors(fieldErrors(parsed.error));
      return;
    }
    go("extras");
  }

  function newPayload(offerId: string | null) {
    return {
      kind: "new" as const,
      submissionKey,
      mobile,
      details,
      familyMembers: family.filter((m) => m.name.trim() || m.relation || m.birthday),
      preferences,
      consent,
      offerId,
      website,
    };
  }

  function submitNew(e: React.FormEvent) {
    e.preventDefault();
    const payload = newPayload(null);
    const parsed = checkInSchema.safeParse(payload);
    if (!parsed.success) {
      const errs = fieldErrors(parsed.error);
      setErrors(errs);
      if (Object.keys(errs).some((k) => k.startsWith("details."))) go("details");
      else setFormError("Please check the highlighted fields.");
      return;
    }
    setOrigin("new");
    if (offers.length > 0) go("reward");
    else send(payload);
  }

  // ---- Reward selection (both flows) -------------------------------------------
  // Occasion offers the new customer cannot use with the dates they entered.
  const unavailable: Record<string, string> = { ...refused };
  if (origin === "new") {
    for (const offer of offers) {
      if (!meetsOccasionRule(offer, details, today) && !unavailable[offer.id]) {
        unavailable[offer.id] = occasionRequirement(offer.occasionWindowDays);
      }
    }
  }

  function submitReward(e: React.FormEvent) {
    e.preventDefault();
    if (!reward || unavailable[reward]) {
      setErrors({ reward: "Please choose a reward, or “No reward this time”." });
      return;
    }
    const offerId = reward === NO_REWARD ? null : reward;
    send(origin === "new" ? newPayload(offerId) : returningPayload(offerId));
  }

  function send(payload: Record<string, unknown>) {
    setFormError(undefined);
    startTransition(async () => {
      const result = await submitCheckInAction(payload);
      const offerId = typeof payload.offerId === "string" ? payload.offerId : null;
      if (result.ok) {
        finish(
          result.visitRef,
          result.alreadyPending,
          result.isNewCustomer,
          offers.find((o) => o.id === offerId)?.code,
        );
        return;
      }
      if (result.offerUnavailable && offerId) {
        setRefused((r) => ({ ...r, [offerId]: "Not available for this visit." }));
        setReward("");
        setErrors({ reward: result.error });
        return;
      }
      if (result.registrationRequired) {
        go("details");
        return;
      }
      setErrors(result.fieldErrors ?? {});
      setFormError(result.error);
    });
  }

  const honeypot = (
    <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
      <label>
        Website
        <input tabIndex={-1} autoComplete="off" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </label>
    </div>
  );

  const changeNumber = (
    <button
      type="button"
      disabled={busy}
      onClick={() => go("mobile")}
      className="mt-4 block w-full text-center text-sm text-charcoal-soft underline-offset-4 hover:underline"
    >
      Use a different mobile number
    </button>
  );

  if (step === "mobile") {
    return (
      <StepShell title="Check in" subtitle="Enter your mobile number to begin.">
        <form onSubmit={submitMobile} className="relative space-y-4" noValidate>
          {honeypot}
          <FormMessage error={formError} />
          <Field
            label="Mobile number"
            name="mobile"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder="98765 43210"
            value={mobileInput}
            onChange={(e) => setMobileInput(e.target.value)}
            error={errors.mobile}
            hint="We use your number only to recognise your visits. We never share it."
            required
            autoFocus
          />
          <Button type="submit" className="w-full" pending={busy} pendingText="Checking…">
            Continue
          </Button>
        </form>
      </StepShell>
    );
  }

  if (step === "returning") {
    return (
      <StepShell title="Welcome back!" subtitle="Good to see you again. How many guests are with you today?">
        <form onSubmit={submitReturning} className="space-y-4" noValidate>
          <FormMessage error={formError} />
          <Field
            label="Number of guests today"
            name="partySize"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_PARTY_SIZE}
            value={returningPartySize}
            onChange={(e) => setReturningPartySize(e.target.value)}
            error={errors.partySize}
            required
            autoFocus
          />
          <Button type="submit" className="w-full" pending={busy} pendingText="Checking in…">
            {offers.length > 0 ? "Next" : "Check in"}
          </Button>
        </form>
        {changeNumber}
      </StepShell>
    );
  }

  if (step === "details") {
    const set = (patch: Partial<DetailsDraft>) => setDetails((d) => ({ ...d, ...patch }));
    return (
      <StepShell step={{ current: 1, total: newSteps }} title="Welcome to The Pankh" subtitle="Tell us a little about yourself.">
        <form onSubmit={submitDetails} className="space-y-4" noValidate>
          <FormMessage error={formError} />
          <Field
            label="Full name"
            name="fullName"
            autoComplete="name"
            value={details.fullName}
            onChange={(e) => set({ fullName: e.target.value })}
            error={errors.fullName ?? errors["details.fullName"]}
            required
            autoFocus
          />
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Guests today"
              name="partySize"
              type="number"
              inputMode="numeric"
              min={1}
              max={MAX_PARTY_SIZE}
              value={details.partySize}
              onChange={(e) => set({ partySize: e.target.value })}
              error={errors.partySize ?? errors["details.partySize"]}
              required
            />
            <Field
              label="Family members"
              name="familyMemberCount"
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              hint="Including you"
              value={details.familyMemberCount}
              onChange={(e) => set({ familyMemberCount: e.target.value })}
              error={errors.familyMemberCount ?? errors["details.familyMemberCount"]}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Birthday (optional)"
              name="birthday"
              type="date"
              max={today}
              value={details.birthday}
              onChange={(e) => set({ birthday: e.target.value })}
              error={errors.birthday ?? errors["details.birthday"]}
            />
            <Field
              label="Anniversary (optional)"
              name="anniversary"
              type="date"
              max={today}
              value={details.anniversary}
              onChange={(e) => set({ anniversary: e.target.value })}
              error={errors.anniversary ?? errors["details.anniversary"]}
            />
          </div>
          <Button type="submit" className="w-full">
            Next
          </Button>
        </form>
        {changeNumber}
      </StepShell>
    );
  }

  if (step === "reward") {
    return (
      <StepShell
        step={origin === "new" ? { current: 3, total: newSteps } : undefined}
        title="Choose your reward"
        subtitle="Pick one reward for today’s visit. Our staff will apply it to your bill."
      >
        <form onSubmit={submitReward} className="space-y-5" noValidate>
          <RewardPicker
            offers={offers}
            value={reward}
            onChange={(v) => {
              setReward(v);
              setErrors({});
            }}
            unavailable={unavailable}
            error={errors.reward ?? errors.offerId}
          />
          <FormMessage error={errors.reward ? undefined : formError} />
          <div className="flex gap-3">
            <Button
              type="button"
              variant="secondary"
              disabled={busy}
              onClick={() => go(origin === "new" ? "extras" : "returning")}
            >
              Back
            </Button>
            <Button type="submit" className="flex-1" pending={busy} pendingText="Checking in…">
              Complete check-in
            </Button>
          </div>
        </form>
      </StepShell>
    );
  }

  // step === "extras"
  return (
    <StepShell step={{ current: 2, total: newSteps }} title="Almost done" subtitle="These details are optional.">
      <form onSubmit={submitNew} className="space-y-6" noValidate>
        <FamilyEditor members={family} onChange={setFamily} errors={errors} maxDate={today} />
        <PreferencesEditor value={preferences} onChange={setPreferences} />

        <label className="flex items-start gap-3 rounded-md bg-beige/40 p-3 text-sm text-charcoal">
          <input
            type="checkbox"
            name="consent"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            className="mt-0.5 h-5 w-5 shrink-0 accent-olive"
          />
          <span>
            I agree that The Pankh may store these details to recognise my visits and send me offers and birthday
            wishes. My details are never shared.
            {errors.consent && <span className="mt-1 block text-danger">{errors.consent}</span>}
          </span>
        </label>

        <FormMessage error={formError} />
        <div className="flex gap-3">
          <Button type="button" variant="secondary" disabled={busy} onClick={() => go("details")}>
            Back
          </Button>
          <Button type="submit" className="flex-1" pending={busy} pendingText="Checking in…">
            {offers.length > 0 ? "Next" : "Complete check-in"}
          </Button>
        </div>
      </form>
    </StepShell>
  );
}
