/**
 * End-to-end test: customer QR check-in (new and returning customers) on a
 * phone, and staff confirming / cancelling visits. Runs against the built app
 * and a LOCAL Supabase stack, like admin-auth.e2e.mjs.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, devices } from "playwright";
import {
  admin,
  APP_URL,
  createRunner,
  createUser,
  login,
  PUBLISHABLE_KEY,
  randomIp,
  randomMobile,
  SUPABASE_URL,
} from "./helpers.mjs";

const { step, finish } = createRunner();
const run = randomUUID().slice(0, 8);
const password = `E2e-${randomUUID()}-Aa1`;
const staff = { email: `e2e-staff-${run}@example.test`, name: "E2E Staff", role: "manager" };
const mobile = randomMobile();
const customerName = `Meera Test ${run.replace(/\d/g, "")}`.trim();
const createdMobiles = [mobile];

staff.id = await createUser({ email: staff.email, password, name: staff.name, role: staff.role });

const browser = await chromium.launch();
// Each run gets its own client IP so rate-limit buckets never carry over.
const phone = await browser.newContext({ ...devices["Pixel 7"], extraHTTPHeaders: { "x-forwarded-for": randomIp() } });
const page = await phone.newPage();
const desk = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const staffPage = await desk.newPage();

async function startCheckIn(number) {
  await page.goto(`${APP_URL}/check-in`);
  await page.getByLabel("Mobile number").fill(number);
  await page.getByRole("button", { name: "Continue" }).click();
}

/** Reward step: choose "No reward this time" and finish (rewards are covered by rewards.e2e.mjs). */
async function finishWithoutReward() {
  await page.getByRole("heading", { name: "Choose your reward" }).waitFor();
  await page.getByLabel("No reward this time").check();
  await page.getByRole("button", { name: "Complete check-in" }).click();
}

async function visitsFor(number) {
  const { data, error } = await admin
    .from("visits")
    .select("id, visit_ref, status, party_size, is_first_visit, confirmed_by, cancellation_reason, customers!inner(mobile)")
    .eq("customers.mobile", number)
    .order("visit_number");
  if (error) throw error;
  return data;
}

console.log("Customer check-in e2e");

