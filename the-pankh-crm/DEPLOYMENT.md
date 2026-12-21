# Put The Pankh CRM online (free test setup)

This guide gives you a **public URL** for testing, using two free services:

| What | Service | Free plan |
|---|---|---|
| Database + staff logins | [Supabase](https://supabase.com) | Free plan (500 MB database) |
| Website | [Vercel](https://vercel.com) | Hobby plan |

Time needed: about 15 minutes. You need a GitHub login (the code is in `girraj-aq/girraj-aq`).

> **Before real customers use it**, read "Limits of the free setup" at the end.

---

## Part A: the database (Supabase)

### A1. Create the project
1. Go to https://supabase.com and sign in (for example **Continue with GitHub**).
2. Click **New project**:
   - **Name:** `the-pankh-crm`
   - **Database password:** click **Generate a password** and save it somewhere safe.
   - **Region:** **South Asia (Mumbai)**, the closest to Jaipur.
3. Click **Create new project** and wait 1–2 minutes until it is ready.

### A2. Create the tables (one paste)
1. Left menu → **SQL Editor** → **New query**.
2. Open [`supabase/deploy/full-setup.sql`](supabase/deploy/full-setup.sql) on GitHub, click **Copy raw file**, and paste it into the editor.
3. Click **Run**. You should see **Success. No rows returned**.
   - It creates all 11 tables, the security rules and the 5 offers.
   - Run it **only once**, on a new project. Running it again gives "already exists" errors and changes nothing.

### A3. Login settings for staff
1. Left menu → **Authentication** → **Sign In / Providers**:
   - Turn **off** "Allow new users to sign up". Only accounts you create can log in.
   - Under **Email**, set the minimum password length to **12** and save.
2. **Authentication** → **Multi-Factor** (or **MFA**): make sure **TOTP (App Authenticator)** is enabled.

### A4. Create the Owner login
1. **Authentication** → **Users** → **Add user** → **Create new user**:
   - Email and a strong password (12+ characters, with upper case, lower case and a digit).
   - Tick **Auto Confirm User**.
2. **SQL Editor** → **New query**, paste this, **change the email and name**, then **Run**:

   ```sql
   insert into public.admin_users (id, email, full_name, role)
   select id, lower(email), 'Owner Name', 'owner'
   from auth.users where email = 'owner@example.com';
   ```
   It should say **Success. 1 row affected**. For a Manager, repeat both steps with `'manager'`.

### A5. Copy the three keys
**Project Settings** (gear icon) → **API Keys** (and **Data API** for the URL). Copy:
- **Project URL**: `https://xxxx.supabase.co`
- **Publishable key**: starts with `sb_publishable_`
- **Secret key**: starts with `sb_secret_`. Keep it private and never share it in chat or email.

---

## Part B: the website (Vercel)

### B1. Import the project
1. Go to https://vercel.com → **Sign Up** → **Continue with GitHub**.
2. **Add New…** → **Project** → find **girraj-aq/girraj-aq** → **Import**.
   - If it is not listed, click **Adjust GitHub App Permissions** and allow the repository.
3. On the configure screen:
   - **Root Directory:** click **Edit** and choose **`the-pankh-crm`**.
   - **Framework Preset:** Next.js (detected automatically).
   - **Environment Variables:** add these four:

     | Name | Value |
     |---|---|
     | `NEXT_PUBLIC_SUPABASE_URL` | Project URL from A5 |
     | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key from A5 |
     | `SUPABASE_SECRET_KEY` | Secret key from A5 |
     | `NEXT_PUBLIC_SITE_URL` | leave as `https://example.com` for now (fixed in B3) |
4. Click **Deploy**. **The first deployment will fail.** That is expected: it builds the `main` branch, and the CRM code is not on `main` yet.

### B2. Point Vercel at the CRM branch
1. In the Vercel project: **Settings** → **Environments** → **Production** → **Branch Tracking**. Set the branch to **`claude/magical-cannon-wc57hs`** and save.
2. **Deployments** → **Create Deployment** (or the **⋯** menu → **Redeploy**). Choose branch `claude/magical-cannon-wc57hs` and deploy.
3. After about 2 minutes you get your URL, for example **`https://the-pankh-crm.vercel.app`**.

(Alternative: merge the branch into `main` with a pull request. Then Vercel follows `main` and step B2 is not needed.)

### B3. Finish
1. **Settings** → **Environment Variables**: set `NEXT_PUBLIC_SITE_URL` to your Vercel URL, then **Redeploy**.
2. In Supabase: **Authentication** → **URL Configuration** → **Site URL** = your Vercel URL → **Save**.

---

## Part C: try it

| Who | Open | What to check |
|---|---|---|
| Customer (use your phone) | `https://<your-url>/` | Check in: mobile number → details → reward → visit number → "Give feedback" |
| Staff | `https://<your-url>/admin` | Log in as the Owner from A4 → **Visits** → confirm the check-in → **Rewards** → redeem → **Complaints** / **Feedback** |
| Security | `https://<your-url>/admin/security` | Turn on two-step verification for the Owner (recommended) |

Every push to the branch redeploys automatically.

---

## Limits of the free setup

- **Supabase free projects pause after 7 days without use.** Open the Supabase dashboard and click **Restore** to wake it. Free projects have **no automatic backups**. A paid plan (or the backup procedure planned for Phase 6) is needed before real launch.
- **Vercel Hobby is for personal, non-commercial use.** It is fine for testing. For the restaurant's live system, use Vercel **Pro** or another Next.js host.
- **The GitHub repository is public.** Make it private before entering real customer data. Vercel keeps working: it already has access through its GitHub app.
- Use **test data** (your own number, made-up names) until Phase 6 (testing and launch) is complete.
