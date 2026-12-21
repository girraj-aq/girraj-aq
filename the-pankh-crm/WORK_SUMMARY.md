# The Pankh CRM: Work Summary

_What has been built so far, how it was checked, and what comes next._
_Date: 21 December 2026 · Version 0.4.0 · Phases 1–4 of 6 complete_

---

## 1. Where things stand

| Phase | What it covers | Status |
|---|---|---|
| **1. Project foundation** | Project setup, database, security, admin login, Owner/Manager roles | ✅ **Complete and tested** |
| **2. Customer portal** | QR welcome page, mobile number entry, registration, family details, returning-customer flow, visit creation, staff confirmation | ✅ **Complete and tested** |
| **3. Reward system** | Offers management, reward selection, redemption, duplicate prevention | ✅ **Complete and tested** |
| **4. Feedback & complaints** | First-visit feedback, complaints, follow-ups on later visits | ✅ **Complete and tested** |
| 5. Admin dashboard | Statistics, customer database, visit history, birthday calendar, reports, CSV/Excel export, admin users, settings | Next |
| 6. Testing & launch | Full testing, backups, production deployment, QR code | Not started |

The master plan says to build one phase at a time and test each phase before starting the next. That is why Phases 5–6 are not built yet.

---

## 2. What was built in Phase 4: Feedback and complaints

### 2.1 What the customer sees
- After checking in, the thank-you page has a **"Give feedback"** button. Feedback opens once staff have confirmed the visit at the table, and stays open for 48 hours.
- **First visit:**
  - overall rating (required) and "What did you like most?"
  - optional star ratings for food quality, food taste, ambience, interior and decoration, staff behaviour, service speed, cleanliness, seating, and garden/outdoor area
  - "What could we improve?" choices and suggestions
  - an optional **complaint** with its category and details
- **Later visits:** the registration form is never shown again.
  - If the customer complained before, they see each earlier complaint by its category and date (for example "Service speed · reported 21 Dec 2026") and answer **Yes, it has improved / Improved partially / No improvement**, with an optional comment.
  - They can also give a rating, a suggestion or a new complaint.

### 2.2 What the staff see
- **Complaints page:** lists complaints by status (Open & in progress, Resolved, Closed, All) and by category, with the customer, visit, assigned staff and the customer's latest answer.
- **One complaint:**
  - what the customer said
  - the **improvement history** (every "has it improved?" answer, with its visit and comment)
  - a form to change the **status**, **assign** a staff member, and write **internal notes** and **resolution details** (required before marking it resolved)
- **The Owner** also sees the **complete change history**: who changed what, when, and why.
- If a customer answers **"No improvement"** on a complaint staff marked resolved, it is **reopened automatically**.
- **Feedback page:** 30-day average ratings (overall and per question), the most requested improvements, and the latest feedback with low ratings highlighted.

### 2.3 Privacy: how this stays safe
The plan asks to show customers their earlier complaints, but a mobile number alone must never reveal anything. So:
- Feedback works **only on the phone that did the check-in**. It gets a secret in a protected cookie, and the database stores only a scrambled (hashed) copy.
- It opens **only after staff confirm the visit** at the table.
- Earlier complaints are shown by **category and date only**, never the text.
- Someone who types another person's number on their own phone gets no feedback page at all (tested).

### 2.4 Phase 4 tests
| Test | Result |
|---|---|
| Unit tests (now 62) | ✅ all passed |
| Database tests (now 114, including 16 new feedback/complaint tests) | ✅ all passed on two PostgreSQL versions |
| New browser test: feedback, 10 steps (check-in → waits for staff → other phones see nothing → first-visit feedback with a complaint → staff resolve it → next visit "No improvement" → complaint reopened → Owner sees history) | ✅ 10 / 10 |
| Earlier browser tests re-run: login (10), check-in (11), rewards (14) | ✅ 35 / 35 |
| Build, type check, code style check | ✅ clean |
| Screens checked on an Android phone size and on desktop | ✅ |

---

## 3. What was built in Phase 3: Reward system

### 3.1 What the customer sees
- After their details (new customers) or the number of guests (returning customers), a **"Choose your reward"** screen lists every active offer.
- Each offer shows:
  - what it is
  - the **minimum bill** (if any)
  - **when it must be used** (for example "on the day of your visit")
  - the end date (if any)
  - the **full terms and conditions**
