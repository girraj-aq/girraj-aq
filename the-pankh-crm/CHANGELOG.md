# Changelog

All notable changes to The Pankh CRM. Format based on [Keep a Changelog](https://keepachangelog.com/).

## [0.2.0] — 2026-12-20 — Phase 2: Customer portal

### Added
- Customer welcome page and mobile-first check-in: mobile number, new-customer details, family members and preferences with consent, returning-customer party size, and a thank-you page with the visit number.
- Staff Visits page: pending check-ins and today's visits, with confirm, correct and cancel actions (reasons recorded in the audit log); refreshes every 30 seconds.
- Migration `20261220000003_customer_portal.sql`: `customers.consent_at`, `visits.is_first_visit` decided at check-in, database rate limiting, transactional and idempotent `portal_check_in()`, staff visit functions, and reasons in the audit log.
- Rate limiting and a honeypot on public forms.
- Shared Zod schemas for customer and visit forms; India time-zone helpers.
- Tests: 25 new unit tests, 20 new database tests, an 11-step customer check-in browser test; shared test helpers.

### Changed
- Form fields show inline errors and hints; the admin navigation gains "Visits".

## [0.1.0] — 2026-12-20 — Phase 1: Project foundation

### Added
- Next.js 16 (App Router) + TypeScript + Tailwind CSS 4 project with The Pankh brand palette (ivory, warm beige, olive, charcoal, subtle gold) and typography (Cormorant Garamond + Inter).
- Supabase integration: per-request server client bound to the admin's session, a server-only secret-key client, and a session-refreshing `proxy.ts` that guards `/admin/*`.
- Validated environment variables (`lib/env.ts`) and `.env.example`.
- Database migrations:
  - `20261220000001_initial_schema.sql`: enum types and all 11 tables (`customers`, `family_members`, `customer_preferences`, `visits`, `offers`, `offer_redemptions`, `feedback`, `complaints`, `complaint_followups`, `admin_users`, `audit_logs`) with UUID keys, foreign keys, uniqueness rules, check constraints, indexes and `updated_at` triggers.
  - `20261220000002_security.sql`: Row Level Security on every table, Owner/Manager policies, MFA (AAL2) enforcement, no `anon` access, append-only audit log with triggers, and a guard that keeps at least one active Owner.
- Seed data: the five launch offers.
- Admin authentication: email + password sign in, sign out, TOTP two-step verification (set up and sign-in challenge), and rejection of accounts that are not active admins.
- Role-based access control: permission matrix for Owner and Manager (`lib/permissions`), and `requireAdmin()` / `requirePermission()` for pages and server actions.
- Admin shell (header, role badge, navigation) and a Phase 1 dashboard showing the signed-in admin's access.
- Security headers, `no-store` caching for admin pages, `noindex` for the admin area.
- HTTP-only, SameSite=Lax (Secure in production) admin session cookies.
- Requirements self-check table in DEVELOPMENT_STATUS.md.
- WORK_SUMMARY.md: plain-language summary of everything built in Phase 1.
- Tests: 13 unit tests, 47 database integration tests, 10-step browser end-to-end test.

### Notes
- Code is in the `the-pankh-crm/` folder of `girraj-aq/girraj-aq` (currently public; must be made private before launch).
