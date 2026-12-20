# Development Status

_Last updated: 2026-12-20_

| Phase | Scope | Status |
|---|---|---|
| 1 | Project foundation: Next.js, TypeScript, Tailwind, Supabase, migrations, admin auth, Owner/Manager permissions | ✅ Complete |
| 2 | Customer portal: welcome, mobile entry, registration, family details, existing-customer flow, visit creation, staff visit confirmation | ✅ Complete |
| 3 | Reward system: offers management, reward selection, status, redemption, duplicate prevention | ⏳ Next |
| 4 | Feedback and complaints: first-visit feedback, complaints, follow-ups, improvement history | Not started |
| 5 | Admin dashboard: stats, customers, visit history, offers, complaints, calendar, reports, export, admin users, settings | Not started |
| 6 | Testing and launch: full test pass, security, mobile, backups, deployment, QR code | Not started |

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
- Reward selection (Phase 3), feedback and complaint follow-up (Phase 4) will be added between the details step and the thank-you page.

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
