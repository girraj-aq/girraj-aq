# Development Status

_Last updated: 2026-12-21_

| Phase | Scope | Status |
|---|---|---|
| 1 | Project foundation: Next.js, TypeScript, Tailwind, Supabase, migrations, admin auth, Owner/Manager permissions | ✅ Complete |
| 2 | Customer portal: welcome, mobile entry, registration, family details, existing-customer flow, visit creation, staff visit confirmation | ✅ Complete |
| 3 | Reward system: offers management, reward selection, status, redemption, duplicate prevention | ✅ Complete |
| 4 | Feedback and complaints: first-visit feedback, complaints, follow-ups, improvement history | ✅ Complete |
| 5 | Admin dashboard: stats, customers, visit history, offers, complaints, calendar, reports, export, admin users, settings | ⏳ Next |
| 6 | Testing and launch: full test pass, security, mobile, backups, deployment, QR code | Not started |

---

## Phase 4: Feedback and complaints ✅

### Features completed
- **Feedback page** (`/feedback`), reached from the "Give feedback" button on the thank-you page. It opens once staff have confirmed the visit and stays open for 48 hours.
  - **First visit:** the questions listed in §7:
    - overall rating (1–5, required) and what they liked most
    - star ratings for food quality, food taste, ambience, interior and decoration, staff behaviour, service speed, cleanliness, seating, and garden/outdoor area
    - improvement areas (chips) and suggestions
    - an optional complaint with its category and details
  - **Returning visit:** the registration form is never shown again.
    - The customer's earlier complaints that are not closed are listed, and for each one they answer **Yes, it has improved / Improved partially / No improvement**, with an optional comment.
    - They can also add an optional rating, a suggestion or a new complaint.
- **Complaints page** (`/admin/complaints`): filter by status (Open & in progress, Resolved, Closed, All) and by category. Each row shows the customer, visit, assignee and latest follow-up answer.
- **Complaint page** (`/admin/complaints/[id]`):
  - what the customer said
  - **improvement history**: every follow-up answer, with its visit and comment
  - management: status, assigned staff, internal notes, resolution details
  - for the Owner only, the **complete change history** from the audit log
- **Feedback page** (`/admin/feedback`): 30-day averages (overall and per question), most requested improvements, and the latest responses with low ratings highlighted.
- Navigation gains **Feedback** and **Complaints**.

### How the plan's rules are met
| Rule | How |
|---|---|
| Complete first-visit feedback | All 15 items of §7, stored in `feedback` (one per visit, database-enforced) |
| Returning visits: no full form again | Returning check-in asks only for guests and reward; the feedback page shows only follow-ups and optional extras |
| Show unresolved previous complaints and ask "has it improved?" | Complaints in *open*, *in progress* or *resolved* status from earlier visits; three answers as in the plan |
| Every follow-up linked to the original complaint **and** the current visit | `complaint_followups` has composite foreign keys to both; one answer per complaint per visit (unique) |
| Duplicate complaint follow-ups prevented | Function check plus a unique constraint (both tested) |
| Customers can submit new suggestions or complaints | On every visit, up to 5 complaints (one per category) |
| Complaint fields | Unique ID (`complaint_ref`), customer ID, visit ID, category, description, assigned staff, internal notes, resolution details, created date, resolved date, status |
| Statuses Open / In progress / Resolved / Closed | `admin_update_complaint`. Resolving needs resolution details; reopening clears the resolved/closed stamps. **"No improvement" from the customer reopens a resolved complaint** |
| Complete complaint history | Every change is written to the append-only audit log (who, when, what, why). The Owner sees it on the complaint page |
| Manager can update status; Owner views everything | `complaints.manage` for both roles; the audit history is visible to the Owner only (RLS) |
| Feedback saved in one transaction | `portal_submit_feedback`: feedback, new complaints and follow-ups are saved together or not at all |

### Privacy design: why feedback needs the check-in phone
The plan asks to *show unresolved previous complaints* to returning customers, but also says a mobile number must never expose private information. Both are met:
1. At check-in, the phone gets a **random secret in an HTTP-only cookie**. The database stores only its SHA-256 hash. A second phone checking in with the same number while a visit is waiting gets no access.
2. The feedback page works **only with that cookie, and only after staff confirmed the visit at the table**. The staff confirmation is the "verified by authorized restaurant staff" step the plan requires.
3. Even then, earlier complaints are shown by **category and date only**, never their text or any other details.

