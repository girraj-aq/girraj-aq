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
| End-to-end browser test (`tests/e2e`) against local Supabase + production build | 10 / 10 passed |
| `npm run build`, `npm run typecheck`, `npm run lint` | ✅ clean |
| Manual check of login and dashboard on a phone viewport (Pixel 7) and desktop | ✅ |

The end-to-end test covers: the public key cannot read or write any table through the REST API; a signed-out visitor is redirected; wrong password; non-admin rejected; Manager sign-in and permissions; Manager blocked by RLS from creating offers and promoting themselves; Owner MFA setup; MFA challenge required (wrong code rejected, correct code accepted); and the database refusing an MFA user's password-only session.

### Known issues / decisions
- **The repository must be private.** The code is currently developed in `girraj-aq/girraj-aq`, which is a public profile repository. Move it to a private repository before any real customer data or production configuration exists.
- The Next.js 16 scaffold enabled `cacheComponents`. It was turned off on purpose: every admin page is rendered per request and nothing that contains customer data is cached.
- Admin accounts are created manually (SQL, see README) until the Admin User Management page in Phase 5.
- Offer minimum bill, validity and terms in `seed.sql` are placeholders. The Owner must review them before launch (editable from Phase 3).
- The brand mark is text-only until the official logo is supplied (`public/logo.png`).
- MFA is optional per admin. Making it mandatory for all admins can be added as an Owner setting in Phase 5.
- Rate limiting for public forms is part of Phase 2 (there are no public forms yet). Admin sign-in relies on Supabase Auth's built-in rate limits.