- The customer picks **one** offer, or **"No reward this time"**. They must make a choice.
- The **birthday / anniversary decoration** can only be chosen when a registered birthday or anniversary is within 3 days of the visit (the Owner can change the number of days). For new customers it is greyed out with the reason.
- The **thank-you page** shows the chosen reward under the visit number.

### 3.2 What the staff see
- **Visits page:** every visit shows its reward and status. Staff can **add or change** the reward (with a reason), for example when the guest changes their mind at the table.
- **Rewards page** (new), the redemption desk:
  - **Ready to redeem**: visits confirmed, reward waiting to be applied.
  - **Waiting for visit confirmation**: chosen at check-in, visit not yet confirmed.
  - **Today's history**: redeemed, cancelled or expired today.
  - **Find by visit number**: type the number the guest shows on their phone.
  - **Redeem**: enter the bill amount. If it is below the offer's minimum, the system refuses. The staff member's name, the time and the bill are saved.
  - **Cancel** or **change** a reward, with a reason.
  - For birthday/anniversary offers, the card shows the registered day and month so staff can check.
- **Offers page** (new):
  - The **Owner** can **create, edit, disable/enable and delete** offers. Each offer has its own settings: title, description, terms, minimum bill, start/end dates, how many days the guest has to use it, the birthday/anniversary rule, display order, and active or not.
  - **Managers can only view** offers.
  - An offer that has already been used cannot be deleted (so history stays correct), but it can be disabled.

### 3.3 Reward statuses
| Status | Meaning |
|---|---|
| **Selected** | Chosen by the customer at check-in; the visit is not yet confirmed |
| **Pending** (shown as "Ready to redeem") | Staff confirmed the visit; the reward can be redeemed until the end of its last valid day |
| **Redeemed** | Applied to the bill by staff (staff name, time and bill saved) |
| **Cancelled** | Cancelled by staff with a reason, or because the visit was cancelled |
| **Expired** | Not redeemed in time |

### 3.4 Protection built in
- **The customer can never mark a reward as redeemed.** The customer side can only *choose* a reward. Redeeming needs a signed-in staff member, and the database itself refuses everyone else, including someone who tries to call it directly over the internet.
- **One reward per visit**, enforced by the database.
- **A reward can be redeemed only once.** Even if two staff members press "Redeem" at the same moment, only one succeeds (tested).
- **The check-in and the reward are saved together** in one database transaction. If the chosen offer was disabled a moment earlier, nothing is saved and the customer simply picks again.
- **Not before confirmation:** a reward can only be redeemed after staff confirm the visit. If the visit is cancelled, the reward is cancelled too. A visit whose reward was already redeemed cannot be cancelled.
- Every change (redeem, cancel, change, expire) is recorded in the audit log with who did it and why.

### 3.5 Phase 3 tests
| Test | Result |
|---|---|
| Unit tests (now 52) | ✅ all passed |
| Database tests (now 98, including 31 new reward tests) | ✅ all passed on two PostgreSQL versions |
| New browser test: rewards, 14 steps (Owner edits an offer → customer picks a reward on a phone → staff confirm and redeem → double redemption refused → Manager read-only → Owner creates, disables and deletes an offer) | ✅ 14 / 14 |
| Earlier browser tests re-run: check-in (11) and admin login (10) | ✅ 21 / 21 |
| Build, type check, code style check | ✅ clean |
| Screens checked on an Android phone size and on desktop | ✅ |

---

## 4. What was built in Phase 2: Customer portal

### 4.1 What the customer sees (on their phone, after scanning the QR code)
1. **Welcome page:** The Pankh brand and a **Check in** button.
2. **Mobile number:** typed in any common format (`98765 43210`, `+91 98765 43210`, `098765…`).
3. **New customer**, 2 short steps:
   - *Step 1:* full name, guests today, number of family members, and (optional) birthday and anniversary.
   - *Step 2 (all optional):* family members (name, relation, birthday), dining preference, seating preference and favourite food. Then they tick the consent box: "I agree that The Pankh may store these details…".
4. **Returning customer:** "Welcome back!" and only *"How many guests today?"*. They don't fill the registration form again.
5. **Thank-you page:** a large **visit number** to show the staff.

