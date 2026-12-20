/**
 * End-to-end test: admin authentication, MFA and data protection, against a
 * running app connected to a LOCAL Supabase stack (`npx supabase start`).
 *
 *   npm run build && npm start            # app on http://localhost:3000
 *   npm run test:e2e
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY and
 * SUPABASE_SECRET_KEY (from .env.local). Creates throw-away e2e-* users and
 * removes them afterwards. NEVER run against the production project.
 */
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

if (!SUPABASE_URL || !PUBLISHABLE_KEY || !SECRET_KEY) {
  console.error("Missing Supabase environment variables (see .env.example).");
  process.exit(1);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SUPABASE_URL)) {
  console.error("Refusing to run: the e2e test only runs against a local Supabase stack.");
  process.exit(1);
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function base32Decode(input) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const ch of input.replace(/=+$/, "").toUpperCase()) {
    bits += alphabet.indexOf(ch).toString(2).padStart(5, "0");
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

function totp(secret, step = Math.floor(Date.now() / 1000 / 30)) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

async function waitForNextTotpStep() {
  const msLeft = 30_000 - (Date.now() % 30_000);
  await new Promise((r) => setTimeout(r, msLeft + 500));
}

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  ✓ ${name}`);
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`  ✗ ${name}\n    ${error.message.split("\n").join("\n    ")}`);
  }
}

const admin = createClient(SUPABASE_URL, SECRET_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const run = randomUUID().slice(0, 8);
const password = `E2e-${randomUUID()}-Aa1`;
const users = {
  owner: { email: `e2e-owner-${run}@example.test`, name: "E2E Owner", role: "owner" },
  manager: { email: `e2e-manager-${run}@example.test`, name: "E2E Manager", role: "manager" },
  outsider: { email: `e2e-outsider-${run}@example.test`, name: "E2E Outsider", role: null },
};

async function login(page, email, pass = password) {
  await page.goto(`${APP_URL}/admin/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(pass);
  await page.getByRole("button", { name: "Sign in" }).click();
}

// ---------------------------------------------------------------------------
// setup
// ---------------------------------------------------------------------------
for (const u of Object.values(users)) {
  const { data, error } = await admin.auth.admin.createUser({ email: u.email, password, email_confirm: true });
  if (error) throw error;
  u.id = data.user.id;
  if (u.role) {
    const { error: insertError } = await admin
      .from("admin_users")
      .insert({ id: u.id, email: u.email, full_name: u.name, role: u.role });
    if (insertError) throw insertError;
  }
}

const browser = await chromium.launch();
const context = await browser.newContext();
const page = await context.newPage();

console.log("Admin auth e2e");

