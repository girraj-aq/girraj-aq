/**
 * End-to-end test: the reward system. A customer chooses a reward at check-in
 * on a phone; staff confirm the visit and redeem it on the Rewards page; the
 * Owner manages offers; a Manager can only view them. Runs against the built
 * app and a LOCAL Supabase stack, like the other e2e tests.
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
const owner = { email: `e2e-owner-${run}@example.test`, name: "E2E Owner", role: "owner" };
const manager = { email: `e2e-manager-${run}@example.test`, name: "E2E Manager", role: "manager" };
const mobile = randomMobile();
const createdMobiles = [mobile];
const offerCode = `E2E_${run.toUpperCase().replace(/[^A-Z0-9]/g, "")}`;

owner.id = await createUser({ email: owner.email, password, name: owner.name, role: owner.role });
manager.id = await createUser({ email: manager.email, password, name: manager.name, role: manager.role });

const { data: dessert } = await admin.from("offers").select("id, min_bill_amount").eq("code", "DESSERT").single();

const browser = await chromium.launch();
const phone = await browser.newContext({ ...devices["Pixel 7"], extraHTTPHeaders: { "x-forwarded-for": randomIp() } });
const page = await phone.newPage();
const ownerPage = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const managerPage = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();

async function rewardForVisitRef(ref) {
  const { data, error } = await admin
    .from("offer_redemptions")
    .select("status, bill_amount, redeemed_by, redeemed_at, expires_at, offers(code), visits!offer_redemptions_visit_fk!inner(visit_ref)")
    .eq("visits.visit_ref", ref)
    .maybeSingle();
  if (error) throw error;
  return data;
}

console.log("Rewards e2e");

try {
  let visitRef;

  await step("public API key cannot list offers or redeem rewards", async () => {
    for (const [fn, body] of [
      ["portal_active_offers", {}],
      ["admin_redeem_reward", { p_redemption_id: randomUUID(), p_bill_amount: 100 }],
      ["admin_expire_rewards", {}],
    ]) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: PUBLISHABLE_KEY, Authorization: `Bearer ${PUBLISHABLE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.ok([401, 403, 404].includes(res.status), `${fn}: ${res.status}`);
    }
    const res = await fetch(`${SUPABASE_URL}/rest/v1/offer_redemptions?select=*`, {
      headers: { apikey: PUBLISHABLE_KEY, Authorization: `Bearer ${PUBLISHABLE_KEY}` },
    });
    assert.ok([401, 403].includes(res.status), `offer_redemptions: ${res.status}`);
  });

  await step("owner sets a minimum bill on Complimentary Dessert from the Offers page", async () => {
    await login(ownerPage, owner.email, password);
    await ownerPage.waitForURL(`${APP_URL}/admin`);
    await ownerPage.getByRole("link", { name: "Offers" }).click();
    await ownerPage.getByTestId("offer-row-DESSERT").getByRole("link", { name: "Edit" }).click();
    await ownerPage.getByLabel("Minimum bill (₹)").fill("800");
    await ownerPage.getByRole("button", { name: "Save changes" }).click();
    await ownerPage.waitForURL(/\/admin\/offers\?saved=1/);
    await ownerPage.getByTestId("offer-row-DESSERT").getByText("₹800").waitFor();
    const { data } = await admin.from("offers").select("min_bill_amount, updated_by").eq("code", "DESSERT").single();
    assert.equal(Number(data.min_bill_amount), 800);
    assert.equal(data.updated_by, owner.id);
  });

  await step("new customer sees every active offer with its terms; decoration needs a nearby occasion", async () => {
    await page.goto(`${APP_URL}/check-in`);
    await page.getByLabel("Mobile number").fill(mobile);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Full name").fill("Reward Tester");
    await page.getByLabel("Guests today").fill("2");
    await page.getByLabel("Family members").fill("2");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByRole("heading", { name: "Almost done" }).waitFor();
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Next" }).click();

    await page.getByRole("heading", { name: "Choose your reward" }).waitFor();
    for (const code of ["DECORATION", "DESSERT", "ICE_CREAM", "FLAT_10", "WELCOME_DRINK"]) {
      await page.getByTestId(`offer-${code}`).waitFor();
    }
    const dessertCard = page.getByTestId("offer-DESSERT");
    await dessertCard.getByText("Minimum bill ₹800").waitFor();
    await dessertCard.getByText("Terms:").waitFor();
    assert.equal(await page.getByTestId("offer-DECORATION").getByRole("radio").isDisabled(), true);
    await page.getByTestId("offer-DECORATION").getByText("Needs a birthday or anniversary within 3 days.").waitFor();
  });

  await step("a choice is required, then the chosen reward appears on the thank-you page", async () => {
    await page.getByRole("button", { name: "Complete check-in" }).click();
    await page.getByText("Please choose a reward").waitFor();
    await page.getByTestId("offer-DESSERT").getByRole("radio").check();
    await page.getByRole("button", { name: "Complete check-in" }).click();
    await page.waitForURL(/\/thank-you\?/);
    visitRef = (await page.getByTestId("visit-ref").textContent()).trim();
    const chosen = page.getByTestId("chosen-reward");
    await chosen.getByText("Complimentary Dessert").waitFor();
    await chosen.getByText("Minimum bill ₹800").waitFor();

    const reward = await rewardForVisitRef(visitRef);
    assert.equal(reward.status, "selected");
    assert.equal(reward.offers.code, "DESSERT");
  });

  await step("the reward cannot be redeemed before staff confirm the visit", async () => {
    await login(managerPage, manager.email, password);
    await managerPage.waitForURL(`${APP_URL}/admin`);
    await managerPage.getByRole("link", { name: "Rewards" }).click();
    const card = managerPage.getByTestId(`reward-${visitRef}`);
    await card.getByText("Confirm the visit first").waitFor();
    assert.equal(await card.getByRole("button", { name: "Redeem reward" }).count(), 0);
  });

  await step("manager confirms the visit; the reward becomes ready to redeem", async () => {
    await managerPage.getByRole("link", { name: "Visits" }).click();
    const visit = managerPage.getByTestId(`visit-${visitRef}`);
    await visit.getByTestId("visit-reward").getByText("Complimentary Dessert").waitFor();
    await visit.getByRole("button", { name: "Confirm visit" }).click();
    await managerPage.getByTestId(`visit-${visitRef}`).getByText("Ready to redeem").waitFor();
    const reward = await rewardForVisitRef(visitRef);
    assert.equal(reward.status, "pending");
    assert.ok(reward.expires_at);
  });

  await step("a bill below the offer's minimum is refused", async () => {
    await managerPage.goto(`${APP_URL}/admin/rewards?visit=${visitRef}`);
    const card = managerPage.getByRole("region", { name: "Search result" }).getByTestId(`reward-${visitRef}`);
    await card.getByLabel("Bill amount (₹)").fill("799");
    await card.getByRole("button", { name: "Redeem reward" }).click();
    await card.getByText("The bill is below this offer's minimum of ₹800.").waitFor();
    assert.equal((await rewardForVisitRef(visitRef)).status, "pending");
  });

  await step("manager redeems the reward; staff ID, time and bill are stored", async () => {
    const card = managerPage.getByRole("region", { name: "Search result" }).getByTestId(`reward-${visitRef}`);
    await card.getByLabel("Bill amount (₹)").fill("1450.50");
    await card.getByRole("button", { name: "Redeem reward" }).click();
    await managerPage
      .getByRole("region", { name: "Search result" })
      .getByTestId(`reward-${visitRef}`)
      .getByText("by E2E Manager")
      .waitFor();
    const reward = await rewardForVisitRef(visitRef);
    assert.equal(reward.status, "redeemed");
    assert.equal(reward.redeemed_by, manager.id);
    assert.equal(Number(reward.bill_amount), 1450.5);
    assert.ok(reward.redeemed_at);
  });

  await step("a redeemed reward cannot be redeemed again, even by calling the database directly", async () => {
    const card = managerPage.getByRole("region", { name: "Search result" }).getByTestId(`reward-${visitRef}`);
    assert.equal(await card.getByRole("button", { name: "Redeem reward" }).count(), 0);

    // A signed-in manager calling the function directly is refused too.
    const { createClient } = await import("@supabase/supabase-js");
    const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false } });
    const { error: signInError } = await client.auth.signInWithPassword({ email: manager.email, password });
    if (signInError) throw signInError;
    const { data: r } = await admin
      .from("offer_redemptions")
      .select("id, visits!offer_redemptions_visit_fk!inner(visit_ref)")
      .eq("visits.visit_ref", visitRef)
      .single();
    const { error } = await client.rpc("admin_redeem_reward", { p_redemption_id: r.id, p_bill_amount: 2000 });
    assert.equal(error?.code, "PK001");
    const direct = await client.from("offer_redemptions").update({ status: "pending" }).eq("id", r.id).select();
    assert.ok(direct.error || direct.data.length === 0, "direct table update was allowed");
    // Local sign-out only: a global one would also end the browser session.
    await client.auth.signOut({ scope: "local" });
  });

  await step("a manager can view offers but not change them", async () => {
    await managerPage.goto(`${APP_URL}/admin/offers`);
    await managerPage.getByTestId("offer-row-DESSERT").waitFor();
    assert.equal(await managerPage.getByRole("link", { name: "New offer" }).count(), 0);
    assert.equal(await managerPage.getByRole("link", { name: "Edit" }).count(), 0);
    await managerPage.goto(`${APP_URL}/admin/offers/new`);
    await managerPage.waitForURL(/\/admin\?error=forbidden/);
    await managerPage.getByText("You do not have permission to open that page.").waitFor();
  });

  await step("owner creates a new offer; form errors keep what was typed", async () => {
    await ownerPage.goto(`${APP_URL}/admin/offers/new`);
    await ownerPage.getByLabel("Code").fill(offerCode);
    await ownerPage.getByLabel("Title (shown to customers)").fill("E2E Mocktail");
    await ownerPage.getByLabel("Terms and conditions (shown to customers)").fill("short");
    await ownerPage.getByRole("button", { name: "Create offer" }).click();
    await ownerPage.getByText("Terms and conditions are shown to customers; please add them").waitFor();
    assert.equal(await ownerPage.getByLabel("Title (shown to customers)").inputValue(), "E2E Mocktail");

    await ownerPage
      .getByLabel("Terms and conditions (shown to customers)")
      .fill("One mocktail per table. Test offer created by the e2e suite.");
    await ownerPage.getByRole("button", { name: "Create offer" }).click();
    await ownerPage.waitForURL(/\/admin\/offers\?saved=1/);
    await ownerPage.getByTestId(`offer-row-${offerCode}`).waitFor();

    await page.goto(`${APP_URL}/check-in`);
    await page.getByLabel("Mobile number").fill(mobile);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Number of guests today").fill("2");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByTestId(`offer-${offerCode}`).waitFor();
  });

  await step("a disabled offer disappears from check-in; an offer with history cannot be deleted", async () => {
    const row = ownerPage.getByTestId(`offer-row-${offerCode}`);
    await row.getByRole("button", { name: "Disable" }).click();
    await row.getByText("Offer disabled.").waitFor();

    await page.reload();
    await page.getByLabel("Mobile number").fill(mobile);
    await page.getByRole("button", { name: "Continue" }).click();
    await page.getByLabel("Number of guests today").fill("2");
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByTestId("offer-DESSERT").waitFor();
    assert.equal(await page.getByTestId(`offer-${offerCode}`).count(), 0);

    ownerPage.once("dialog", (d) => d.accept());
    await ownerPage.getByTestId("offer-row-DESSERT").getByRole("button", { name: "Delete" }).click();
    await ownerPage.getByText("This offer has rewards in its history, so it cannot be deleted. Disable it instead.").waitFor();
  });

  await step("returning customer chooses a reward and staff can change it before confirmation", async () => {
    await page.getByTestId("offer-ICE_CREAM").getByRole("radio").check();
    await page.getByRole("button", { name: "Complete check-in" }).click();
    await page.waitForURL(/\/thank-you\?/);
    const ref = (await page.getByTestId("visit-ref").textContent()).trim();
    await page.getByTestId("chosen-reward").getByText("Complimentary Ice Cream").waitFor();

    await managerPage.goto(`${APP_URL}/admin/visits`);
    const visit = managerPage.getByTestId(`visit-${ref}`);
    const form = visit.locator("details", { hasText: "Change reward" });
    await form.getByText("Change reward").click();
    await form.getByLabel("Offer").selectOption({ label: "Flat 10% OFF" });
    await form.getByLabel("Reason").fill("Customer asked for the discount");
    await form.getByRole("button", { name: "Save reward" }).click();
    await managerPage.getByTestId(`visit-${ref}`).getByTestId("visit-reward").getByText("Flat 10% OFF").waitFor();
    const reward = await rewardForVisitRef(ref);
    assert.equal(reward.offers.code, "FLAT_10");
    assert.equal(reward.status, "selected");
  });

  await step("owner deletes an unused offer", async () => {
    const row = ownerPage.getByTestId(`offer-row-${offerCode}`);
    ownerPage.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "Delete" }).click();
    await row.waitFor({ state: "detached" });
    const { data } = await admin.from("offers").select("id").eq("code", offerCode);
    assert.equal(data.length, 0);
  });
} finally {
  await browser.close();
  await admin.from("offers").update({ min_bill_amount: dessert.min_bill_amount }).eq("id", dessert.id);
  await admin.from("offers").delete().eq("code", offerCode);
  for (const m of createdMobiles) {
    const { error } = await admin.from("customers").delete().eq("mobile", m);
    if (error) console.log(`  (cleanup) could not remove test customer: ${error.message}`);
  }
  for (const u of [manager, owner]) {
    const { error } = await admin.auth.admin.deleteUser(u.id);
    if (error) console.log(`  (cleanup) could not remove ${u.role} user: ${error.message} (run \`npx supabase db reset\` to clear)`);
  }
}

finish();
