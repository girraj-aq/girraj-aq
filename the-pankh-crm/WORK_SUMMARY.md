# The Pankh CRM: Work Summary

_What has been built so far, how it was checked, and what comes next._
_Date: 20 December 2026 · Version 0.1.0 · Phase 1 of 6 complete_

---

## 1. Where things stand

| Phase | What it covers | Status |
|---|---|---|
| **1. Project foundation** | Project setup, database, security, admin login, Owner/Manager roles | ✅ **Complete and tested** |
| 2. Customer portal | QR welcome page, mobile number entry, registration, family details, returning-customer flow, visit creation | Next |
| 3. Reward system | Offers management, reward selection, redemption, duplicate prevention | Not started |
| 4. Feedback & complaints | First-visit feedback, complaints, follow-ups on later visits | Not started |
| 5. Admin dashboard | Statistics, customer database, visit history, birthday calendar, reports, CSV/Excel export, admin users, settings | Not started |
| 6. Testing & launch | Full testing, backups, production deployment, QR code | Not started |

The master plan says to build one phase at a time and test each phase before starting the next. That is why only Phase 1 is done.

---

## 2. What was built in Phase 1

### 2.1 The application
- A **Next.js 16** project (App Router) using **TypeScript** and **Tailwind CSS**, connected to **Supabase**.
- **Brand design:** ivory background, warm beige, olive green, dark charcoal and subtle gold. Headings use the elegant Cormorant Garamond font and body text uses Inter. Every page is mobile-first.
- **Customer welcome page** (`/`): a simple branded page. The real check-in flow is built in Phase 2.
- **Admin area** (`/admin`):
  - **Staff sign in:** email and password.
  - **Two-step verification:** admins can link an authenticator app (Google or Microsoft Authenticator). After that, every sign-in also asks for the 6-digit code.
  - **Dashboard:** shows who is signed in, their role (Owner or Manager), and exactly what they are allowed to do.
  - **Account security page:** for turning on two-step verification.
  - **Sign out.**

### 2.2 Owner and Manager roles

| Action | Owner | Manager |
|---|:-:|:-:|
| View dashboard | ✅ | ✅ |
| View and manage customers | ✅ | ✅ |
| Delete customers | ✅ | ❌ |
| View visits, confirm visits | ✅ | ✅ |
| View offers | ✅ | ✅ |
| Create, edit or delete offers | ✅ | ❌ |
| Redeem rewards | ✅ | ✅ |
| View and manage complaints | ✅ | ✅ |
| View reports | ✅ | ✅ |
| Export reports (customer phone numbers) | ✅ | ❌ |
| Manage staff / admin users | ✅ | ❌ |
| Change system settings | ✅ | ❌ |
| View audit log | ✅ | ❌ |

These rules are enforced **twice**: once in the application, and again inside the database. Even if someone bypassed the website and called the database directly, a Manager still could not create an Owner, change offers or read the audit log.

### 2.3 The database (Supabase PostgreSQL)
All **11 tables** from the plan were created:

| Table | Stores |
|---|---|
| `customers` | Name, mobile number (unique), birthday, anniversary, family member count |
| `family_members` | Names, relations and birthdays of family members |
| `customer_preferences` | Dining preference, favourite food categories, seating preference |
| `visits` | Every visit: visit number, date and time, party size, status, staff confirmation |
| `offers` | Rewards with minimum bill, validity, terms and on/off switch |
| `offer_redemptions` | Which reward was chosen on which visit, and who redeemed it and when |
| `feedback` | First-visit ratings (food, taste, ambience, staff, cleanliness …) and suggestions |
| `complaints` | Complaint ID, category, description, assigned staff, notes, resolution, status |
| `complaint_followups` | "Has the problem improved?" answers on later visits |
| `admin_users` | Staff accounts and their role |
| `audit_logs` | Automatic history of every change: who changed what and when |

**Rules the database enforces on its own,** so even a bug in the app cannot break them:
- A mobile number can only belong to one customer, and it must be a valid 10-digit Indian mobile number.
- Every visit gets a unique Visit ID and a visit number that is unique for that customer.
- A customer can have only one visit waiting for staff confirmation at a time.
- Submitting the same form twice cannot create two visits.
- **Only one reward per visit.**
- A reward cannot be marked "redeemed" without the staff member's ID and the time.
- Only one feedback per visit, and ratings must be 1 to 5.
- Only one follow-up per complaint per visit, and the same complaint category cannot be filed twice on one visit.
- A reward, feedback or complaint can never be attached to another customer's visit.
- There must always be at least one active Owner; the last Owner cannot be removed.

**The five launch offers are pre-loaded:**
1. Birthday / Anniversary Decoration
2. Complimentary Dessert
3. Complimentary Ice Cream
4. Flat 10% OFF
5. Complimentary Welcome Drink

> ⚠️ Their minimum bill, validity and terms are starting values. The Owner should review them before launch.