### Database changes (migration `20261220000005_feedback_complaints.sql`)
- `visits.feedback_token_hash`
- Private helpers:
  - `app_private.feedback_window()` (48 h)
  - `visit_for_token()`
  - `followup_complaints()`
- Server-key-only functions:
  - `portal_set_feedback_token()`, which needs the visit's own submission key
  - `portal_feedback_context()`
  - `portal_submit_feedback()`
- Staff function `admin_update_complaint()`: active admins only, audited.

### Tests executed
| Suite | Result |
|---|---|
| Unit tests (new: feedback vocabulary vs database enums, feedback/complaint/follow-up validation, staff complaint form) | 62 / 62 passed |
| Database tests: Phases 1–3 + new feedback suite (16 tests) | 114 / 114 passed on PostgreSQL 16 **and** Supabase PostgreSQL 17 |
| What the new database suite covers | Token required; token can only be set with the visit's submission key; waits for staff confirmation; closed when cancelled or after 48 h; not reachable from the browser; overall rating required; saved once (double submit refused); all-or-nothing; customer recorded in the audit log; follow-ups show category only; follow-ups linked to complaint and visit; "no improvement" reopens; closed, foreign or unknown complaints refused; empty submission refused; duplicate follow-ups refused; status stamps; Owner-only history; strangers, inactive assignees and direct writes refused |
| Browser test: feedback (10 steps: phone check-in → waits for staff → other phones see nothing → first-visit feedback with complaint → staff see feedback and complaint → resolution required → next visit follow-up "No improvement" → complaint reopened with history → Owner sees full change history) | 10 / 10 passed |
| Browser tests re-run: admin auth (10), check-in (11), rewards (14) | 35 / 35 passed |
| Build, typecheck, lint | ✅ clean |
| Visual check: first-visit and returning feedback forms on Pixel 7; complaint page on desktop | ✅ |

### Decisions and known limits
- **Feedback is given on the check-in phone.** A guest who checks in on one phone cannot give feedback on another. Staff can still read and act on complaints told to them in person; a staff "add complaint" form can be added in Phase 5 if wanted.
- **Feedback window:** 48 hours after the visit (one constant in the migration and the cookie lifetime).
- **Internal notes** are a single text field. Earlier versions are kept in the audit log (visible to the Owner).
- **Managers** see the current state and the improvement history, but not the raw audit log (Owner only, as in Phase 1).
- Reports on feedback and complaints (by period, CSV/Excel export) are part of Phase 5.

---

## Phase 3: Reward system ✅

### Features completed
- **Reward selection in check-in** (`/check-in`, new step "Choose your reward"): new and returning customers see every active offer as a card with its description, minimum bill, redeem window, end date, occasion condition and **full terms and conditions**. They choose exactly one offer or "No reward this time"; a choice is required. Birthday/anniversary offers are greyed out for a new customer whose dates are not near today.
- **Thank-you page** shows the chosen reward with its minimum bill and redeem window. It shows only public offer details, never customer data.
- **Rewards page** (`/admin/rewards`), the staff redemption desk:
  - Three lists: *Ready to redeem*, *Waiting for visit confirmation*, and *Today's history* (redeemed, cancelled or expired).
  - **Find by visit number**, the number the customer shows on their phone.
  - **Redeem:** staff enter the bill amount, and the minimum bill is checked. The staff ID, time and bill amount are stored.
  - **Cancel reward** (reason required) and **Change reward** (reason required).
  - For birthday/anniversary offers, the card shows the customer's registered day and month so staff can check.
  - Auto-refresh every 30 s.
- **Visits page:** every visit card shows its reward and status. Staff can **add or change** the reward, for example when a customer changes their mind at the table.
- **Offers page** (`/admin/offers`): every offer with its configuration.
  - The **Owner** can **create, edit, disable/enable and delete** offers. Each offer has its own code, title, description, terms, minimum bill, validity dates, redeem window in days, birthday/anniversary rule with its window, display order and active flag.
  - **Managers** can view offers only. The edit pages redirect them, and the database refuses their writes.
- Navigation gains **Rewards** and **Offers**.

### Reward statuses (plan §6)
| Status | Meaning | Set by |
|---|---|---|
| Selected | Chosen at check-in; visit not yet confirmed | Customer check-in (the only status the portal can create) |
| Pending | Visit confirmed by staff; ready to redeem until the end of its redeem window (IST) | Automatically when staff confirm the visit |
| Redeemed | Applied to the bill; staff ID, time and bill amount stored | Staff only (`admin_redeem_reward`) |
| Cancelled | Cancelled with a reason, or because the visit was cancelled | Staff only |
| Expired | Not redeemed in time | Automatically, as the system, recorded in the audit log |

