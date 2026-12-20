/**
 * Phase 2 database tests: customer check-in (portal_check_in), rate limiting
 * and staff visit actions (confirm / cancel / correct).
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ADMIN_URL, createTestDatabase, errorCode, type TestDatabase, type Who } from "./helpers";

let t: TestDatabase;
const server: Who = { role: "service_role" };
const ids = { manager: randomUUID(), stranger: randomUUID() };
const manager: Who = { role: "authenticated", sub: ids.manager };
const stranger: Who = { role: "authenticated", sub: ids.stranger };

type CheckIn = {
  key?: string;
  mobile: string;
  party?: number;
  name?: string | null;
  birthday?: string | null;
  familyCount?: number | null;
  family?: unknown;
  prefs?: unknown;
  consent?: boolean;
};

const CHECK_IN_SQL =
  "select public.portal_check_in($1::uuid, $2, $3, $4, $5::date, null, $6, $7::jsonb, $8::jsonb, $9) as r";

function params(c: CheckIn) {
  return [
    c.key ?? randomUUID(),
    c.mobile,
    c.party ?? 2,
    c.name ?? null,
    c.birthday ?? null,
    c.familyCount ?? null,
    JSON.stringify(c.family ?? []),
    c.prefs === undefined ? null : JSON.stringify(c.prefs),
    c.consent ?? false,
  ];
}

/** Calls portal_check_in as the server (service role) and commits. */
async function checkIn(c: CheckIn) {
  return t.asCommitted(server, async (db) => (await db.query(CHECK_IN_SQL, params(c))).rows[0].r);
}

