/**
 * Phase 3 database tests: offers, reward selection at check-in, the reward
 * lifecycle (selected → pending → redeemed / cancelled / expired) and the
 * rule that only signed-in staff can redeem.
 */
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN_URL, createTestDatabase, errorCode, type TestDatabase, type Who } from "./helpers";

let t: TestDatabase;
const server: Who = { role: "service_role" };
const anon: Who = { role: "anon" };
const ids = { owner: randomUUID(), manager: randomUUID(), stranger: randomUUID() };
const owner: Who = { role: "authenticated", sub: ids.owner };
const manager: Who = { role: "authenticated", sub: ids.manager };
const stranger: Who = { role: "authenticated", sub: ids.stranger };

const CHECK_IN_SQL =
  "select public.portal_check_in($1::uuid, $2, $3, $4, $5::date, $6::date, null, '[]'::jsonb, null, $7, $8::uuid) as r";

type CheckIn = {
  key?: string;
  mobile: string;
  name?: string | null;
  birthday?: string | null;
  anniversary?: string | null;
  offer?: string | null;
};

async function checkIn(c: CheckIn) {
  return t.asCommitted(server, async (db) =>
    (
      await db.query(CHECK_IN_SQL, [
        c.key ?? randomUUID(),
        c.mobile,
        2,
        c.name ?? null,
        c.birthday ?? null,
        c.anniversary ?? null,
        c.name != null,
        c.offer ?? null,
      ])
    ).rows[0].r,
  );
}

const offerIds: Record<string, string> = {};

async function rewardFor(visitId: string) {
  return (await t.db.query("select * from public.offer_redemptions where visit_id = $1", [visitId])).rows[0];
}

/** A date string (YYYY-MM-DD) `days` from today in India, in the given year. */
async function indiaDate(days: number, year = 1990) {
  const r = await t.db.query(
    "select to_char((now() at time zone 'Asia/Kolkata')::date + $1::int, 'MM-DD') as md",
    [days],
  );
  const md = r.rows[0].md as string;
  return md === "02-29" ? `1992-02-29` : `${year}-${md}`;
}

/** Registers a customer, checks in with the offer, confirms the visit. */
async function confirmedVisitWith(mobile: string, code: string) {
  const r = await checkIn({ mobile, name: "Test Guest", offer: offerIds[code] });
  expect(r.outcome).toBe("created");
  await t.asCommitted(manager, (db) => db.query("select public.admin_confirm_visit($1)", [r.visit_id]));
  return { visitId: r.visit_id as string, reward: await rewardFor(r.visit_id) };
}