### 2.4 Security
| Requirement from the plan | What was done |
|---|---|
| No public access to customer data | The public website key has **zero** access to every table. This was tested by calling the database API directly: every request was refused. |
| Row Level Security | Turned on for all 11 tables. |
| Role-based access on server and database | Checked in the app and again in the database (see 2.2). |
| Protect all admin routes | Every `/admin` page checks the sign-in before loading. Signed-out visitors are sent to the login page. |
| Validate all server requests | Every form is checked with Zod on the server. |
| Secure admin sessions | Login cookies are HTTP-only, so page scripts cannot steal them. They are sent only over HTTPS in production, and admin pages are never cached. |
| Multi-factor authentication | Authenticator-app two-step verification. Once an admin turns it on, the **database itself** refuses that admin's password-only session. |
| Audit logs | Every add, change or delete is recorded automatically. The log cannot be edited or deleted, and only the Owner can read it. |
| Secrets | Kept only in environment variables. `.env` files are never committed. `.env.example` has no real values. The secret key can only be used by server code; the build fails if browser code tries to import it. |
| Mobile number is not a login | Knowing a mobile number gives access to nothing. From Phase 2, returning visits must be confirmed by staff. |
| Extra protection | Security headers on every page (blocks clickjacking and content sniffing, forces HTTPS). Admin pages are hidden from search engines. |

---

## 3. How it was tested

| Test | What it checks | Result |
|---|---|---|
| Unit tests | Owner/Manager permission rules, form validation, configuration checks | **13 / 13 passed** |
| Database tests | All tables exist, every duplicate rule, public access blocked, Manager limits, Owner powers, two-step check, audit log, last-Owner guard | **47 / 47 passed** on PostgreSQL 16 and on Supabase's PostgreSQL 17 |
| Real Supabase | Migrations applied by a real local Supabase stack, including a full reset | ✅ |
| Browser test (10 steps) | Public API blocked; signed-out redirect; wrong password; non-staff account refused; Manager sign-in and limits; session cookie cannot be read by scripts; Owner sets up two-step verification; code required at next sign-in (wrong code rejected, right code accepted); database refuses password-only session | **10 / 10 passed** |
| Build, type check, lint | Code quality | ✅ clean |
| Phone and desktop | Login and dashboard checked on an Android phone screen (Pixel 7) and on desktop | ✅ |

### Problem found and fixed during the self-check
Supabase's login cookies are readable by page JavaScript by default. That is a risk if a script were ever injected into the page. They are now **HTTP-only**, and a browser test makes sure they stay that way.

---

## 4. Requirements checklist (Phase 1)

✅ = done and tested · ⏳ = planned for a later phase · ⚠️ = needs the owner's action

- ✅ Next.js, TypeScript, Tailwind, Supabase PostgreSQL, Supabase Auth, Zod
- ✅ One simple project, no microservices
- ✅ All 11 database tables with keys, rules, indexes and migrations
- ✅ Owner and Manager permissions, on the server and in the database
- ✅ Admin login, logout, two-step verification
- ✅ Row Level Security, no public data access, audit logs
- ✅ Secrets in environment variables only, `.env.example` provided
- ✅ README, DEVELOPMENT_STATUS.md, CHANGELOG.md
- ✅ Mobile-first premium design in the brand palette
- ⏳ Customer portal pages: Phase 2
- ⏳ Database transactions for visit creation and reward selection: Phases 2–3
- ⏳ Rate limiting on public forms: Phase 2 (no public forms exist yet)
- ⏳ Dashboard statistics, reports, CSV/Excel export, calendar: Phase 5
- ⏳ Backups, deployment, QR code: Phase 6
- ⚠️ **Restaurant logo:** please send the logo file. A text logo is used for now.
- ⚠️ **Private repository:** the code is currently in the **public** repository `girraj-aq/girraj-aq`, at the owner's request. Before any real customer data is used, make the repository private (GitHub → Settings → Danger Zone → Change visibility) or move the code to a private repository.

---

## 5. Files created

```
the-pankh-crm/
├── app/
│   ├── (customer)/page.tsx          customer welcome page
│   ├── admin/login/                 staff sign-in page and form
│   ├── admin/mfa/                   two-step verification code page
│   └── admin/(protected)/           dashboard + account security (sign-in required)
├── components/                      header, brand logo, form fields, submit button
├── lib/
│   ├── env.ts                       checks the configuration
│   ├── supabase/                    database connections and secure cookie settings
│   ├── auth/                        sign in/out, two-step verification, session checks
│   ├── permissions/                 Owner / Manager rules
│   └── validation/                  form validation
├── proxy.ts                         protects every /admin address
├── supabase/
│   ├── migrations/                  the database structure and security rules
│   ├── seed.sql                     the five launch offers
│   └── config.jsonc                 local Supabase settings
├── tests/                           unit, database and browser tests
├── .env.example                     configuration template (no real secrets)
├── README.md                        installation and running instructions
├── DEVELOPMENT_STATUS.md            phase status and detailed self-check
├── CHANGELOG.md                     change history
└── WORK_SUMMARY.md                  this file
```

---

## 6. How to run it

1. `npm install`
2. `npx supabase start` (needs Docker; creates the database with all tables and the five offers)
3. Copy `.env.example` to `.env.local` and fill in the values shown by `npx supabase status`.
4. Create the first Owner account (SQL in README, section 4).
5. `npm run dev`, then open http://localhost:3000/admin

Full details are in [README.md](README.md).

---

## 7. What is needed from the restaurant

1. **Logo file** (PNG or SVG) for the website and the QR code.
2. **Offer details:** the real minimum bill, validity period and terms for each of the five offers.
3. **Supabase account** (a cloud project) and a **hosting account** (for example Vercel), before going live in Phase 6.
4. **Private repository:** make the GitHub repository private before real customer data is entered.
