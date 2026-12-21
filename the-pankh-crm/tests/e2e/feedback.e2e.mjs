/**
 * End-to-end test: first-visit feedback with a complaint, staff complaint
 * handling, and the follow-up question on the customer's next visit.
 * Runs against the built app and a LOCAL Supabase stack.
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
const owner = { email: `e2e-fb-owner-${run}@example.test`, name: "E2E Owner", role: "owner" };
const manager = { email: `e2e-fb-manager-${run}@example.test`, name: "E2E Manager", role: "manager" };
const mobile = randomMobile();
const complaintText = `Waited 40 minutes for the main course ${run}`;

owner.id = await createUser({ email: owner.email, password, name: owner.name, role: owner.role });
manager.id = await createUser({ email: manager.email, password, name: manager.name, role: manager.role });

const browser = await chromium.launch();
const phone = await browser.newContext({ ...devices["Pixel 7"], extraHTTPHeaders: { "x-forwarded-for": randomIp() } });
const page = await phone.newPage();
const managerPage = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
const ownerPage = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();

async function checkIn(p, { register }) {
  await p.goto(`${APP_URL}/check-in`);
  await p.getByLabel("Mobile number").fill(mobile);
  await p.getByRole("button", { name: "Continue" }).click();
  if (register) {
    await p.getByLabel("Full name").fill("Feedback Tester");
    await p.getByLabel("Guests today").fill("2");
    await p.getByLabel("Family members").fill("2");
    await p.getByRole("button", { name: "Next" }).click();
    await p.getByRole("checkbox").check();
    await p.getByRole("button", { name: "Next" }).click();
  } else {
    await p.getByLabel("Number of guests today").fill("2");
    await p.getByRole("button", { name: "Next" }).click();
  }
  await p.getByLabel("No reward this time").check();
  await p.getByRole("button", { name: "Complete check-in" }).click();
  await p.waitForURL(/\/thank-you\?/);
  return (await p.getByTestId("visit-ref").textContent()).trim();
}

async function confirmVisit(ref) {
  await managerPage.goto(`${APP_URL}/admin/visits`);
  const card = managerPage.getByTestId(`visit-${ref}`);
  await card.getByRole("button", { name: "Confirm visit" }).click();
  await managerPage.getByTestId(`visit-${ref}`).getByText("Confirmed by").waitFor();
}

async function complaint() {
  const { data, error } = await admin
    .from("complaints")
    .select("id, complaint_ref, status, category, resolution_details, visits!complaints_visit_fk!inner(customers!inner(mobile))")
    .eq("visits.customers.mobile", mobile)
    .single();
  if (error) throw error;
  return data;
}

console.log("Feedback and complaints e2e");

try {
  let firstRef;
  let complaintRef;

  await step("public API key cannot reach feedback or complaint functions or tables", async () => {
    for (const [fn, body] of [
      ["portal_feedback_context", { p_visit_id: randomUUID(), p_token_hash: "0".repeat(64) }],
      ["portal_submit_feedback", { p_visit_id: randomUUID(), p_token_hash: "0".repeat(64) }],
      ["admin_update_complaint", { p_complaint_id: randomUUID(), p_status: "closed" }],
    ]) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
        method: "POST",
        headers: { apikey: PUBLISHABLE_KEY, Authorization: `Bearer ${PUBLISHABLE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      assert.ok([401, 403, 404].includes(res.status), `${fn}: ${res.status}`);
    }
    for (const table of ["feedback", "complaints", "complaint_followups"]) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*`, {
        headers: { apikey: PUBLISHABLE_KEY, Authorization: `Bearer ${PUBLISHABLE_KEY}` },
      });
      assert.ok([401, 403].includes(res.status), `${table}: ${res.status}`);
    }
  });

  await step("after check-in, feedback waits until staff confirm the visit", async () => {
    firstRef = await checkIn(page, { register: true });
    await page.getByRole("link", { name: "Give feedback" }).click();
    await page.waitForURL(`${APP_URL}/feedback`);
    await page.getByTestId("feedback-awaiting_confirmation").waitFor();
  });

  await step("another phone without the check-in cookie sees nothing", async () => {
    const other = await browser.newContext({ ...devices["Pixel 7"] });
    const p = await other.newPage();
    await p.goto(`${APP_URL}/feedback`);
    await p.getByTestId("feedback-none").waitFor();
    assert.ok(!(await p.locator("main").innerText()).includes("Feedback Tester"));
    await other.close();
  });

  await step("a second phone checking in with the same number gets no feedback access", async () => {
    const other = await browser.newContext({ ...devices["Pixel 7"], extraHTTPHeaders: { "x-forwarded-for": randomIp() } });
    const p = await other.newPage();
    await p.goto(`${APP_URL}/check-in`);
    await p.getByLabel("Mobile number").fill(mobile);
    await p.getByRole("button", { name: "Continue" }).click();
    await p.getByLabel("Number of guests today").fill("2");
    await p.getByRole("button", { name: "Next" }).click();
    await p.getByLabel("No reward this time").check();
    await p.getByRole("button", { name: "Complete check-in" }).click();
    await p.getByText("You are already checked in.").waitFor();
    assert.equal(await p.getByRole("link", { name: "Give feedback" }).count(), 0);
    await p.goto(`${APP_URL}/feedback`);
    await p.getByTestId("feedback-none").waitFor();
    await other.close();
  });

  await step("first-visit feedback: overall rating is required; ratings and a complaint are saved", async () => {
    await login(managerPage, manager.email, password);
    await managerPage.waitForURL(`${APP_URL}/admin`);
    await confirmVisit(firstRef);

    await page.getByRole("link", { name: "Check again" }).click();
    await page.getByRole("heading", { name: "How was your first visit?" }).waitFor();
    await page.getByRole("button", { name: "Send feedback" }).click();
    await page.getByText("Choose 1 to 5 stars").waitFor();

    await page.getByLabel("4 stars – Very good").first().check({ force: true });
    await page.getByLabel("What did you like most?").fill("The garden seating");
    await page.getByRole("group", { name: "Service speed" }).getByLabel("2 stars – Fair").check({ force: true });
    await page.getByRole("button", { name: "Service speed" }).click();
    await page.getByLabel("I would like to report a problem").check();
    await page.getByLabel("What was the problem about?").selectOption("service_speed");
    await page.getByLabel("Please describe the problem").fill(complaintText);
    await page.getByRole("button", { name: "Send feedback" }).click();
    await page.getByTestId("feedback-thanks").waitFor();

    await page.goto(`${APP_URL}/feedback`);
    await page.getByTestId("feedback-submitted").waitFor();

    const c = await complaint();
    complaintRef = String(c.complaint_ref);
    assert.equal(c.status, "open");
    assert.equal(c.category, "service_speed");
    const { data: fb } = await admin
      .from("feedback")
      .select("overall_rating, service_speed_rating, liked_most, improvement_areas, visits!feedback_visit_fk!inner(visit_ref)")
      .eq("visits.visit_ref", firstRef)
      .single();
    assert.equal(fb.overall_rating, 4);
    assert.equal(fb.service_speed_rating, 2);
    assert.equal(fb.liked_most, "The garden seating");
    assert.deepEqual(fb.improvement_areas, ["service_speed"]);
  });

  await step("staff see the feedback and the complaint", async () => {
    await managerPage.getByRole("link", { name: "Feedback" }).click();
    const card = managerPage.getByTestId(`feedback-${firstRef}`);
    await card.getByText("The garden seating").waitFor();
    await card.getByText("Service speed (2)").waitFor();

    await managerPage.getByRole("link", { name: "Complaints" }).click();
    await managerPage.getByTestId(`complaint-${complaintRef}`).click();
    await managerPage.getByTestId("complaint-description").getByText(complaintText).waitFor();
  });

  await step("manager must describe the resolution before resolving", async () => {
    await managerPage.getByLabel("Status").selectOption("resolved");
    await managerPage.getByLabel("Assigned to").selectOption({ label: manager.name });
    await managerPage.getByRole("button", { name: "Save changes" }).click();
    await managerPage.getByText("Describe how the complaint was resolved").waitFor();

    await managerPage.getByLabel("Status").selectOption("resolved");
    await managerPage.getByLabel("Assigned to").selectOption({ label: manager.name });
    await managerPage.getByLabel("Internal notes (staff only)").fill("Called the customer to apologise");
    await managerPage.getByLabel("Resolution details").fill("Added a second cook on weekends");
    await managerPage.getByRole("button", { name: "Save changes" }).click();
    await managerPage.getByText("Complaint updated.").waitFor();
    const c = await complaint();
    assert.equal(c.status, "resolved");
    assert.equal(c.resolution_details, "Added a second cook on weekends");
    assert.equal(await managerPage.getByTestId("complaint-history").count(), 0, "manager should not see the audit history");
  });

  await step("on the next visit the customer is asked about it (category only) and says it did not improve", async () => {
    const secondRef = await checkIn(page, { register: false });
    await confirmVisit(secondRef);
    await page.goto(`${APP_URL}/feedback`);
    await page.getByRole("heading", { name: "How was your visit?" }).waitFor();
    const followup = page.getByTestId(`followup-${complaintRef}`);
    await followup.getByText("Service speed").waitFor();
    assert.ok(!(await page.locator("main").innerText()).includes(complaintText), "complaint text was shown");

    await followup.getByText("No improvement").click();
    await followup.getByLabel("Anything to add? (optional)").fill("Still slow on Sunday");
    await page.getByRole("button", { name: "Send feedback" }).click();
    await page.getByTestId("feedback-thanks").waitFor();
  });

  await step("the complaint is reopened and its improvement history shows the answer", async () => {
    const c = await complaint();
    assert.equal(c.status, "open");
    await managerPage.goto(`${APP_URL}/admin/complaints/${c.id}`);
    const history = managerPage.getByTestId("followups");
    await history.getByText("No improvement").waitFor();
    await history.getByText("Still slow on Sunday").waitFor();
  });

  await step("the owner sees the complete change history", async () => {
    await login(ownerPage, owner.email, password);
    await ownerPage.waitForURL(`${APP_URL}/admin`);
    const { id } = await complaint();
    await ownerPage.goto(`${APP_URL}/admin/complaints/${id}`);
    const history = ownerPage.getByTestId("complaint-history");
    await history.getByText("reported the complaint").waitFor();
    await history.getByText("status → Resolved").waitFor();
    await history.getByText("(Customer reported no improvement)").waitFor();
  });
} finally {
  await browser.close();
  const { error } = await admin.from("customers").delete().eq("mobile", mobile);
  if (error) console.log(`  (cleanup) could not remove test customer: ${error.message}`);
  for (const u of [manager, owner]) {
    const { error: e } = await admin.auth.admin.deleteUser(u.id);
    if (e) console.log(`  (cleanup) could not remove ${u.role} user: ${e.message} (run \`npx supabase db reset\` to clear)`);
  }
}

finish();