try {
  await step("public API key cannot read customer or offer tables", async () => {
    for (const table of ["customers", "offers", "admin_users", "visits", "audit_logs"]) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*`, {
        headers: { apikey: PUBLISHABLE_KEY, Authorization: `Bearer ${PUBLISHABLE_KEY}` },
      });
      assert.notEqual(res.status, 200, `${table} returned 200: ${await res.text()}`);
    }
  });

  await step("public API key cannot insert a customer", async () => {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/customers`, {
      method: "POST",
      headers: { apikey: PUBLISHABLE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ full_name: "Hacker", mobile: "9999999999" }),
    });
    assert.ok(res.status >= 400, `status ${res.status}`);
  });

  await step("signed-out visitor is redirected from /admin to the login page", async () => {
    await page.goto(`${APP_URL}/admin`);
    assert.equal(new URL(page.url()).pathname, "/admin/login");
  });

  await step("wrong password shows a generic error", async () => {
    await login(page, users.manager.email, "Wrong-password-123");
    await page.getByText("Invalid email or password.").waitFor();
  });

  await step("a non-admin account is refused", async () => {
    await login(page, users.outsider.email);
    await page.getByText("This account does not have admin access.").waitFor();
    await page.goto(`${APP_URL}/admin`);
    assert.equal(new URL(page.url()).pathname, "/admin/login");
  });

  await step("manager signs in and sees manager permissions only", async () => {
    await login(page, users.manager.email);
    await page.getByRole("heading", { name: "Welcome, E2E Manager" }).waitFor();
    const perms = await page.locator("li.font-mono").allTextContents();
    assert.ok(perms.includes("rewards.redeem"));
    assert.ok(!perms.includes("offers.manage"));
    assert.ok(!perms.includes("admins.manage"));
    // Session cookie must be HTTP-only: invisible to page scripts.
    const authCookies = (await context.cookies()).filter((c) => c.name.includes("auth-token"));
    assert.ok(authCookies.length > 0, "no auth cookie set");
    assert.ok(authCookies.every((c) => c.httpOnly && c.sameSite === "Lax"), JSON.stringify(authCookies));
    assert.ok(!(await page.evaluate(() => document.cookie)).includes("auth-token"), "session readable from JS");
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(`${APP_URL}/admin/login`);
  });

  await step("manager session can read offers but not create them (RLS)", async () => {
    const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false } });
    await client.auth.signInWithPassword({ email: users.manager.email, password });
    const { data: offers } = await client.from("offers").select("code");
    assert.equal(offers.length >= 5, true, `offers: ${JSON.stringify(offers)}`);
    const { error } = await client.from("offers").insert({ code: `E2E_${run.toUpperCase()}`, title: "Nope" });
    assert.ok(error, "manager was able to create an offer");
    const { data: promoted } = await client
      .from("admin_users")
      .update({ role: "owner" })
      .eq("id", users.manager.id)
      .select();
    assert.equal(promoted.length, 0, "manager promoted themselves");
  });

  let secret;
  await step("owner signs in and turns on two-step verification", async () => {
    await login(page, users.owner.email);
    await page.getByRole("heading", { name: "Welcome, E2E Owner" }).waitFor();
    const perms = await page.locator("li.font-mono").allTextContents();
    assert.ok(perms.includes("admins.manage"));
    await page.goto(`${APP_URL}/admin/security`);
    await page.getByRole("button", { name: "Set up authenticator app" }).click();
    secret = (await page.locator("span.font-mono").textContent()).trim();
    await page.getByLabel("Verification code").fill(totp(secret));
    await page.getByRole("button", { name: "Turn on two-step verification" }).click();
    // After verification the session is AAL2 and the page re-renders as "On".
    await page.getByText(/Two-step verification is now on|On\. You will be asked for a code/).first().waitFor();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(`${APP_URL}/admin/login`);
  });

  await step("owner with MFA must enter a code before reaching the dashboard", async () => {
    await login(page, users.owner.email);
    await page.waitForURL(`${APP_URL}/admin/mfa`);
    await page.goto(`${APP_URL}/admin`);
    assert.equal(new URL(page.url()).pathname, "/admin/mfa");
    await page.getByLabel("Verification code").fill("000000");
    await page.getByRole("button", { name: "Verify" }).click();
    await page.getByText("That code is not valid.").waitFor();
    await waitForNextTotpStep();
    await page.getByLabel("Verification code").fill(totp(secret));
    await page.getByRole("button", { name: "Verify" }).click();
    await page.getByRole("heading", { name: "Welcome, E2E Owner" }).waitFor();
    await page.goto(`${APP_URL}/admin/security`);
    await page.getByText("On. You will be asked for a code").waitFor();
  });

  await step("database refuses an MFA owner's password-only (AAL1) session", async () => {
    const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false } });
    await client.auth.signInWithPassword({ email: users.owner.email, password });
    const { data } = await client.from("offers").select("code");
    assert.equal(data.length, 0, "AAL1 session could read offers");
  });
} finally {
  await browser.close();
  // cleanup: managers / outsider first; the owner last (may be the only owner)
  for (const key of ["manager", "outsider", "owner"]) {
    const { error } = await admin.auth.admin.deleteUser(users[key].id);
    if (error) {
      console.log(
        key === "owner"
          ? "  (cleanup) kept the e2e owner: it is the only active owner. Run `npx supabase db reset` to clear."
          : `  (cleanup) could not remove ${key}: ${error.message}`,
      );
    }
  }
}

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
