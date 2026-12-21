/**
 * Phase 4 database tests: feedback access (token + staff confirmation),
 * first-visit feedback, complaints, follow-ups on later visits and staff
 * complaint management.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN_URL, createTestDatabase, errorCode, type TestDatabase, type Who } from "./helpers";

let t: TestDatabase;
const server: Who = { role: "service_role" };
const anon: Who = { role: "anon" };
const ids = { owner: randomUUID(), manager: randomUUID(), stranger: randomUUID() };
const owner: Who = { role: "authenticated", sub: ids.owner };
const manager: Who = { role: "authenticated", sub: ids.manager };
const stranger: Who = { role: "authenticated", sub: ids.stranger };

type Visit = { visitId: string; token: string; hash: string; key: string };

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function q<T = Record<string, unknown>>(who: Who, sql: string, params: unknown[] = []) {
  return t.asCommitted(who, async (db) => (await db.query(sql, params)).rows as T[]);
}

/** Checks in (registering on first use), stores a feedback token, optionally confirms. */
async function visit(mobile: string, opts: { confirm?: boolean } = {}): Promise<Visit> {
  const key = randomUUID();
  const [{ r }] = await q<{ r: { visit_id: string; outcome: string } }>(
    server,
    "select public.portal_check_in($1::uuid, $2, 2, $3, null, null, null, '[]'::jsonb, null, true) as r",
    [key, mobile, "Feedback Guest"],
  );
  expect(r.outcome).toBe("created");
  const token = randomBytes(32).toString("base64url");
  const [{ ok }] = await q<{ ok: boolean }>(server, "select public.portal_set_feedback_token($1, $2, $3) as ok", [
    r.visit_id,
    key,
    sha(token),
  ]);
  expect(ok).toBe(true);
  if (opts.confirm !== false) {
    await q(manager, "select public.admin_confirm_visit($1)", [r.visit_id]);
  }
  return { visitId: r.visit_id, token, hash: sha(token), key };
}

async function context(v: Visit, hash = v.hash) {
  const [{ r }] = await q<{ r: Record<string, unknown> }>(server, "select public.portal_feedback_context($1, $2) as r", [
    v.visitId,
    hash,
  ]);
  return r as { state: string; is_first_visit?: boolean; complaints?: { id: string; category: string; status: string }[] };
}

async function submit(v: Visit, feedback: unknown, complaints: unknown[] = [], followups: unknown[] = []) {
  const [{ r }] = await q<{ r: { outcome: string } }>(
    server,
    "select public.portal_submit_feedback($1, $2, $3::jsonb, $4::jsonb, $5::jsonb) as r",
    [v.visitId, v.hash, feedback === null ? null : JSON.stringify(feedback), JSON.stringify(complaints), JSON.stringify(followups)],
  );
  return r;
}

const FULL_FEEDBACK = {
  overall_rating: 4,
  liked_most: "  The garden seating  ",
  food_quality_rating: 5,
  food_taste_rating: 4,
  ambience_rating: 5,
  interior_rating: 4,
  staff_behaviour_rating: 5,
  service_speed_rating: 2,
  cleanliness_rating: 5,
  seating_rating: 4,
  garden_outdoor_rating: 5,
  suggestions: "More vegan desserts",
  improvement_areas: ["service_speed", "service_speed", "not_a_real_area"],
};

