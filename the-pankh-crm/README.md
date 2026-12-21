# The Pankh CRM

Customer loyalty and feedback management system for **The Pankh Restaurant & Café, Jaipur**.

- **Customer portal**: a QR-based check-in website where customers choose a reward for their visit and give feedback (Phases 2–4).
- **Admin panel**: a staff dashboard behind a login, with Owner and Manager roles.

| | |
|---|---|
| Framework | Next.js 16 (App Router), TypeScript, Tailwind CSS 4 |
| Database / Auth | Supabase (PostgreSQL 17, Supabase Auth with TOTP MFA) |
| Validation | Zod |
| Tests | Vitest (unit + database integration), Playwright (end-to-end) |

Current status: **Phases 1 (foundation), 2 (customer portal), 3 (reward system) and 4 (feedback and complaints) are complete.** See [WORK_SUMMARY.md](WORK_SUMMARY.md) for a plain-language summary, [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) for the detailed self-check, and [CHANGELOG.md](CHANGELOG.md).

**Put it online for testing (free Supabase + Vercel):** see [DEPLOYMENT.md](DEPLOYMENT.md).

---

## Project structure

```
app/
  (customer)/              public customer portal
    page.tsx               welcome page (QR code target)
    check-in/              check-in flow + its server actions
    thank-you/             visit number for staff, link to feedback
    feedback/              first-visit feedback, complaint follow-ups (check-in phone only)
  admin/
    login/                 staff sign in
    mfa/                   second sign-in step for admins with an authenticator app
    (protected)/           everything here requires an active admin
      page.tsx             dashboard
      visits/              confirm / correct / cancel check-ins, add or change a visit's reward
      rewards/             redemption desk: redeem / cancel / change rewards, find by visit number
      offers/              offer list; Owner creates, edits, disables and deletes offers
      feedback/            feedback averages and latest responses
      complaints/          complaint list and detail: status, assignee, notes, resolution, history
      security/            turn on two-step verification
components/
  admin/  customer/  forms/  shared/
lib/
  env.ts                   validated environment variables
  supabase/                server client (session), admin client (secret key), proxy helper
  auth/                    session resolution, requireAdmin/requirePermission, server actions
  permissions/             Owner / Manager permission matrix
  validation/              Zod schemas (auth, customer, visit, reward, offer, feedback)
  services/                server-only business logic: check-in, offers, rewards, feedback, rate limiting
  rewards/                 reward statuses, occasion rule and labels (shared by portal and admin)
  feedback/                rating questions, complaint categories, statuses and labels
  admin/                   staff error messages
  constants/               form option lists
  format.ts                India time-zone display helpers
types/                     database row types
proxy.ts                   refreshes the session and guards /admin/* (Next.js 16 "proxy", formerly middleware)
supabase/
  config.jsonc             local Supabase stack settings
  migrations/              database schema, RLS and audit (applied in order)
  seed.sql                 the five launch offers
  deploy/full-setup.sql    all migrations + seed in one file, for the Supabase SQL Editor (`npm run db:bundle`)
tests/
  unit/                    permissions, validation, env
  integration/             migrations + constraints + RLS on a throw-away PostgreSQL database
  e2e/                     browser tests (admin auth, customer check-in, rewards, feedback) against local Supabase
```

---

## Running locally

### Requirements
- Node.js 20.9 or newer (22 recommended)
- Docker (for the local Supabase stack)

### 1. Install
```bash
npm install
```

### 2. Start a local Supabase stack
```bash
npx supabase start
```
This applies everything in `supabase/migrations/` and `supabase/seed.sql`. It prints the local API URL, publishable key and secret key.

### 3. Configure environment variables
```bash
cp .env.example .env.local
```
Fill in the values printed by `npx supabase status`. **Never commit `.env.local`.**

