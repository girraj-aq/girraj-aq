# Development Status

_Last updated: 2026-12-20_

| Phase | Scope | Status |
|---|---|---|
| 1 | Project foundation: Next.js, TypeScript, Tailwind, Supabase, migrations, admin auth, Owner/Manager permissions | ✅ Complete |
| 2 | Customer portal: welcome, mobile entry, registration, family details, existing-customer flow, visit creation | ⏳ Next |
| 3 | Reward system: offers management, reward selection, status, redemption, duplicate prevention | Not started |
| 4 | Feedback and complaints: first-visit feedback, complaints, follow-ups, improvement history | Not started |
| 5 | Admin dashboard: stats, customers, visit history, offers, complaints, calendar, reports, export, admin users, settings | Not started |
| 6 | Testing and launch: full test pass, security, mobile, backups, deployment, QR code | Not started |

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