### 4.2 What the staff see (Admin → **Visits**)
- A list of check-ins **waiting for confirmation**: customer name, mobile, guests, time, and a "First visit" or "Check-in #n" badge.
- **Confirm visit:** the guest count can be corrected and a note (e.g. "Table 7") added.
- **Correct visit:** change the guest count or the time; a reason is required.
- **Cancel visit:** a reason is required (e.g. "Customer not present").
- Today's confirmed and cancelled visits, with who confirmed them.
- The page refreshes itself every 30 seconds.

Every confirm, correction and cancellation is saved in the audit log with the staff member's name and reason.

### 4.3 Protection built in
| Risk | Protection |
|---|---|
| Someone types another person's number | They see only "Welcome back". **No name or details are ever shown**, and they **cannot change** that customer's profile. The visit still needs staff confirmation. |
| Same mobile registered twice | Impossible: the database allows one customer per number, and check-ins for the same number are handled one at a time. |
| Customer taps "Check in" twice, or the network retries | The same visit is returned; no duplicate is created. A customer can have only one visit waiting at a time. |
| Customer back-dates a visit | The visit time is set automatically; only staff can correct it. |
| Bots or someone guessing numbers | Rate limits (30 number lookups per 10 minutes per device or network; 10 check-ins per 10 minutes, and 5 per hour per mobile number) plus a hidden bot trap. |
| Half-saved data | Profile, family, preferences and visit are saved together in one database transaction: all or nothing. |
| Privacy | Consent is recorded with a date. Rate-limit records store only scrambled (hashed) values, never raw numbers or IP addresses. |

### 4.4 Phase 2 tests
| Test | Result |
|---|---|
| Unit tests (mobile formats, names including Hindi, dates, party size, family, consent, staff forms, India time) | **38 / 38 passed** (all phases) |
| Database tests (registration, duplicates, pending rule, profile protection, consent, who may call, rate limits, confirm / correct / cancel, audit reasons) | **67 / 67 passed** on PostgreSQL 16 and Supabase PostgreSQL 17 (all phases) |
| Browser test on an Android phone + staff desktop (11 steps): welcome → new registration → database check → repeat check-in shows no details and no duplicate → staff confirm → returning check-in → staff cancel → Visits page blocked when signed out → rate limit triggers | **11 / 11 passed** |
| Phase 1 browser test re-run | **10 / 10 passed** |

---

## 5. What was built in Phase 1

### 5.1 The application
- A **Next.js 16** project (App Router) using **TypeScript** and **Tailwind CSS**, connected to **Supabase**.
- **Brand design:** ivory background, warm beige, olive green, dark charcoal and subtle gold. Headings use the elegant Cormorant Garamond font and body text uses Inter. Every page is mobile-first.
- **Customer welcome page** (`/`): a branded page (extended into the full check-in in Phase 2).
- **Admin area** (`/admin`):
  - **Staff sign in:** email and password.
  - **Two-step verification:** admins can link an authenticator app (Google or Microsoft Authenticator). After that, every sign-in also asks for the 6-digit code.
  - **Dashboard:** shows who is signed in, their role (Owner or Manager), and exactly what they are allowed to do.
  - **Account security page:** for turning on two-step verification.
  - **Sign out.**

### 5.2 Owner and Manager roles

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

### 5.3 The database (Supabase PostgreSQL)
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

### 5.4 Security
| Requirement from the plan | What was done |
|---|---|
| No public access to customer data | The public website key has **zero** access to every table. This was tested by calling the database API directly: every request was refused. |
| Row Level Security | Turned on for all 11 tables. |
| Role-based access on server and database | Checked in the app and again in the database (see 3.2). |
| Protect all admin routes | Every `/admin` page checks the sign-in before loading. Signed-out visitors are sent to the login page. |
| Validate all server requests | Every form is checked with Zod on the server. |
| Secure admin sessions | Login cookies are HTTP-only, so page scripts cannot steal them. They are sent only over HTTPS in production, and admin pages are never cached. |
| Multi-factor authentication | Authenticator-app two-step verification. Once an admin turns it on, the **database itself** refuses that admin's password-only session. |
| Audit logs | Every add, change or delete is recorded automatically. The log cannot be edited or deleted, and only the Owner can read it. |
| Secrets | Kept only in environment variables. `.env` files are never committed. `.env.example` has no real values. The secret key can only be used by server code; the build fails if browser code tries to import it. |
| Mobile number is not a login | Knowing a mobile number gives access to nothing. From Phase 2, returning visits must be confirmed by staff. |
| Extra protection | Security headers on every page (blocks clickjacking and content sniffing, forces HTTPS). Admin pages are hidden from search engines. |