### 4. Create the first Owner
1. Create a user: in Supabase Studio (http://127.0.0.1:54323) → *Authentication → Users → Add user*, with email + password and *Auto confirm* ticked.
2. Make that user an Owner (SQL editor):
   ```sql
   insert into public.admin_users (id, email, full_name, role)
   select id, lower(email), 'Owner Name', 'owner'
   from auth.users where email = 'owner@example.com';
   ```
Further Managers can be added the same way with `role = 'manager'` until the Admin User Management page arrives in Phase 5.

### 5. Run the app
```bash
npm run dev           # http://localhost:3000  (admin: /admin)
```

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build / server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no emit |
| `npm test` | Unit tests (+ database tests if `TEST_DATABASE_URL` is set) |
| `npm run test:unit` | Unit tests only |
| `npm run test:integration` | Applies the migrations to a fresh, temporary database on `TEST_DATABASE_URL` and checks constraints, RLS, roles, MFA and audit. Skipped without that variable. |
| `npm run test:e2e` | All four browser tests against the running app (`npm run build && npm start`) and **local** Supabase. Refuses to run against a remote project. `test:e2e:auth` / `test:e2e:checkin` / `test:e2e:rewards` / `test:e2e:feedback` run one. Run `npx supabase db reset` between runs to clear the test Owner the last-owner guard keeps. |

Example for the database tests with the local Supabase Postgres server:
```bash
TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54322/postgres npm run test:integration
```
> The integration suite installs a small Supabase stand-in (`tests/integration/supabase-auth-stub.sql`) into its own temporary database, so point it at a plain PostgreSQL server *or* at the local Supabase server: it creates and drops its own database either way. Never point it at production.

---

## Security model

- **No database access from the browser.** The `anon` role has no privileges on any table, and no RLS policy targets it. Customer check-ins go through server actions that validate input, apply rate limits, and call a single transactional database function (`portal_check_in`) that only the server's secret key may run.
- **A mobile number is not a login.** The portal never shows a customer's details, never lets anyone edit a profile, and every visit stays *pending* until staff confirm it.
- **Rate limits** on public forms are stored in the database (they work across server instances). Client addresses and numbers are stored only as keyed one-way hashes. The client address comes from `x-forwarded-for` / `x-real-ip`; on a self-managed server, configure the reverse proxy to overwrite that header.
- **Row Level Security on all 11 tables.** Policies call `app_private.is_admin()` / `is_owner()`, which only return true for an *active* admin.
- **Owner vs Manager** is enforced twice: in the app (`lib/permissions`) and in the database (RLS). A Manager cannot create offers, create or promote admins, delete customers or read the audit log, even by calling the API directly.
- **Workflow tables** (visits, rewards, feedback, complaints, follow-ups) are read-only to admins at the table level. Confirming visits, redeeming rewards, saving feedback and updating complaints go through audited, transaction-safe database functions (Phases 2–4). That way a reward can never be marked redeemed by editing a row: only `admin_redeem_reward`, called by a signed-in active admin, can do it, once.
- **MFA.** Admins can turn on an authenticator app (TOTP) under *Account security*. Once it is on, the app asks for a code at every sign-in, *and* the database refuses that admin's session until the code is given (AAL2).
- **Audit log.** Every insert, update and delete on business tables is written to `audit_logs` with who did it, the old and new values, and which fields changed. It is append-only, even for the secret key, and only the Owner can read it.
- **At least one active Owner** must always exist; the database blocks removing or demoting the last one.
- **Secrets.** Only `SUPABASE_SECRET_KEY` is secret. It is read only in `lib/supabase/admin.ts`, which is marked `server-only`, so importing it from browser code fails the build.
- Admin responses are `Cache-Control: private, no-store` and `noindex`. Security headers (HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy) are set on every response.

### Production Supabase settings (set these in the dashboard)
- Authentication → Sign In / Providers: **disable "Allow new users to sign up"**. Admins are created by the Owner only.
- Authentication → Multi-Factor: **enable TOTP**.
- Authentication → Password: minimum length 12, require upper/lower case and digits.
- Database → Backups: enable daily backups (and Point-in-Time Recovery if the plan allows it). An independent backup procedure is documented in Phase 6.
- Keep the GitHub repository **private**.

If an admin loses their authenticator device, the Owner can remove the factor in Supabase Dashboard → Authentication → Users → (user) → MFA factors. The admin can then sign in with their password and set it up again.

---

## Deploying

Any Node.js host that supports Next.js 16 works. Set the variables from `.env.example` in the host's encrypted environment settings, and apply the migrations to the production project with `npx supabase link` then `npx supabase db push`. Full deployment, QR-code and backup instructions arrive in Phase 6.