### How the plan's rules are met
| Rule | How |
|---|---|
| One offer per visit | `offer_redemptions.visit_id` is unique (database), and the portal sends a single offer id |
| Reward selection in a transaction | `portal_check_in()` checks the offer, then writes the profile, visit and reward in one transaction. If the offer is not available, nothing is saved and the customer picks again |
| Each redemption connected to a Visit ID | Composite foreign key `(visit_id, customer_id)` → `visits` |
| Prevent duplicate redemption | Row lock (`select … for update`) in `admin_redeem_reward`, which refuses anything not *pending*. Tested with two simultaneous staff redemptions: exactly one succeeds |
| Store redemption date, status and staff ID | `redeemed_at`, `status`, `redeemed_by` (staff ID from the session, never from the form) and `bill_amount`; plus the audit log |
| Customer can never mark a reward redeemed | The portal's only reward write is "selected" inside `portal_check_in`. No API role can update `offer_redemptions` directly. The redeem function needs a signed-in active admin and is not callable with the public key or the server's customer-side key |
| Minimum bill per offer | Checked by the database at redemption |
| Validity per offer | `valid_from` / `valid_until` and `is_active` checked when the offer is listed and again when it is chosen |
| Terms shown to customers | Always visible on each offer card |
| Owner creates/edits/disables/deletes; Manager views and redeems | Permission checks in the server actions, plus RLS on `offers` (Owner-only writes). An offer with reward history cannot be deleted (it can be disabled), so past records stay intact. `created_by`/`updated_by` are set by the database |
| Cancelling a visit cancels its reward | Database trigger. A visit whose reward was already redeemed cannot be cancelled |

### Database changes (migration `20261220000004_rewards.sql`)
- `offers.occasion_window_days`: days before or after a birthday/anniversary in which an occasion offer may be chosen (default 3).
- A trigger sets `offers.created_by` / `updated_by` from the signed-in admin.
- Rule functions:
  - `app_private.today_ist`
  - `offer_is_available`
  - `days_from_occasion`: handles the new year and 29 Feb
  - `offer_is_eligible`
  - `reward_expiry`: midnight IST after the redeem window
- `portal_active_offers()`: public offer fields only. Server key only.
- `portal_check_in(…, p_offer_id)` replaces the Phase 2 version, with a new outcome `offer_unavailable`. A duplicate or already-pending check-in keeps its original reward. A stale unconfirmed visit's reward is cancelled.
- Trigger `visits_sync_reward`: visit confirmed → reward *pending* with its expiry; visit cancelled → reward *cancelled* (blocked if already redeemed).
- Staff functions (signed-in active admins only, all audited):
  - `admin_redeem_reward`
  - `admin_cancel_reward`
  - `admin_set_visit_reward`
  - `admin_expire_rewards`
- Error codes PK001–PK005 give staff clear messages: already redeemed, expired, bill below minimum, not ready, and offer not available.
- `seed.sql`: the decoration offer's placeholder terms now match the 3-day window.

### Tests executed
| Suite | Result |
|---|---|
| Unit tests (new: occasion rule, labels, rupee format, reward choice, bill amount, offer form) | 52 / 52 passed |
| Database tests: Phase 1 + 2 suites + new reward suite (31 tests) | 98 / 98 passed on PostgreSQL 16 **and** Supabase PostgreSQL 17 |
| New rewards suite covers | Offer listing and hiding; one reward per visit; transactional selection; disabled/unknown offers; occasion rule for new and returning customers; duplicate/pending check-ins keep the original reward; lifecycle on confirm/cancel; redemption refused to the customer side, the public key, strangers and direct table writes; refused before confirmation; minimum bill; staff ID/time/bill stored and audited; **double redemption refused, including two simultaneous redemptions**; expiry (refused and marked as the system); cancel and change with reasons; Owner vs Manager offer management; offer settings validation |
| Browser test: rewards (14 steps: Owner edits an offer, phone check-in with reward, staff confirm and redeem on desktop, Manager read-only, Owner creates/disables/deletes an offer) | 14 / 14 passed |
| Browser tests: customer check-in (11) and admin auth (10), re-run | 21 / 21 passed |
| Build, typecheck, lint | ✅ clean |
| Visual check: reward step and thank-you on Pixel 7; Rewards, Visits and Offers pages on desktop | ✅ |