describe.skipIf(!ADMIN_URL)("database: feedback and complaints", () => {
  beforeAll(async () => {
    t = await createTestDatabase();
    for (const id of Object.values(ids)) await t.db.query("insert into auth.users (id) values ($1)", [id]);
    await t.db.query(
      `insert into public.admin_users (id, email, full_name, role) values
         ($1, 'o@test.local', 'Owner', 'owner'), ($2, 'm@test.local', 'Manager', 'manager')`,
      [ids.owner, ids.manager],
    );
  });

  afterAll(async () => {
    await t?.drop();
  });

  describe("who may give feedback", () => {
    it("needs the token from the checking-in phone", async () => {
      const v = await visit("9600000001");
      expect((await context(v)).state).toBe("ready");
      expect((await context(v, sha("guess"))).state).toBe("invalid");
      expect((await context(v, "not-a-hash")).state).toBe("invalid");
      expect((await submit({ ...v, hash: sha("guess") }, FULL_FEEDBACK)).outcome).toBe("not_allowed");
    });

    it("sets the token only with the visit's own submission key", async () => {
      const v = await visit("9600000002");
      const [{ ok }] = await q<{ ok: boolean }>(server, "select public.portal_set_feedback_token($1, $2, $3) as ok", [
        v.visitId,
        randomUUID(),
        sha("attacker"),
      ]);
      expect(ok).toBe(false);
      expect((await context(v)).state).toBe("ready");
    });

    it("waits for staff to confirm the visit", async () => {
      const v = await visit("9600000003", { confirm: false });
      expect((await context(v)).state).toBe("awaiting_confirmation");
      expect((await submit(v, FULL_FEEDBACK)).outcome).toBe("not_allowed");
      await q(manager, "select public.admin_confirm_visit($1)", [v.visitId]);
      expect((await context(v)).state).toBe("ready");
    });

    it("is closed for cancelled visits and 48 hours after the visit", async () => {
      const cancelled = await visit("9600000004", { confirm: false });
      await q(manager, "select public.admin_cancel_visit($1, 'Not here')", [cancelled.visitId]);
      expect((await context(cancelled)).state).toBe("cancelled");

      const old = await visit("9600000005");
      await t.db.query("update public.visits set visit_at = now() - interval '49 hours' where id = $1", [old.visitId]);
      expect((await context(old)).state).toBe("closed");
      expect((await submit(old, FULL_FEEDBACK)).outcome).toBe("not_allowed");
    });

    it("cannot be reached from the browser", async () => {
      for (const who of [anon, stranger, manager]) {
        expect(
          await t.as(who, (db) => errorCode(db.query("select public.portal_feedback_context($1, $2)", [randomUUID(), sha("x")]))),
        ).toBe("42501");
        expect(
          await t.as(who, (db) =>
            errorCode(db.query("select public.portal_submit_feedback($1, $2, '{}'::jsonb)", [randomUUID(), sha("x")])),
          ),
        ).toBe("42501");
      }
      expect(await t.as(anon, (db) => errorCode(db.query("select * from public.complaints")))).toBe("42501");
      expect(await t.as(anon, (db) => errorCode(db.query("select * from public.feedback")))).toBe("42501");
    });
  });

  describe("first-visit feedback", () => {
    it("requires an overall rating and saves all answers once", async () => {
      const v = await visit("9600000011");
      expect((await context(v)).is_first_visit).toBe(true);
      expect(await t.as(server, (db) => errorCode(db.query(
        "select public.portal_submit_feedback($1, $2, null)", [v.visitId, v.hash])))).toBe("22023");
      expect(await t.as(server, (db) => errorCode(db.query(
        "select public.portal_submit_feedback($1, $2, '{\"liked_most\":\"x\"}'::jsonb)", [v.visitId, v.hash])))).toBe("22023");
      expect(await t.as(server, (db) => errorCode(db.query(
        "select public.portal_submit_feedback($1, $2, '{\"overall_rating\":6}'::jsonb)", [v.visitId, v.hash])))).toBe("23514");

      const r = await submit(v, FULL_FEEDBACK, [{ category: "service_speed", description: "Waited 40 minutes for mains" }]);
      expect(r).toMatchObject({ outcome: "submitted", complaints: 1 });

      const fb = (await t.db.query("select * from public.feedback where visit_id = $1", [v.visitId])).rows[0];
      expect(fb).toMatchObject({ overall_rating: 4, liked_most: "The garden seating", service_speed_rating: 2 });
      expect(fb.improvement_areas).toEqual(["service_speed"]);
      const c = (await t.db.query("select * from public.complaints where visit_id = $1", [v.visitId])).rows[0];
      expect(c).toMatchObject({ category: "service_speed", status: "open", description: "Waited 40 minutes for mains" });
      expect(c.complaint_ref).toBeTruthy();
      const visitRow = (await t.db.query("select feedback_status from public.visits where id = $1", [v.visitId])).rows[0];
      expect(visitRow.feedback_status).toBe("submitted");

      expect((await submit(v, FULL_FEEDBACK)).outcome).toBe("already_submitted");
      expect((await context(v)).state).toBe("submitted");
      const n = await t.db.query("select count(*)::int as n from public.feedback where visit_id = $1", [v.visitId]);
      expect(n.rows[0].n).toBe(1);
    });

    it("is all-or-nothing: a bad complaint saves nothing", async () => {
      const v = await visit("9600000012");
      const code = await t.as(server, (db) =>
        errorCode(
          db.query("select public.portal_submit_feedback($1, $2, $3::jsonb, $4::jsonb)", [
            v.visitId,
            v.hash,
            JSON.stringify({ overall_rating: 3 }),
            JSON.stringify([
              { category: "cleanliness", description: "Sticky table" },
              { category: "cleanliness", description: "Same category twice" },
            ]),
          ]),
        ),
      );
      expect(code).toBe("23505");
      const n = await t.db.query("select count(*)::int as n from public.feedback where visit_id = $1", [v.visitId]);
      expect(n.rows[0].n).toBe(0);
      expect((await context(v)).state).toBe("ready");
    });

    it("records who wrote it as the customer in the audit log", async () => {
      const v = await visit("9600000013");
      await submit(v, { overall_rating: 5 });
      const a = await t.db.query(
        "select actor_type from public.audit_logs where table_name = 'feedback' and new_data ->> 'visit_id' = $1",
        [v.visitId],
      );
      expect(a.rows).toEqual([{ actor_type: "customer" }]);
    });
  });

  describe("returning visits and follow-ups", () => {
    const mobile = "9600000021";
    let first: Visit;
    let complaintIds: Record<string, string>;

    beforeAll(async () => {
      first = await visit(mobile);
      await submit(first, { overall_rating: 2 }, [
        { category: "food_taste", description: "Paneer was too salty" },
        { category: "staff_behaviour", description: "Waiter was rude" },
        { category: "billing", description: "Charged twice" },
      ]);
      const rows = (await t.db.query("select id, category from public.complaints where visit_id = $1", [first.visitId])).rows;
      complaintIds = Object.fromEntries(rows.map((r) => [r.category, r.id]));
      // Staff resolve one and close another before the next visit.
      await q(manager, "select public.admin_update_complaint($1, 'resolved', null, null, 'Chef retrained on seasoning')", [
        complaintIds.food_taste,
      ]);
      await q(manager, "select public.admin_update_complaint($1, 'closed', null, null, 'Refunded the duplicate charge')", [
        complaintIds.billing,
      ]);
    });

    it("shows earlier unresolved complaints by reference and category only", async () => {
      const next = await visit(mobile);
      const ctx = await context(next);
      expect(ctx.is_first_visit).toBe(false);
      expect(ctx.complaints!.map((c) => c.category).sort()).toEqual(["food_taste", "staff_behaviour"]);
      expect(JSON.stringify(ctx)).not.toContain("salty");
      expect(JSON.stringify(ctx)).not.toContain("Feedback Guest");
    });

    it("records follow-ups linked to the complaint and the current visit; no improvement reopens", async () => {
      const next = await visit(mobile);
      const r = await submit(next, null, [{ category: "cleanliness", description: "Washroom needs attention" }], [
        { complaint_id: complaintIds.food_taste, response: "not_improved", comment: "Still salty" },
        { complaint_id: complaintIds.staff_behaviour, response: "improved" },
      ]);
      expect(r).toMatchObject({ outcome: "submitted", followups: 2, complaints: 1 });

      const fu = (
        await t.db.query("select complaint_id, visit_id, response, comment from public.complaint_followups where visit_id = $1 order by response", [
          next.visitId,
        ])
      ).rows;
      expect(fu).toEqual([
        { complaint_id: complaintIds.staff_behaviour, visit_id: next.visitId, response: "improved", comment: null },
        { complaint_id: complaintIds.food_taste, visit_id: next.visitId, response: "not_improved", comment: "Still salty" },
      ]);

      const taste = (await t.db.query("select status, resolved_at from public.complaints where id = $1", [complaintIds.food_taste])).rows[0];
      expect(taste).toEqual({ status: "open", resolved_at: null });
      const audit = await t.db.query(
        "select actor_type, metadata from public.audit_logs where record_id = $1 and new_data ->> 'status' = 'open' and old_data ->> 'status' = 'resolved'",
        [complaintIds.food_taste],
      );
      expect(audit.rows[0]).toEqual({ actor_type: "customer", metadata: { reason: "Customer reported no improvement" } });

      // Answered complaints are not asked again in the same visit.
      expect((await context(next)).state).toBe("submitted");
    });

    it("refuses follow-ups on closed, foreign or current-visit complaints", async () => {
      const next = await visit(mobile);
      const other = await visit("9600000022");
      await submit(other, { overall_rating: 3 }, [{ category: "seating", description: "Wobbly chair" }]);
      const foreign = (await t.db.query("select id from public.complaints where visit_id = $1", [other.visitId])).rows[0].id;

      for (const complaint_id of [complaintIds.billing, foreign, randomUUID()]) {
        const code = await t.as(server, (db) =>
          errorCode(
            db.query("select public.portal_submit_feedback($1, $2, null, '[]'::jsonb, $3::jsonb)", [
              next.visitId,
              next.hash,
              JSON.stringify([{ complaint_id, response: "improved" }]),
            ]),
          ),
        );
        expect(code).toBe("22023");
      }
    });

    it("refuses an empty submission on a returning visit", async () => {
      const next = await visit("9600000022");
      expect(await t.as(server, (db) => errorCode(db.query(
        "select public.portal_submit_feedback($1, $2, null)", [next.visitId, next.hash])))).toBe("22023");
    });

    it("prevents two follow-ups for the same complaint in one visit", async () => {
      const next = await visit(mobile);
      const code = await t.as(server, (db) =>
        errorCode(
          db.query("select public.portal_submit_feedback($1, $2, null, '[]'::jsonb, $3::jsonb)", [
            next.visitId,
            next.hash,
            JSON.stringify([
              { complaint_id: complaintIds.staff_behaviour, response: "improved" },
              { complaint_id: complaintIds.staff_behaviour, response: "not_improved" },
            ]),
          ]),
        ),
      );
      // Refused by the function (already answered for this visit) …
      expect(code).toBe("22023");
      // … and by the database's unique rule if anything bypassed the function.
      await submit(next, null, [], [{ complaint_id: complaintIds.staff_behaviour, response: "improved" }]);
      const dup = await t.failsWith(
        "insert into public.complaint_followups (complaint_id, visit_id, customer_id, response) select complaint_id, visit_id, customer_id, 'improved' from public.complaint_followups where visit_id = $1",
        [next.visitId],
      );
      expect(dup).toBe("23505");
    });
  });

  describe("staff complaint management", () => {
    let complaintId: string;

    beforeAll(async () => {
      const v = await visit("9600000031");
      await submit(v, { overall_rating: 3 }, [{ category: "ambience", description: "Music too loud" }]);
      complaintId = (await t.db.query("select id from public.complaints where visit_id = $1", [v.visitId])).rows[0].id;
    });

    it("lets a manager assign, add notes and move it through the statuses with stamps", async () => {
      await q(manager, "select public.admin_update_complaint($1, 'in_progress', $2, 'Spoke to the DJ')", [complaintId, ids.manager]);
      let c = (await t.db.query("select * from public.complaints where id = $1", [complaintId])).rows[0];
      expect(c).toMatchObject({ status: "in_progress", assigned_to: ids.manager, internal_notes: "Spoke to the DJ", resolved_at: null });

      expect(
        await t.as(manager, (db) => errorCode(db.query("select public.admin_update_complaint($1, 'resolved', $2, null, '  ')", [complaintId, ids.manager]))),
      ).toBe("22023");

      await q(manager, "select public.admin_update_complaint($1, 'resolved', $2, 'Done', 'Volume limit set')", [complaintId, ids.manager]);
      c = (await t.db.query("select * from public.complaints where id = $1", [complaintId])).rows[0];
      expect(c).toMatchObject({ status: "resolved", resolved_by: ids.manager, resolution_details: "Volume limit set" });
      const resolvedAt = c.resolved_at;

      await q(owner, "select public.admin_update_complaint($1, 'closed', $2, 'Done', null)", [complaintId, ids.manager]);
      c = (await t.db.query("select * from public.complaints where id = $1", [complaintId])).rows[0];
      expect(c).toMatchObject({ status: "closed", closed_by: ids.owner, resolution_details: "Volume limit set" });
      expect(c.resolved_at).toEqual(resolvedAt);

      await q(owner, "select public.admin_update_complaint($1, 'open', null, 'Reopened after call', null)", [complaintId]);
      c = (await t.db.query("select * from public.complaints where id = $1", [complaintId])).rows[0];
      expect(c).toMatchObject({ status: "open", resolved_at: null, closed_at: null, closed_by: null, assigned_to: null });
    });

    it("keeps the complete history in the audit log, readable by the owner only", async () => {
      const ownerView = await q(owner, "select count(*)::int as n from public.audit_logs where record_id = $1 and table_name = 'complaints'", [complaintId]);
      expect((ownerView[0] as { n: number }).n).toBeGreaterThanOrEqual(5);
      const managerView = await q(manager, "select count(*)::int as n from public.audit_logs where record_id = $1", [complaintId]);
      expect((managerView[0] as { n: number }).n).toBe(0);
    });

    it("refuses strangers, inactive assignees and direct table writes", async () => {
      expect(
        await t.as(stranger, (db) => errorCode(db.query("select public.admin_update_complaint($1, 'closed', null, null, 'x')", [complaintId]))),
      ).toBe("42501");
      expect(
        await t.as(manager, (db) => errorCode(db.query("select public.admin_update_complaint($1, 'in_progress', $2)", [complaintId, ids.stranger]))),
      ).toBe("22023");
      expect(
        await t.as(manager, (db) => errorCode(db.query("update public.complaints set status = 'closed' where id = $1", [complaintId]))),
      ).toBe("42501");
      expect(
        await t.as(manager, (db) => errorCode(db.query("delete from public.complaint_followups"))),
      ).toBe("42501");
    });
  });
});