describe.skipIf(!ADMIN_URL)("database: customer check-in and visit workflow", () => {
  beforeAll(async () => {
    t = await createTestDatabase();
    for (const id of Object.values(ids)) {
      await t.db.query("insert into auth.users (id) values ($1)", [id]);
    }
    await t.db.query(
      "insert into public.admin_users (id, email, full_name, role) values ($1, 'm@test.local', 'Manager', 'manager')",
      [ids.manager],
    );
  });

  afterAll(async () => {
    await t?.drop();
  });

  describe("new customer registration", () => {
    let result: { outcome: string; visit_id: string; visit_ref: number; is_new_customer: boolean; is_first_visit: boolean };
    const key = randomUUID();

    beforeAll(async () => {
      result = await checkIn({
        key,
        mobile: "9811111111",
        party: 4,
        name: "  Meera Joshi ",
        birthday: "1990-05-14",
        familyCount: 4,
        family: [
          { name: "Arjun Joshi", relation: "spouse", birthday: "1988-02-01" },
          { name: "Kavya", relation: "child" },
          { name: "   " },
        ],
        prefs: { dining_preference: "vegetarian", favourite_food_categories: ["rajasthani", "desserts"], seating_preference: "garden" },
        consent: true,
      });
    });

    it("creates the customer, family, preferences and a pending first visit", async () => {
      expect(result.outcome).toBe("created");
      expect(result.is_new_customer).toBe(true);
      expect(result.is_first_visit).toBe(true);
      expect(Number(result.visit_ref)).toBeGreaterThan(0);

      const { rows } = await t.db.query(
        `select c.full_name, c.consent_at is not null as consented, c.family_member_count,
                (select count(*)::int from public.family_members f where f.customer_id = c.id) as family,
                p.favourite_food_categories, p.seating_preference,
                v.status, v.visit_number, v.party_size
         from public.customers c
         join public.customer_preferences p on p.customer_id = c.id
         join public.visits v on v.customer_id = c.id
         where c.mobile = '9811111111'`,
      );
      expect(rows).toEqual([
        {
          full_name: "Meera Joshi",
          consented: true,
          family_member_count: 4,
          family: 2,
          favourite_food_categories: ["rajasthani", "desserts"],
          seating_preference: "garden",
          status: "pending",
          visit_number: 1,
          party_size: 4,
        },
      ]);
    });

    it("returns the same visit when the same form is submitted again", async () => {
      const again = await checkIn({ key, mobile: "9811111111", party: 4, name: "Meera Joshi", consent: true });
      expect(again.outcome).toBe("duplicate");
      expect(again.visit_id).toBe(result.visit_id);
      const { rows } = await t.db.query(
        "select count(*)::int n from public.visits v join public.customers c on c.id = v.customer_id where c.mobile = '9811111111'",
      );
      expect(rows[0].n).toBe(1);
    });

    it("does not create a second pending visit while one is waiting", async () => {
      const again = await checkIn({ mobile: "9811111111", party: 2 });
      expect(again.outcome).toBe("already_pending");
      expect(again.visit_id).toBe(result.visit_id);
    });

    it("records the check-in in the audit log as a customer action", async () => {
      const { rows } = await t.db.query(
        "select actor_type, actor_id from public.audit_logs where table_name = 'visits' and record_id = $1",
        [result.visit_id],
      );
      expect(rows).toEqual([{ actor_type: "customer", actor_id: null }]);
    });
  });

  describe("returning customer", () => {
    it("never changes an existing customer's profile", async () => {
      await checkIn({ mobile: "9822222222", name: "Original Name", consent: true });
      const visit = await t.db.query(
        "select v.id from public.visits v join public.customers c on c.id = v.customer_id where c.mobile = '9822222222'",
      );
      await t.asCommitted(manager, (db) => db.query("select public.admin_confirm_visit($1)", [visit.rows[0].id]));

      const r = await checkIn({ mobile: "9822222222", name: "Attacker Name", birthday: "2000-01-01", consent: true });
      expect(r.outcome).toBe("created");
      expect(r.is_new_customer).toBe(false);
      expect(r.is_first_visit).toBe(false);

      const { rows } = await t.db.query("select full_name, birthday from public.customers where mobile = '9822222222'");
      expect(rows).toEqual([{ full_name: "Original Name", birthday: null }]);
      const visits = await t.db.query(
        "select visit_number from public.visits v join public.customers c on c.id = v.customer_id where c.mobile = '9822222222' order by 1",
      );
      expect(visits.rows.map((x) => x.visit_number)).toEqual([1, 2]);
    });

    it("asks unknown numbers to register instead of creating anything", async () => {
      const r = await checkIn({ mobile: "9833333333" });
      expect(r).toEqual({ outcome: "registration_required" });
      const { rows } = await t.db.query("select count(*)::int n from public.customers where mobile = '9833333333'");
      expect(rows[0].n).toBe(0);
    });

    it("closes a stale unconfirmed visit and opens a new one", async () => {
      await checkIn({ mobile: "9844444444", name: "Stale Visit", consent: true });
      await t.db.query(
        `update public.visits set created_at = now() - interval '1 day'
         where customer_id = (select id from public.customers where mobile = '9844444444')`,
      );
      const r = await checkIn({ mobile: "9844444444" });
      expect(r.outcome).toBe("created");
      // The first check-in was never confirmed, so this is still the first visit.
      expect(r.is_first_visit).toBe(true);
      const { rows } = await t.db.query(
        `select status, cancellation_reason from public.visits
         where customer_id = (select id from public.customers where mobile = '9844444444') order by visit_number`,
      );
      expect(rows).toEqual([
        { status: "cancelled", cancellation_reason: "Expired: not confirmed by staff" },
        { status: "pending", cancellation_reason: null },
      ]);
    });
  });

  describe("input checks", () => {
    it("requires consent for new customers", async () => {
      const code = await t.as(server, (db) =>
        errorCode(db.query(CHECK_IN_SQL, params({ mobile: "9855555555", name: "No Consent", consent: false }))),
      );
      expect(code).toBe("22023");
    });

    it("rejects invalid mobile numbers, party sizes and family lists", async () => {
      for (const c of [
        { mobile: "12345", name: "X Y", consent: true },
        { mobile: "9866666666", name: "X Y", consent: true, party: 0 },
        { mobile: "9866666666", name: "X Y", consent: true, family: { name: "not a list" } },
        { mobile: "9866666666", name: "X Y", consent: true, family: Array.from({ length: 21 }, () => ({ name: "A" })) },
      ]) {
        const code = await t.as(server, (db) => errorCode(db.query(CHECK_IN_SQL, params(c))));
        expect(code, JSON.stringify(c)).toMatch(/^(22023|23514)$/);
      }
    });
  });

  describe("who may call the check-in function", () => {
    it.each([
      ["anon", { role: "anon" } as Who],
      ["a signed-in admin", manager],
    ])("%s cannot call it", async (_label, who) => {
      const code = await t.as(who, (db) =>
        errorCode(db.query(CHECK_IN_SQL, params({ mobile: "9877777777", name: "X Y", consent: true }))),
      );
      expect(code).toBe("42501");
    });

    it("anon cannot call the rate limiter", async () => {
      const code = await t.as({ role: "anon" }, (db) =>
        errorCode(db.query("select public.portal_rate_limit('x', 1, 60)")),
      );
      expect(code).toBe("42501");
    });
  });

  describe("rate limiting", () => {
    it("allows up to the limit and then blocks", async () => {
      const results: boolean[] = [];
      for (let i = 0; i < 4; i++) {
        results.push(
          await t.asCommitted(server, async (db) =>
            (await db.query("select public.portal_rate_limit('test:ip:abc', 3, 600) as ok")).rows[0].ok,
          ),
        );
      }
      expect(results).toEqual([true, true, true, false]);
    });
  });

  describe("staff visit actions", () => {
    let visitId: string;

    beforeAll(async () => {
      const r = await checkIn({ mobile: "9888888888", name: "Staff Flow", consent: true, party: 3 });
      visitId = r.visit_id;
    });

    it("a non-admin cannot confirm a visit", async () => {
      const code = await t.as(stranger, (db) => errorCode(db.query("select public.admin_confirm_visit($1)", [visitId])));
      expect(code).toBe("42501");
    });

    it("a manager confirms a visit, correcting the party size", async () => {
      await t.asCommitted(manager, (db) => db.query("select public.admin_confirm_visit($1, 5, 'Table 7')", [visitId]));
      const { rows } = await t.db.query(
        "select status, party_size, confirmed_by, staff_notes from public.visits where id = $1",
        [visitId],
      );
      expect(rows).toEqual([{ status: "confirmed", party_size: 5, confirmed_by: ids.manager, staff_notes: "Table 7" }]);
    });

    it("a visit cannot be confirmed twice", async () => {
      const code = await t.as(manager, (db) => errorCode(db.query("select public.admin_confirm_visit($1)", [visitId])));
      expect(code).toBe("P0002");
    });

    it("a correction needs a reason, which is stored in the audit log", async () => {
      const noReason = await t.as(manager, (db) =>
        errorCode(db.query("select public.admin_correct_visit($1, '', 6)", [visitId])),
      );
      expect(noReason).toBe("22023");

      await t.asCommitted(manager, (db) =>
        db.query("select public.admin_correct_visit($1, 'Two more guests joined', 7)", [visitId]),
      );
      const { rows } = await t.db.query(
        `select actor_id, changed_fields, metadata from public.audit_logs
         where table_name = 'visits' and record_id = $1 and action = 'update' order by occurred_at desc limit 1`,
        [visitId],
      );
      expect(rows[0]).toEqual({
        actor_id: ids.manager,
        changed_fields: ["party_size"],
        metadata: { reason: "Two more guests joined" },
      });
    });

    it("rejects a visit time in the future", async () => {
      const code = await t.as(manager, (db) =>
        errorCode(db.query("select public.admin_correct_visit($1, 'wrong time', null, now() + interval '1 day')", [visitId])),
      );
      expect(code).toBe("22023");
    });

    it("cancelling needs a reason and records who cancelled", async () => {
      const noReason = await t.as(manager, (db) => errorCode(db.query("select public.admin_cancel_visit($1, ' ')", [visitId])));
      expect(noReason).toBe("22023");

      await t.asCommitted(manager, (db) =>
        db.query("select public.admin_cancel_visit($1, 'Customer was not present')", [visitId]),
      );
      const { rows } = await t.db.query(
        "select status, cancelled_by, cancellation_reason from public.visits where id = $1",
        [visitId],
      );
      expect(rows).toEqual([
        { status: "cancelled", cancelled_by: ids.manager, cancellation_reason: "Customer was not present" },
      ]);
    });

    it("managers still cannot update visits directly", async () => {
      const code = await t.as(manager, (db) =>
        errorCode(db.query("update public.visits set status = 'confirmed' where id = $1", [visitId])),
      );
      expect(code).toBe("42501");
    });
  });
});