### Decisions and known limits
- **Choosing a reward is required, but "No reward this time" is a valid choice.** Every customer makes a deliberate choice.
- **Birthday/anniversary offers for returning customers** are checked against the dates stored in their profile. A person who only knows a mobile number learns at most that this one offer is "not available for this visit". No dates are shown, and the check-in is rate-limited.
- **Expiry** is applied whenever staff open the Rewards page, and redemption itself always refuses an expired reward. A scheduled database job (pg_cron) can be added at launch in Phase 6.
- **Editing an offer** affects new check-ins. Rewards already chosen keep their offer, and the *current* minimum bill is checked at redemption.
- **Offer minimum bills and terms are still placeholders.** The Owner can now set them on the Offers page; the real values are needed from the restaurant.
- Offer performance figures (popularity, redemptions) are part of the dashboard and reports in Phase 5.

---

## Phase 2: Customer portal ✅

### Features completed
- **Welcome page** (`/`) with a "Check in" button. The restaurant QR code will point here.
- **Check-in** (`/check-in`), mobile-first:
  1. **Mobile number:** accepts `98765 43210`, `+91…` and `0…` formats.
  2. **New customer, step 1:** full name, guests today, family member count, optional birthday and anniversary.
  3. **New customer, step 2 (optional):** family members (name, relation, birthday; up to 20), dining preference, seating preference, favourite food, plus a consent checkbox.
  4. **Returning customer:** "Welcome back!" plus today's party size only. No personal details are shown, and the profile cannot be changed from the portal.
- **Thank-you page** shows the visit number to show staff.
- **Staff Visits page** (`/admin/visits`): check-ins waiting for confirmation, plus today's visits. Staff can **confirm** (optionally correcting the party size and adding a note), **correct** (party size or time, with a reason) or **cancel** (with a reason). The page refreshes every 30 seconds. Viewing needs `visits.view`; changing needs `visits.confirm`.

### How the plan's rules are met
| Rule | How |
|---|---|
| Every visit gets a unique Visit ID | `visits.id` (UUID) plus the human-friendly `visit_ref` shown to customer and staff |
| A returning customer is not registered again | Check-in looks the number up; an existing customer only gets a new visit |
| Mobile number must be unique | Database unique constraint; check-ins for the same number are serialised with a transaction lock |
| Visit creation in a transaction | `portal_check_in()`: profile + family + preferences + visit are created together or not at all |
| Prevent duplicate visit submissions | One submission key per check-in (double taps and retries return the same visit); one pending visit per customer; submit buttons disable while sending |
| Staff confirm, cancel or correct with an audit record | `admin_confirm_visit`, `admin_cancel_visit`, `admin_correct_visit`: each change is in `audit_logs` with the staff member and reason |
| Mobile number is not authentication | The portal never shows customer data; every visit must be confirmed by staff |
| Rate limiting on public forms | Lookups: 30 per 10 minutes per address. Check-ins: 10 per 10 minutes per address and 5 per hour per mobile number. Stored as one-way hashes, never raw IPs or numbers. |
| Bot protection | Hidden honeypot field |
| Validate all requests | The same Zod schemas run in the browser (instant feedback) and on the server (enforced) |

### Database changes (migration `20261220000003_customer_portal.sql`)
- `customers.consent_at`: when the customer agreed to their details being stored.
- `visits.is_first_visit` is now set at check-in: it means "no earlier *confirmed* visit". A cancelled first attempt no longer counts.
- `app_private.rate_limits` and `portal_rate_limit()`.
- `portal_check_in()`: callable only with the server's secret key.
- `admin_confirm_visit()`, `admin_cancel_visit()`, `admin_correct_visit()`: callable by signed-in users, but they check for an active admin (with MFA when enrolled).
- The audit trigger now stores the staff member's reason in `metadata.reason`.
- A pending visit that staff never confirmed expires after 6 hours, at the customer's next check-in.

### Tests executed
| Suite | Result |
|---|---|
| Unit tests (now including customer validation, visit forms, IST time helpers) | 38 / 38 passed |
| Database tests: Phase 1 suite + new check-in suite (registration, idempotency, pending rule, profile protection, consent, input checks, who may call, rate limits, confirm/cancel/correct, audit reasons) | 67 / 67 passed on PostgreSQL 16 **and** Supabase PostgreSQL 17 |
| Browser test: customer check-in (11 steps, Android phone + staff desktop) | 11 / 11 passed |
| Browser test: admin auth (Phase 1, re-run) | 10 / 10 passed |
| Build, typecheck, lint | ✅ clean |
| Visual check on Pixel 7: welcome, check-in steps, thank-you; staff Visits page on desktop | ✅ |