describe.skipIf(!ADMIN_URL)("database: reward system", () => {
  beforeAll(async () => {
    t = await createTestDatabase();
    for (const id of Object.values(ids)) {
      await t.db.query("insert into auth.users (id) values ($1)", [id]);
    }
    await t.db.query(
      `insert into public.admin_users (id, email, full_name, role) values
         ($1, 'o@test.local', 'Owner', 'owner'), ($2, 'm@test.local', 'Manager', 'manager')`,
      [ids.owner, ids.manager],
    );
    for (const row of (await t.db.query("select id, code from public.offers")).rows) offerIds[row.code] = row.id;
  });

  afterAll(async () => {
    await t?.drop();
  });

  describe("offers shown to customers", () => {
    it("lists the five seeded offers with their terms", async () => {
      const rows = await t.as(server, async (db) => (await db.query("select * from public.portal_active_offers()")).rows);
      expect(rows.map((r) => r.code)).toEqual(["DECORATION", "DESSERT", "ICE_CREAM", "FLAT_10", "WELCOME_DRINK"]);
      expect(rows.every((r) => r.terms_and_conditions.length > 0)).toBe(true);
      expect(Object.keys(rows[0])).not.toContain("created_by");
    });

    it("hides disabled offers and offers outside their validity dates", async () => {
      const rows = await t.as(server, async (db) => {
        await db.query("reset role");
        await db.query("update public.offers set is_active = false where code = 'DESSERT'");
        await db.query("update public.offers set valid_until = current_date - 10, valid_from = current_date - 20 where code = 'ICE_CREAM'");
        await db.query("update public.offers set valid_from = current_date + 10 where code = 'FLAT_10'");
        await db.query("set local role service_role");
        return (await db.query("select code from public.portal_active_offers()")).rows.map((r) => r.code);
      });
      expect(rows).toEqual(["DECORATION", "WELCOME_DRINK"]);
    });

    it("cannot be read from the browser (anon or a signed-in non-admin)", async () => {
      expect(await t.as(anon, (db) => errorCode(db.query("select * from public.portal_active_offers()")))).toBe("42501");
      expect(await t.as(stranger, (db) => errorCode(db.query("select * from public.portal_active_offers()")))).toBe(
        "42501",
      );
      expect(await t.as(anon, (db) => errorCode(db.query("select * from public.offers")))).toBe("42501");
    });
  });

  describe("reward selection at check-in", () => {
    it("records the chosen reward as 'selected' in the same transaction as the visit", async () => {
      const r = await checkIn({ mobile: "9700000001", name: "Riya", offer: offerIds.DESSERT });
      expect(r.outcome).toBe("created");
      expect(r.offer_id).toBe(offerIds.DESSERT);
      const reward = await rewardFor(r.visit_id);
      expect(reward.status).toBe("selected");
      expect(reward.expires_at).toBeNull();
      expect(reward.customer_id).not.toBeNull();
    });

    it("allows a check-in without a reward", async () => {
      const r = await checkIn({ mobile: "9700000002", name: "No Reward" });
      expect(r.outcome).toBe("created");
      expect(await rewardFor(r.visit_id)).toBeUndefined();
    });

    it("rejects a disabled or unknown offer and saves nothing", async () => {
      await t.db.query("update public.offers set is_active = false where code = 'ICE_CREAM'");
      try {
        for (const offer of [offerIds.ICE_CREAM, randomUUID()]) {
          const r = await checkIn({ mobile: "9700000003", name: "Disabled Offer", offer });
          expect(r.outcome).toBe("offer_unavailable");
        }
        const n = await t.db.query("select count(*)::int as n from public.customers where mobile = '9700000003'");
        expect(n.rows[0].n).toBe(0);
      } finally {
        await t.db.query("update public.offers set is_active = true where code = 'ICE_CREAM'");
      }
    });

    it("keeps the original reward on a duplicate or already-waiting check-in", async () => {
      const key = randomUUID();
      const first = await checkIn({ key, mobile: "9700000004", name: "Twice", offer: offerIds.DESSERT });
      const again = await checkIn({ key, mobile: "9700000004", name: "Twice", offer: offerIds.FLAT_10 });
      const waiting = await checkIn({ mobile: "9700000004", offer: offerIds.FLAT_10 });
      expect(again.outcome).toBe("duplicate");
      expect(waiting.outcome).toBe("already_pending");
      const rows = await t.db.query(
        "select r.offer_id from public.offer_redemptions r join public.customers c on c.id = r.customer_id where c.mobile = '9700000004'",
      );
      expect(rows.rows).toEqual([{ offer_id: offerIds.DESSERT }]);
      expect(first.visit_id).toBe(again.visit_id);
    });

    it("allows only one reward per visit (database constraint)", async () => {
      const r = await checkIn({ mobile: "9700000005", name: "One Only", offer: offerIds.DESSERT });
      const code = await t.failsWith(
        "insert into public.offer_redemptions (visit_id, customer_id, offer_id) select id, customer_id, $2 from public.visits where id = $1",
        [r.visit_id, offerIds.FLAT_10],
      );
      expect(code).toBe("23505");
    });

    it("cancels the reward of a stale unconfirmed visit when the customer checks in again", async () => {
      const old = await checkIn({ mobile: "9700000006", name: "Stale", offer: offerIds.DESSERT });
      await t.db.query("update public.visits set created_at = now() - interval '1 day' where id = $1", [old.visit_id]);
      const next = await checkIn({ mobile: "9700000006", offer: offerIds.FLAT_10 });
      expect(next.outcome).toBe("created");
      expect((await rewardFor(old.visit_id)).status).toBe("cancelled");
      expect((await rewardFor(next.visit_id)).status).toBe("selected");
    });
  });

  describe("birthday / anniversary offers", () => {
    it("works out the distance to a yearly occasion, across the new year and for 29 February", async () => {
      const q = "select app_private.days_from_occasion($1::date, $2::date) as d";
      expect((await t.db.query(q, ["1990-12-30", "2027-01-01"])).rows[0].d).toBe(2);
      expect((await t.db.query(q, ["1992-02-29", "2027-02-28"])).rows[0].d).toBe(0);
      expect((await t.db.query(q, ["1985-06-10", "2027-06-20"])).rows[0].d).toBe(10);
      expect((await t.db.query(q, [null, "2027-06-20"])).rows[0].d).toBeNull();
    });

    it("lets a new customer choose decoration when their birthday is near", async () => {
      const r = await checkIn({
        mobile: "9700000011",
        name: "Birthday Soon",
        birthday: await indiaDate(2),
        offer: offerIds.DECORATION,
      });
      expect(r.outcome).toBe("created");
    });

    it("accepts an anniversary within the window too", async () => {
      const r = await checkIn({
        mobile: "9700000012",
        name: "Anniversary Today",
        anniversary: await indiaDate(0, 2015),
        offer: offerIds.DECORATION,
      });
      expect(r.outcome).toBe("created");
    });

    it("refuses decoration without a nearby occasion, for new and returning customers", async () => {
      const far = await checkIn({
        mobile: "9700000013",
        name: "Far Birthday",
        birthday: await indiaDate(60),
        offer: offerIds.DECORATION,
      });
      expect(far.outcome).toBe("offer_unavailable");

      const none = await checkIn({ mobile: "9700000014", name: "No Dates", offer: offerIds.DECORATION });
      expect(none.outcome).toBe("offer_unavailable");

      // Returning customer: stored dates are used, never the request's.
      await checkIn({ mobile: "9700000015", name: "Returning", birthday: await indiaDate(90) });
      await t.db.query("update public.visits set status = 'cancelled', cancelled_at = now() where customer_id = (select id from public.customers where mobile = '9700000015')");
      const returning = await checkIn({ mobile: "9700000015", birthday: await indiaDate(0), offer: offerIds.DECORATION });
      expect(returning.outcome).toBe("offer_unavailable");
    });
  });

  describe("reward lifecycle", () => {
    it("becomes pending with an expiry at the end of the redeem window when staff confirm the visit", async () => {
      const { reward } = await confirmedVisitWith("9700000021", "DESSERT");
      expect(reward.status).toBe("pending");
      const expected = await t.db.query(
        "select (((now() at time zone 'Asia/Kolkata')::date + 1)::timestamp at time zone 'Asia/Kolkata') as e",
      );
      expect(new Date(reward.expires_at).getTime()).toBe(new Date(expected.rows[0].e).getTime());
    });

    it("is cancelled when the visit is cancelled", async () => {
      const r = await checkIn({ mobile: "9700000022", name: "Cancel Me", offer: offerIds.DESSERT });
      await t.asCommitted(manager, (db) => db.query("select public.admin_cancel_visit($1, 'Customer left')", [r.visit_id]));
      const reward = await rewardFor(r.visit_id);
      expect(reward.status).toBe("cancelled");
      expect(reward.cancelled_by).toBe(ids.manager);
      expect(reward.cancellation_reason).toBe("Visit cancelled: Customer left");
    });
  });

  describe("redemption", () => {
    it("is refused to the customer side (server key), strangers and direct table writes", async () => {
      const { reward } = await confirmedVisitWith("9700000031", "DESSERT");
      const redeem = "select public.admin_redeem_reward($1, 500)";
      expect(await t.as(server, (db) => errorCode(db.query(redeem, [reward.id])))).toBe("42501");
      expect(await t.as(anon, (db) => errorCode(db.query(redeem, [reward.id])))).toBe("42501");
      expect(await t.as(stranger, (db) => errorCode(db.query(redeem, [reward.id])))).toBe("42501");
      expect(
        await t.as(manager, (db) =>
          errorCode(db.query("update public.offer_redemptions set status = 'redeemed' where id = $1", [reward.id])),
        ),
      ).toBe("42501");
      expect((await rewardFor(reward.visit_id)).status).toBe("pending");
    });

    it("is refused before the visit is confirmed", async () => {
      const r = await checkIn({ mobile: "9700000032", name: "Unconfirmed", offer: offerIds.DESSERT });
      const reward = await rewardFor(r.visit_id);
      expect(
        await t.as(manager, (db) => errorCode(db.query("select public.admin_redeem_reward($1, 500)", [reward.id]))),
      ).toBe("PK004");
    });

    it("enforces the offer's minimum bill", async () => {
      await t.db.query("update public.offers set min_bill_amount = 1000 where code = 'FLAT_10'");
      const { reward } = await confirmedVisitWith("9700000033", "FLAT_10");
      expect(
        await t.as(manager, (db) => errorCode(db.query("select public.admin_redeem_reward($1, 999.99)", [reward.id]))),
      ).toBe("PK003");
      await t.asCommitted(manager, (db) => db.query("select public.admin_redeem_reward($1, 1000)", [reward.id]));
      expect((await rewardFor(reward.visit_id)).status).toBe("redeemed");
    });

    it("records staff ID, time and bill, and can never be redeemed twice", async () => {
      const { reward } = await confirmedVisitWith("9700000034", "DESSERT");
      await t.asCommitted(manager, (db) => db.query("select public.admin_redeem_reward($1, 1250.5)", [reward.id]));
      const after = await rewardFor(reward.visit_id);
      expect(after).toMatchObject({ status: "redeemed", redeemed_by: ids.manager, bill_amount: "1250.50" });
      expect(after.redeemed_at).not.toBeNull();

      expect(
        await t.as(owner, (db) => errorCode(db.query("select public.admin_redeem_reward($1, 1250)", [reward.id]))),
      ).toBe("PK001");

      const audit = await t.db.query(
        "select actor_type, actor_id from public.audit_logs where table_name = 'offer_redemptions' and record_id = $1 and new_data ->> 'status' = 'redeemed'",
        [reward.id],
      );
      expect(audit.rows).toEqual([{ actor_type: "admin", actor_id: ids.manager }]);
    });

    it("lets only one of two simultaneous redemptions succeed", async () => {
      const { reward } = await confirmedVisitWith("9700000035", "DESSERT");
      const conns: Client[] = [await t.connect(), await t.connect()];
      try {
        for (const [i, c] of conns.entries()) {
          await c.query("begin");
          await c.query("set local role authenticated");
          await c.query("select set_config('request.jwt.claims', $1, true)", [
            JSON.stringify({ sub: i === 0 ? ids.manager : ids.owner, role: "authenticated", aal: "aal1" }),
          ]);
        }
        await conns[0].query("select public.admin_redeem_reward($1, 300)", [reward.id]);
        // The second call blocks on the row lock until the first commits.
        const second = errorCode(conns[1].query("select public.admin_redeem_reward($1, 300)", [reward.id]));
        await new Promise((r) => setTimeout(r, 100));
        await conns[0].query("commit");
        expect(await second).toBe("PK001");
        await conns[1].query("rollback");
      } finally {
        await Promise.all(conns.map((c) => c.end()));
      }
      const n = await t.db.query(
        "select count(*)::int as n from public.audit_logs where record_id = $1 and new_data ->> 'status' = 'redeemed'",
        [reward.id],
      );
      expect(n.rows[0].n).toBe(1);
    });

    it("blocks cancelling a visit whose reward was redeemed", async () => {
      const { visitId, reward } = await confirmedVisitWith("9700000036", "DESSERT");
      await t.asCommitted(manager, (db) => db.query("select public.admin_redeem_reward($1, 400)", [reward.id]));
      expect(
        await t.as(manager, (db) => errorCode(db.query("select public.admin_cancel_visit($1, 'Mistake')", [visitId]))),
      ).toBe("PK001");
    });
  });

  describe("expiry", () => {
    it("refuses an expired reward and marks due rewards expired as the system", async () => {
      const { reward } = await confirmedVisitWith("9700000041", "DESSERT");
      await t.db.query("update public.offer_redemptions set expires_at = now() - interval '1 minute' where id = $1", [
        reward.id,
      ]);
      expect(
        await t.as(manager, (db) => errorCode(db.query("select public.admin_redeem_reward($1, 500)", [reward.id]))),
      ).toBe("PK002");

      const count = await t.asCommitted(manager, async (db) => (await db.query("select public.admin_expire_rewards() as n")).rows[0].n);
      expect(count).toBeGreaterThanOrEqual(1);
      expect((await rewardFor(reward.visit_id)).status).toBe("expired");

      const audit = await t.db.query(
        "select actor_type, metadata from public.audit_logs where record_id = $1 and new_data ->> 'status' = 'expired'",
        [reward.id],
      );
      expect(audit.rows[0]).toMatchObject({ actor_type: "system", metadata: { reason: "Redeem window ended" } });
    });

    it("cannot be triggered from outside the admin panel", async () => {
      expect(await t.as(anon, (db) => errorCode(db.query("select public.admin_expire_rewards()")))).toBe("42501");
      expect(await t.as(stranger, (db) => errorCode(db.query("select public.admin_expire_rewards()")))).toBe("42501");
      expect(await t.as(server, (db) => errorCode(db.query("select app_private.expire_due_rewards()")))).toBe("42501");
    });
  });

  describe("staff cancel and change", () => {
    it("cancels a reward with a reason (audited) but never a redeemed one", async () => {
      const { reward } = await confirmedVisitWith("9700000051", "DESSERT");
      expect(
        await t.as(manager, (db) => errorCode(db.query("select public.admin_cancel_reward($1, '')", [reward.id]))),
      ).toBe("22023");
      await t.asCommitted(manager, (db) =>
        db.query("select public.admin_cancel_reward($1, 'Customer declined')", [reward.id]),
      );
      const audit = await t.db.query(
        "select metadata from public.audit_logs where record_id = $1 and new_data ->> 'status' = 'cancelled'",
        [reward.id],
      );
      expect(audit.rows[0].metadata).toEqual({ reason: "Customer declined" });

      const redeemed = await confirmedVisitWith("9700000052", "DESSERT");
      await t.asCommitted(manager, (db) => db.query("select public.admin_redeem_reward($1, 100)", [redeemed.reward.id]));
      expect(
        await t.as(manager, (db) =>
          errorCode(db.query("select public.admin_cancel_reward($1, 'Too late')", [redeemed.reward.id])),
        ),
      ).toBe("PK001");
    });

    it("changes the reward of a waiting visit and keeps it 'selected'", async () => {
      const r = await checkIn({ mobile: "9700000053", name: "Changer", offer: offerIds.DESSERT });
      await t.asCommitted(manager, (db) =>
        db.query("select public.admin_set_visit_reward($1, $2, 'Asked for ice cream')", [r.visit_id, offerIds.ICE_CREAM]),
      );
      expect(await rewardFor(r.visit_id)).toMatchObject({ offer_id: offerIds.ICE_CREAM, status: "selected" });
    });

    it("adds a reward to a confirmed visit as 'pending' and revives a cancelled one", async () => {
      const r = await checkIn({ mobile: "9700000054", name: "Late Pick" });
      await t.asCommitted(manager, (db) => db.query("select public.admin_confirm_visit($1)", [r.visit_id]));
      await t.asCommitted(manager, (db) =>
        db.query("select public.admin_set_visit_reward($1, $2, 'Chose at the table')", [r.visit_id, offerIds.WELCOME_DRINK]),
      );
      const added = await rewardFor(r.visit_id);
      expect(added).toMatchObject({ offer_id: offerIds.WELCOME_DRINK, status: "pending" });
      expect(added.expires_at).not.toBeNull();

      await t.asCommitted(manager, (db) => db.query("select public.admin_cancel_reward($1, 'Oops')", [added.id]));
      await t.asCommitted(manager, (db) =>
        db.query("select public.admin_set_visit_reward($1, $2, 'Wrong cancel')", [r.visit_id, offerIds.DESSERT]),
      );
      expect(await rewardFor(r.visit_id)).toMatchObject({ status: "pending", cancelled_at: null, offer_id: offerIds.DESSERT });
    });

    it("refuses an ineligible offer, a redeemed reward and a cancelled visit", async () => {
      const r = await checkIn({ mobile: "9700000055", name: "No Occasion" });
      expect(
        await t.as(manager, (db) =>
          errorCode(db.query("select public.admin_set_visit_reward($1, $2, 'Wants decoration')", [r.visit_id, offerIds.DECORATION])),
        ),
      ).toBe("PK005");

      const { visitId, reward } = await confirmedVisitWith("9700000056", "DESSERT");
      await t.asCommitted(manager, (db) => db.query("select public.admin_redeem_reward($1, 100)", [reward.id]));
      expect(
        await t.as(manager, (db) =>
          errorCode(db.query("select public.admin_set_visit_reward($1, $2, 'Swap')", [visitId, offerIds.FLAT_10])),
        ),
      ).toBe("PK001");

      await t.asCommitted(manager, (db) => db.query("select public.admin_cancel_visit($1, 'Left early')", [r.visit_id]));
      expect(
        await t.as(manager, (db) =>
          errorCode(db.query("select public.admin_set_visit_reward($1, $2, 'Swap')", [r.visit_id, offerIds.FLAT_10])),
        ),
      ).toBe("PK004");
    });
  });

  describe("offers management", () => {
    const newOffer = (code: string) =>
      `insert into public.offers (code, title, terms_and_conditions, created_by, updated_by)
       values ('${code}', 'Test Offer', 'Terms', '${ids.manager}', '${ids.manager}') returning *`;

    it("lets a manager view offers but not create, edit or delete them", async () => {
      const visible = await t.as(manager, async (db) => (await db.query("select count(*)::int as n from public.offers")).rows[0].n);
      expect(visible).toBeGreaterThanOrEqual(5);
      expect(await t.as(manager, (db) => errorCode(db.query(newOffer("MANAGER_OFFER"))))).toBe("42501");
      const updated = await t.as(manager, async (db) =>
        (await db.query("update public.offers set title = 'Hacked' where code = 'DESSERT'")).rowCount,
      );
      expect(updated).toBe(0);
      const deleted = await t.as(manager, async (db) =>
        (await db.query("delete from public.offers where code = 'WELCOME_DRINK'")).rowCount,
      );
      expect(deleted).toBe(0);
    });

    it("lets the owner create, edit and delete an unused offer, with the real actor recorded", async () => {
      const row = await t.asCommitted(owner, async (db) => (await db.query(newOffer("OWNER_OFFER"))).rows[0]);
      expect(row.created_by).toBe(ids.owner);
      expect(row.updated_by).toBe(ids.owner);
      await t.asCommitted(owner, (db) => db.query("update public.offers set min_bill_amount = 750 where id = $1", [row.id]));
      const deleted = await t.asCommitted(owner, async (db) =>
        (await db.query("delete from public.offers where id = $1", [row.id])).rowCount,
      );
      expect(deleted).toBe(1);
    });

    it("refuses to delete an offer that has rewards (disable it instead)", async () => {
      expect(
        await t.as(owner, (db) => errorCode(db.query("delete from public.offers where code = 'DESSERT'"))),
      ).toBe("23503");
    });

    it("validates offer settings", async () => {
      for (const sql of [
        "update public.offers set min_bill_amount = -1 where code = 'DESSERT'",
        "update public.offers set redeem_within_days = 0 where code = 'DESSERT'",
        "update public.offers set occasion_window_days = 31 where code = 'DESSERT'",
        "update public.offers set valid_from = '2027-02-01', valid_until = '2027-01-01' where code = 'DESSERT'",
        "update public.offers set code = 'bad code' where code = 'DESSERT'",
      ]) {
        expect(await t.failsWith(sql)).toBe("23514");
      }
    });
  });
});