---

## 6. How Phase 1 was tested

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

## 7. Requirements checklist (Phases 1–4)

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
- ✅ Customer portal: welcome, mobile entry, registration, family details, returning-customer visit, thank-you
- ✅ Unique Visit ID; returning customers are never registered twice
- ✅ Visit creation in a database transaction; duplicate submissions prevented
- ✅ Staff confirm, cancel and correct visits, with audit records
- ✅ Rate limiting on public forms
- ✅ Mobile number never exposes customer information
- ✅ Five launch offers, each with its own settings; Owner manages, Manager views and redeems
- ✅ One reward per visit; reward selection in a database transaction
- ✅ Terms and conditions shown to customers
- ✅ Redemption linked to the Visit ID, with date, status and staff ID; duplicate redemption prevented
- ✅ Reward statuses: Selected, Pending, Redeemed, Cancelled, Expired
- ✅ The customer can never mark a reward redeemed
- ✅ Complete first-visit feedback (all questions in the plan, overall rating 1–5)
- ✅ Returning visits: earlier unresolved complaints shown with "has it improved?" (Yes / Partially / No)
- ✅ New suggestions and complaints on any visit
- ✅ Every follow-up linked to the original complaint and the current visit; duplicates prevented
- ✅ Complaint ID, customer, visit, category, description, assigned staff, internal notes, resolution, dates, status
- ✅ Complaint statuses Open / In progress / Resolved / Closed; complete history kept
- ✅ Manager updates complaint status; Owner sees all complaints and their history
- ⏳ Dashboard statistics, reports, CSV/Excel export, calendar: Phase 5
- ⏳ Backups, deployment, QR code: Phase 6
- ⚠️ **Restaurant logo:** please send the logo file. A text logo is used for now.
- ⚠️ **Private repository:** the code is currently in the **public** repository `girraj-aq/girraj-aq`, at the owner's request. Before any real customer data is used, make the repository private (GitHub → Settings → Danger Zone → Change visibility) or move the code to a private repository.

---

## 8. Files created

```
the-pankh-crm/
├── app/
│   ├── (customer)/                  welcome page, check-in flow, thank-you page, feedback page
│   ├── admin/login/                 staff sign-in page and form
│   ├── admin/mfa/                   two-step verification code page
│   └── admin/(protected)/           dashboard, visits, rewards, offers, feedback, complaints, account security (sign-in required)
├── components/                      check-in steps, reward picker, visit / reward / offer cards and forms, header, logo, form fields, buttons
├── lib/
│   ├── env.ts                       checks the configuration
│   ├── supabase/                    database connections and secure cookie settings
│   ├── auth/                        sign in/out, two-step verification, session checks
│   ├── permissions/                 Owner / Manager rules
│   ├── services/                    check-in, offers, rewards, feedback and rate limiting (server only)
│   ├── feedback/                    feedback questions, complaint categories and statuses
│   ├── rewards/                     reward statuses and the birthday/anniversary rule
│   ├── constants/                   form choices (relations, food, seating …)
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

## 9. How to run it

1. `npm install`
2. `npx supabase start` (needs Docker; creates the database with all tables and the five offers)
3. Copy `.env.example` to `.env.local` and fill in the values shown by `npx supabase status`.
4. Create the first Owner account (SQL in README, section 4).
5. `npm run dev`, then open http://localhost:3000 (customer check-in) or http://localhost:3000/admin (staff)

Full details are in [README.md](README.md).

---

## 10. What is needed from the restaurant

1. **Logo file** (PNG or SVG) for the website and the QR code.
2. **Offer details:** the real minimum bill, validity period and terms for each of the five offers. The Owner can now enter them directly on the **Offers** page, or send them and they will be filled in.
3. **Form choices:** confirm the lists for dining preference, seating areas and food categories. For example, if the restaurant is pure vegetarian, "Non-vegetarian" should be removed.
4. **Supabase account** (a cloud project) and a **hosting account** (for example Vercel), before going live in Phase 6.
5. **Private repository:** make the GitHub repository private before real customer data is entered.