### Decisions and known limits
- **Visit date is automatic on the portal and editable by staff** (Correct visit). Letting customers set the date would let them back-date visits for rewards.
- **Returning customers cannot update their profile from the portal.** Anyone who knows a number could otherwise change it. Staff will edit profiles in the Customer Management page (Phase 5).
- **Revealing "registered or not":** entering a number shows "Welcome back" for registered numbers. No name or data is shown, and lookups are rate-limited.
- **Client IP for rate limiting** is read from `x-forwarded-for` / `x-real-ip`. On Vercel and similar hosts the platform sets these. On a self-managed server, make sure the reverse proxy overwrites (not appends) that header. The per-mobile limit does not depend on it.
- `visit_number` counts check-ins (including cancelled ones). "First visit" is decided separately, from confirmed visits.
- The form option lists (relations, dining, seating, food categories) are in `lib/constants/customer.ts` and can be changed on request.
- Reward selection was added in Phase 3. Feedback and complaint follow-up (Phase 4) will be added before the thank-you page.

---

## Phase 1: Project foundation ✅

### Features completed
- Next.js 16 App Router project (TypeScript, Tailwind CSS 4, ESLint) with The Pankh brand theme.
- Supabase connection: session-bound server client, server-only secret-key client, session refresh + `/admin` guard in `proxy.ts`.
- Complete database schema for all 11 tables, with constraints and indexes.
- Row Level Security on all tables. Anonymous users have no access. Owner and Manager policies are enforced in the database.
- Append-only audit log, written automatically by triggers.
- Admin login and logout, rejection of non-admin and deactivated accounts, generic error messages.
- TOTP two-step verification: setup page, sign-in challenge, and database-level AAL2 enforcement.
- Owner/Manager permission matrix, plus `requireAdmin()` / `requirePermission()` guards.

### Database changes
- Migration `20261220000001_initial_schema.sql`: enums, 11 tables, keys, indexes, `updated_at` triggers.
- Migration `20261220000002_security.sql`: grants, RLS policies, role helpers, MFA check, audit triggers, last-owner guard.
- `seed.sql`: five launch offers.

Key rules enforced by the database:
- Unique customer mobile number (Indian 10-digit format).
- Unique visit number per customer, and at most one *pending* visit per customer.
- Idempotent visit submissions (`submission_key` is unique).
- One reward per visit, and a reward cannot be "redeemed" without the staff ID and time.
- One feedback record per visit, with ratings limited to 1–5.
- One follow-up per complaint per visit, and one complaint per category per visit.
- Child rows cannot reference another customer's visit or complaint (composite foreign keys).

### Tests executed
| Suite | Result |
|---|---|
| Unit (`tests/unit`): permissions, validation, env | 13 / 13 passed |
| Database integration (`tests/integration`) on PostgreSQL 16 | 47 / 47 passed |
| Database integration on Supabase PostgreSQL 17 (local stack) | 47 / 47 passed |
| Migrations + seed applied by `supabase start` (real Supabase auth schema) | ✅ |
| End-to-end browser test (`tests/e2e`) against local Supabase + production build | 10 / 10 passed (re-run after `supabase db reset`) |
| `npm run build`, `npm run typecheck`, `npm run lint` | ✅ clean |
| Manual check of login and dashboard on a phone viewport (Pixel 7) and desktop | ✅ |

The end-to-end test covers: the public key cannot read or write any table through the REST API; a signed-out visitor is redirected; wrong password; non-admin rejected; Manager sign-in and permissions; session cookie is HTTP-only and unreadable from page scripts; Manager blocked by RLS from creating offers and promoting themselves; Owner MFA setup; MFA challenge required (wrong code rejected, correct code accepted); and the database refusing an MFA user's password-only session.