try {
  let firstRef;

  await step("public API key cannot call the check-in or rate-limit functions", async () => {
    for (const [fn, body] of [
      ["portal_check_in", { p_submission_key: randomUUID(), p_mobile: "9999999999", p_party_size: 2 }],
      ["portal_rate_limit", { p_bucket: "x", p_limit: 1, p_window_seconds: 60 }],
    ]) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: PUBLISHABLE_KEY, Authorization: `Bearer ${PUBLISHABLE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.ok(res.status === 401 || res.status === 403 || res.status === 404, `${fn}: ${res.status}`);
    }
  });

  await step("welcome page leads to check-in", async () => {
    await page.goto(APP_URL);
    await page.getByRole("link", { name: "Check in" }).click();
    await page.waitForURL(`${APP_URL}/check-in`);
    await page.getByLabel("Mobile number").waitFor();
  });

  await step("an invalid mobile number is rejected", async () => {
    await page.getByLabel("Mobile number").fill("12345");
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByText("Enter a valid 10-digit mobile number").waitFor();
  });

  await step("new customer registers with family and preferences", async () => {
    await startCheckIn(`+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}`);
    await page.getByRole("heading", { name: "Welcome to The Pankh" }).waitFor();
    await page.getByLabel("Full name").fill(customerName);
    await page.getByLabel("Guests today").fill("3");
    await page.getByLabel("Family members").fill("4");
    await page.getByLabel("Birthday (optional)").fill("1991-06-15");
    await page.getByRole("button", { name: "Next" }).click();

    await page.getByRole("heading", { name: "Almost done" }).waitFor();
    await page.getByRole("button", { name: "+ Add family member" }).click();
    await page.getByLabel("Name").fill("Arjun Test");
    await page.getByLabel("Relation").selectOption("spouse");
    await page.getByRole("button", { name: "Desserts" }).click();
    await page.getByLabel("Seating preference").selectOption("garden");

    // Consent is required.
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByText("Please agree so we can save your details").waitFor();

    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Next" }).click();
    await finishWithoutReward();
    await page.waitForURL(/\/thank-you\?/);
    await page.getByRole("heading", { name: "Welcome to the family!" }).waitFor();
    firstRef = (await page.getByTestId("visit-ref").textContent()).trim();
    assert.match(firstRef, /^\d+$/);
  });

  await step("the database holds the profile, family, preferences and a pending first visit", async () => {
    const { data: c, error } = await admin
      .from("customers")
      .select("full_name, consent_at, family_members(name, relation), customer_preferences(favourite_food_categories, seating_preference)")
      .eq("mobile", mobile)
      .single();
    if (error) throw error;
    assert.equal(c.full_name, customerName);
    assert.ok(c.consent_at);
    assert.deepEqual(c.family_members, [{ name: "Arjun Test", relation: "spouse" }]);
    assert.deepEqual(c.customer_preferences.favourite_food_categories, ["desserts"]);
    const visits = await visitsFor(mobile);
    assert.equal(visits.length, 1);
    assert.equal(String(visits[0].visit_ref), firstRef);
    assert.equal(visits[0].status, "pending");
    assert.equal(visits[0].party_size, 3);
    assert.equal(visits[0].is_first_visit, true);
  });

  await step("checking in again while pending returns the same visit and shows no personal details", async () => {
    await startCheckIn(mobile);
    await page.getByRole("heading", { name: "Welcome back!" }).waitFor();
    const text = await page.locator("main").innerText();
    assert.ok(!text.includes(customerName), "the customer's name was shown to someone who only typed the number");
    await page.getByLabel("Number of guests today").fill("2");
    await page.getByRole("button", { name: "Next" }).click();
    await finishWithoutReward();
    await page.waitForURL(/\/thank-you\?/);
    await page.getByText("You are already checked in.").waitFor();
    assert.equal((await page.getByTestId("visit-ref").textContent()).trim(), firstRef);
    assert.equal((await visitsFor(mobile)).length, 1);
  });

  await step("staff see the pending visit and confirm it with a corrected party size", async () => {
    await login(staffPage, staff.email, password);
    await staffPage.waitForURL(`${APP_URL}/admin`);
    await staffPage.getByRole("link", { name: "Visits" }).click();
    const card = staffPage.getByTestId(`visit-${firstRef}`);
    await card.getByText(customerName).waitFor();
    await card.getByText("First visit").waitFor();
    await card.getByLabel("Guests").first().fill("4");
    await card.getByLabel("Note (optional)").fill("Table 7");
    await card.getByRole("button", { name: "Confirm visit" }).click();
    await staffPage.getByTestId(`visit-${firstRef}`).getByText("Confirmed by E2E Staff").waitFor();

    const [v] = await visitsFor(mobile);
    assert.equal(v.status, "confirmed");
    assert.equal(v.party_size, 4);
    assert.equal(v.confirmed_by, staff.id);
  });

  let secondRef;
  await step("returning customer checks in again with only the party size", async () => {
    await startCheckIn(mobile);
    await page.getByRole("heading", { name: "Welcome back!" }).waitFor();
    await page.getByLabel("Number of guests today").fill("5");
    await page.getByRole("button", { name: "Next" }).click();
    await finishWithoutReward();
    await page.waitForURL(/\/thank-you\?/);
    await page.getByRole("heading", { name: "Thank you!" }).waitFor();
    secondRef = (await page.getByTestId("visit-ref").textContent()).trim();
    assert.notEqual(secondRef, firstRef);
    const visits = await visitsFor(mobile);
    assert.equal(visits.length, 2);
    assert.equal(visits[1].is_first_visit, false);
  });

  await step("staff cancel a visit with a reason", async () => {
    await staffPage.reload();
    const card = staffPage.getByTestId(`visit-${secondRef}`);
    await card.getByText("Cancel visit").first().click();
    await card.getByLabel("Reason").last().fill("Guest left before ordering");
    await card.getByRole("button", { name: "Cancel visit" }).click();
    await staffPage.getByTestId(`visit-${secondRef}`).getByText("Cancelled: Guest left before ordering").waitFor();
    const visits = await visitsFor(mobile);
    assert.equal(visits[1].status, "cancelled");
  });

  await step("the Visits page is not available to signed-out visitors", async () => {
    const fresh = await browser.newContext();
    const p = await fresh.newPage();
    await p.goto(`${APP_URL}/admin/visits`);
    assert.equal(new URL(p.url()).pathname, "/admin/login");
    await fresh.close();
  });

  await step("too many mobile lookups from one address are blocked", async () => {
    const ctx = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": randomIp() } });
    const p = await ctx.newPage();
    await p.goto(`${APP_URL}/check-in`);
    let blocked = false;
    for (let i = 0; i < 35 && !blocked; i++) {
      await p.getByLabel("Mobile number").fill(randomMobile());
      await p.getByRole("button", { name: "Continue" }).click();
      const outcome = await Promise.race([
        p.getByText("Too many attempts").waitFor().then(() => "blocked"),
        p.getByRole("heading", { name: /Welcome/ }).waitFor().then(() => "ok"),
      ]);
      if (outcome === "blocked") blocked = true;
      else await p.getByRole("button", { name: "Use a different mobile number" }).click();
    }
    await ctx.close();
    assert.ok(blocked, "rate limit never triggered");
  });
} finally {
  await browser.close();
  for (const m of createdMobiles) {
    const { error } = await admin.from("customers").delete().eq("mobile", m);
    if (error) console.log(`  (cleanup) could not remove test customer: ${error.message}`);
  }
  const { error } = await admin.auth.admin.deleteUser(staff.id);
  if (error) console.log(`  (cleanup) could not remove staff user: ${error.message}`);
}

finish();