### Known issues / decisions
- **The repository is currently public.** At the owner's request the code is in the `the-pankh-crm/` folder of `girraj-aq/girraj-aq` (branch `claude/magical-cannon-wc57hs`), which is a public repository. The plan requires a private repository: move the code, or make this repository private, before any real customer data or production configuration exists. No secrets are committed.
- The Next.js 16 scaffold enabled `cacheComponents`. It was turned off on purpose: every admin page is rendered per request and nothing that contains customer data is cached.
- Admin accounts are created manually (SQL, see README) until the Admin User Management page in Phase 5.
- Offer minimum bill, validity and terms in `seed.sql` are placeholders. The Owner must review them before launch (editable from Phase 3).
- The brand mark is text-only until the official logo is supplied (`public/logo.png`).
- MFA is optional per admin. Making it mandatory for all admins can be added as an Owner setting in Phase 5.
- Rate limiting for public forms is part of Phase 2 (there are no public forms yet). Admin sign-in relies on Supabase Auth's built-in rate limits.

### Requirements self-check (Phase 1)

Checked against the master plan, section by section. ✅ = done and tested, ⏳ = belongs to a later phase by design.

| Plan section | Requirement | Status | Evidence |
|---|---|---|---|
| §2 Stack | Next.js App Router, TypeScript, Tailwind, Supabase PostgreSQL + Auth, Zod | ✅ | `package.json`, `lib/` |
| §2 Stack | One simple Next.js project, no microservices | ✅ | single app |
| §2 / §12 | Private GitHub repository | ⚠️ Open | code is in public `girraj-aq/girraj-aq` at the owner's request; must be made private before launch |
| §3B | Admin Login page | ✅ | `app/admin/login`, e2e |
| §3B | Other admin pages (customers, offers, reports …) | ⏳ Phases 3–5 | — |
| §3A | Customer portal pages | ⏳ Phase 2 | welcome placeholder only |
| §10 | Owner: full access; Manager: operations only | ✅ | `lib/permissions`, unit tests |
| §10 | Manager cannot create an Owner or change sensitive settings | ✅ | RLS + integration + e2e tests |
| §10 | RBAC on server **and** database | ✅ | `requirePermission()` + RLS policies |
| §11 | All 11 tables, UUID PKs, FKs, timestamps, indexes, migrations | ✅ | migration 0001, integration tests |
| §11 | Unique mobile, unique visit number per customer | ✅ | constraints, tests |
| §11 | One reward per visit, one feedback per visit, no duplicate follow-ups | ✅ | constraints, tests |
| §11 | Transactions for visit creation and reward selection | ⏳ Phases 2–3 | database functions to come |
| §5 | Unique Visit ID; duplicate visit submission prevented | ✅ (schema) | `visit_ref`, `submission_key`, one pending visit per customer |
| §5 | Staff confirm / cancel / correct a visit, with audit | ✅ audit trigger · ⏳ Phase 2 UI | audit tests |
| §6 | Customer can never mark a reward redeemed | ✅ | no write access to rewards for anyone but server functions; redeemed requires staff ID |
| §8 | Complaint fields and statuses, full history | ✅ schema + audit · ⏳ Phase 4 UI | migration 0001 |
| §12 | Secrets only in env vars; `.env.example`; `.env*` git-ignored | ✅ | `.gitignore`, repo scan |
| §12 | Secret key never reaches the browser | ✅ | `server-only` import in `lib/supabase/admin.ts` |
| §12 | Row Level Security; no public access to customer tables | ✅ | integration + e2e (REST API refused) |
| §12 | Protect all admin routes; validate requests | ✅ | `proxy.ts`, layout guard, Zod in every action |
| §12 | Secure admin sessions | ✅ | HTTP-only, SameSite=Lax, Secure (production) cookies, verified by e2e; `no-store` on admin pages |
| §12 | MFA for admin accounts | ✅ | TOTP setup + challenge + database AAL2 check, e2e |
| §12 | Audit logs | ✅ | append-only `audit_logs`, triggers, tests |
| §12 | Rate limiting on public forms | ⏳ Phase 2 | no public forms exist yet |
| §12 | Regular independent backups | ⏳ Phase 6 | documented as a launch task |
| §12 | Mobile number is not authentication | ✅ by design | anon has no data access; Phase 2 visits need staff confirmation |
| §13 | Brand palette, mobile-first, minimal, no heavy animation | ✅ | checked on Pixel 7 and desktop |
| §13 | Actual restaurant logo | ⏳ waiting for the logo file | text wordmark |
| §17 | README, DEVELOPMENT_STATUS.md, CHANGELOG.md | ✅ | this repo |
| §17 | No mock data in production; real Supabase integration | ✅ | tests use throw-away databases only |

Found and fixed during the self-check: Supabase's default session cookies are readable by page JavaScript (`httpOnly: false`). Because this app never uses Supabase from the browser, they are now HTTP-only (and Secure in production), with an e2e test to keep it that way.
