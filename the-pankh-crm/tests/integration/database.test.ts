/**
 * Database integration tests: applies the real migrations + seed to a fresh,
 * throw-away PostgreSQL database and verifies constraints, Row Level Security,
 * role permissions, MFA enforcement and audit logging.
 *
 * Requires TEST_DATABASE_URL pointing at a PostgreSQL 15+ server with a
 * superuser (e.g. postgres://postgres@localhost:54329/postgres). Skipped
 * otherwise. Never point it at the production database.
 */
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ADMIN_URL = process.env.TEST_DATABASE_URL;
const ROOT = join(__dirname, "..", "..");
const dbName = `pankh_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;

let db: Client;
const ids = {
  owner: randomUUID(),
  manager: randomUUID(),
  inactiveManager: randomUUID(),
  mfaManager: randomUUID(),
  stranger: randomUUID(),
};

type Who = { role: "anon" | "authenticated" | "service_role"; sub?: string; aal?: "aal1" | "aal2" };

/** Runs `fn` as the given API role inside a transaction that is rolled back. */
async function as<T>(who: Who, fn: (c: Client) => Promise<T>): Promise<T> {
  await db.query("begin");
  try {
    await db.query(`set local role ${who.role}`);
    const claims = who.sub ? { sub: who.sub, role: who.role, aal: who.aal ?? "aal1" } : { role: who.role };
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    return await fn(db);
  } finally {
    await db.query("rollback");
  }
}

/** Same as `as` but keeps the changes. */
async function asCommitted<T>(who: Who, fn: (c: Client) => Promise<T>): Promise<T> {
  await db.query("begin");
  try {
    await db.query(`set local role ${who.role}`);
    const claims = who.sub ? { sub: who.sub, role: who.role, aal: who.aal ?? "aal1" } : { role: who.role };
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
    const result = await fn(db);
    await db.query("commit");
    return result;
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}

/** Runs a statement as superuser in a savepoint and returns the SQLSTATE it fails with. */
async function failsWith(sql: string, params: unknown[] = []): Promise<string | undefined> {
  await db.query("begin");
  try {
    await db.query(sql, params);
    return undefined;
  } catch (e) {
    return (e as { code?: string }).code;
  } finally {
    await db.query("rollback");
  }
}

async function errorCode(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    return (e as { code?: string }).code;
  }
}

const manager: Who = { role: "authenticated", sub: ids.manager };
const owner: Who = { role: "authenticated", sub: ids.owner };

describe.skipIf(!ADMIN_URL)("database: schema, RLS and permissions", () => {
  let customerId: string;
  let visitId: string;
  let otherCustomerId: string;
  let offerId: string;

  beforeAll(async () => {
    const admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    await admin.end();

    const url = new URL(ADMIN_URL!);
    url.pathname = `/${dbName}`;
    db = new Client({ connectionString: url.toString() });
    await db.connect();

    await db.query(readFileSync(join(ROOT, "tests/integration/supabase-auth-stub.sql"), "utf8"));
    const migrationsDir = join(ROOT, "supabase/migrations");
    for (const file of readdirSync(migrationsDir).sort()) {
      await db.query(readFileSync(join(migrationsDir, file), "utf8"));
    }
    await db.query(readFileSync(join(ROOT, "supabase/seed.sql"), "utf8"));

    // Fixtures (as superuser, bypassing RLS).
    for (const [key, id] of Object.entries(ids)) {
      await db.query("insert into auth.users (id, email) values ($1, $2)", [id, `${key.toLowerCase()}@test.local`]);
    }
    await db.query(
      `insert into public.admin_users (id, email, full_name, role, is_active) values
        ($1, 'owner@test.local', 'Owner', 'owner', true),
        ($2, 'manager@test.local', 'Manager', 'manager', true),
        ($3, 'inactivemanager@test.local', 'Old Manager', 'manager', false),
        ($4, 'mfamanager@test.local', 'MFA Manager', 'manager', true)`,
      [ids.owner, ids.manager, ids.inactiveManager, ids.mfaManager],
    );
    await db.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [ids.mfaManager]);

    customerId = (
      await db.query(
        "insert into public.customers (full_name, mobile, family_member_count) values ('Asha Sharma', '9876543210', 4) returning id",
      )
    ).rows[0].id;
    otherCustomerId = (
      await db.query(
        "insert into public.customers (full_name, mobile, family_member_count) values ('Ravi Mehta', '9123456780', 2) returning id",
      )
    ).rows[0].id;
    visitId = (
      await db.query(
        "insert into public.visits (customer_id, visit_number, party_size, submission_key) values ($1, 1, 4, $2) returning id",
        [customerId, randomUUID()],
      )
    ).rows[0].id;
    offerId = (await db.query("select id from public.offers where code = 'DESSERT'")).rows[0].id;
  });

  afterAll(async () => {
    await db?.end();
    if (!ADMIN_URL) return;
    const admin = new Client({ connectionString: ADMIN_URL });
    await admin.connect();
    await admin.query(`drop database if exists ${dbName} with (force)`);
    await admin.end();
  });

  describe("schema", () => {
    it("creates all 11 tables with RLS enabled", async () => {
      const { rows } = await db.query(
        `select c.relname, c.relrowsecurity from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' order by 1`,
      );
      expect(rows.map((r) => r.relname)).toEqual([
        "admin_users",
        "audit_logs",
        "complaint_followups",
        "complaints",
        "customer_preferences",
        "customers",
        "family_members",
        "feedback",
        "offer_redemptions",
        "offers",
        "visits",
      ]);
      expect(rows.every((r) => r.relrowsecurity)).toBe(true);
    });

    it("seeds the five launch offers", async () => {
      const { rows } = await db.query("select code from public.offers order by display_order");
      expect(rows.map((r) => r.code)).toEqual(["DECORATION", "DESSERT", "ICE_CREAM", "FLAT_10", "WELCOME_DRINK"]);
    });

    it("generates unique visit and customer references", async () => {
      const { rows } = await db.query("select visit_ref, is_first_visit from public.visits where id = $1", [visitId]);
      expect(Number(rows[0].visit_ref)).toBeGreaterThan(0);
      expect(rows[0].is_first_visit).toBe(true);
    });
  });

  describe("constraints", () => {
    it("rejects a duplicate mobile number", async () => {
      expect(
        await failsWith("insert into public.customers (full_name, mobile) values ('Copy', '9876543210')"),
      ).toBe("23505");
    });

    it("rejects invalid mobile numbers", async () => {
      for (const mobile of ["12345", "0876543210", "98765432101", "98765abcde", "+919876543210"]) {
        expect(await failsWith("insert into public.customers (full_name, mobile) values ('X Y', $1)", [mobile])).toBe(
          "23514",
        );
      }
    });

    it("rejects a duplicate visit number for the same customer", async () => {
      expect(
        await failsWith(
          `update public.visits set status = 'confirmed', confirmed_at = now() where id = '${visitId}';
           insert into public.visits (customer_id, visit_number, party_size, submission_key)
           values ('${customerId}', 1, 2, gen_random_uuid())`,
        ),
      ).toBe("23505");
    });

    it("allows only one pending visit per customer", async () => {
      expect(
        await failsWith(
          "insert into public.visits (customer_id, visit_number, party_size, submission_key) values ($1, 2, 2, gen_random_uuid())",
          [customerId],
        ),
      ).toBe("23505");
    });

    it("rejects a repeated form submission (same submission key)", async () => {
      const key = randomUUID();
      expect(
        await failsWith(
          `insert into public.visits (customer_id, visit_number, party_size, submission_key) values ('${otherCustomerId}', 1, 2, '${key}');
           update public.visits set status = 'confirmed', confirmed_at = now() where submission_key = '${key}';
           insert into public.visits (customer_id, visit_number, party_size, submission_key) values ('${otherCustomerId}', 2, 2, '${key}')`,
        ),
      ).toBe("23505");
    });

    it("allows only one reward per visit", async () => {
      expect(
        await failsWith(
          `insert into public.offer_redemptions (visit_id, customer_id, offer_id) values ('${visitId}', '${customerId}', '${offerId}');
           insert into public.offer_redemptions (visit_id, customer_id, offer_id)
           select '${visitId}', '${customerId}', id from public.offers where code = 'FLAT_10'`,
        ),
      ).toBe("23505");
    });

    it("cannot mark a reward redeemed without the staff member and time", async () => {
      expect(
        await failsWith(
          `insert into public.offer_redemptions (visit_id, customer_id, offer_id, status)
           values ('${visitId}', '${customerId}', '${offerId}', 'redeemed')`,
        ),
      ).toBe("23514");
    });

    it("cannot attach a reward to another customer's visit", async () => {
      expect(
        await failsWith(
          `insert into public.offer_redemptions (visit_id, customer_id, offer_id)
           values ('${visitId}', '${otherCustomerId}', '${offerId}')`,
        ),
      ).toBe("23503");
    });

    it("allows only one feedback record per visit", async () => {
      expect(
        await failsWith(
          `insert into public.feedback (visit_id, customer_id, overall_rating) values ('${visitId}', '${customerId}', 5);
           insert into public.feedback (visit_id, customer_id, overall_rating) values ('${visitId}', '${customerId}', 4)`,
        ),
      ).toBe("23505");
    });

    it("rejects ratings outside 1–5", async () => {
      expect(
        await failsWith(
          `insert into public.feedback (visit_id, customer_id, overall_rating) values ('${visitId}', '${customerId}', 6)`,
        ),
      ).toBe("23514");
    });

    it("prevents duplicate complaint follow-ups for the same visit", async () => {
      const complaintId = randomUUID();
      const sql = `
        insert into public.complaints (id, customer_id, visit_id, category, description)
        values ('${complaintId}', '${customerId}', '${visitId}', 'service_speed', 'Food took 45 minutes');
        insert into public.complaint_followups (complaint_id, visit_id, customer_id, response)
        values ('${complaintId}', '${visitId}', '${customerId}', 'improved');
        insert into public.complaint_followups (complaint_id, visit_id, customer_id, response)
        values ('${complaintId}', '${visitId}', '${customerId}', 'not_improved')`;
      expect(await failsWith(sql)).toBe("23505");
    });

    it("prevents the same complaint category twice on one visit", async () => {
      expect(
        await failsWith(
          `insert into public.complaints (customer_id, visit_id, category, description) values
            ('${customerId}', '${visitId}', 'cleanliness', 'Table was sticky'),
            ('${customerId}', '${visitId}', 'cleanliness', 'Table was sticky')`,
        ),
      ).toBe("23505");
    });

    it("requires a resolved date when a complaint is resolved", async () => {
      expect(
        await failsWith(
          `insert into public.complaints (customer_id, visit_id, category, description, status)
           values ('${customerId}', '${visitId}', 'billing', 'Wrong bill', 'resolved')`,
        ),
      ).toBe("23514");
    });
  });

  describe("public (anon) access", () => {
    const tables = [
      "admin_users",
      "customers",
      "family_members",
      "customer_preferences",
      "offers",
      "visits",
      "offer_redemptions",
      "feedback",
      "complaints",
      "complaint_followups",
      "audit_logs",
    ];

    it.each(tables)("cannot read %s", async (table) => {
      const code = await as({ role: "anon" }, (c) => errorCode(c.query(`select * from public.${table}`)));
      expect(code).toBe("42501");
    });

    it("cannot insert a customer", async () => {
      const code = await as({ role: "anon" }, (c) =>
        errorCode(c.query("insert into public.customers (full_name, mobile) values ('Hacker', '9999999999')")),
      );
      expect(code).toBe("42501");
    });

    it("cannot call the role helper functions", async () => {
      const code = await as({ role: "anon" }, (c) => errorCode(c.query("select app_private.is_admin()")));
      expect(code).toBe("42501");
    });
  });

  describe("signed-in users who are not active admins", () => {
    it("a random authenticated user sees no rows", async () => {
      const counts = await as({ role: "authenticated", sub: ids.stranger }, async (c) => ({
        customers: (await c.query("select count(*)::int n from public.customers")).rows[0].n,
        offers: (await c.query("select count(*)::int n from public.offers")).rows[0].n,
        admins: (await c.query("select count(*)::int n from public.admin_users")).rows[0].n,
      }));
      expect(counts).toEqual({ customers: 0, offers: 0, admins: 0 });
    });

    it("a deactivated manager sees no rows", async () => {
      const n = await as({ role: "authenticated", sub: ids.inactiveManager }, async (c) =>
        (await c.query("select count(*)::int n from public.customers")).rows[0].n,
      );
      expect(n).toBe(0);
    });

    it("a random authenticated user cannot make themselves an owner", async () => {
      const code = await as({ role: "authenticated", sub: ids.stranger }, (c) =>
        errorCode(
          c.query("insert into public.admin_users (id, email, full_name, role) values ($1, 'x@y.z', 'X', 'owner')", [
            ids.stranger,
          ]),
        ),
      );
      expect(code).toBe("42501");
    });
  });

  describe("MFA enforcement", () => {
    it("an admin with MFA enrolled sees nothing at AAL1", async () => {
      const n = await as({ role: "authenticated", sub: ids.mfaManager, aal: "aal1" }, async (c) =>
        (await c.query("select count(*)::int n from public.customers")).rows[0].n,
      );
      expect(n).toBe(0);
    });

    it("an admin with MFA enrolled gets access at AAL2", async () => {
      const n = await as({ role: "authenticated", sub: ids.mfaManager, aal: "aal2" }, async (c) =>
        (await c.query("select count(*)::int n from public.customers")).rows[0].n,
      );
      expect(n).toBeGreaterThanOrEqual(2);
    });
  });

  describe("manager permissions", () => {
    it("can view customers, visits and offers", async () => {
      const counts = await as(manager, async (c) => ({
        customers: (await c.query("select count(*)::int n from public.customers")).rows[0].n,
        visits: (await c.query("select count(*)::int n from public.visits")).rows[0].n,
        offers: (await c.query("select count(*)::int n from public.offers")).rows[0].n,
      }));
      expect(counts.customers).toBeGreaterThanOrEqual(2);
      expect(counts.visits).toBeGreaterThanOrEqual(1);
      expect(counts.offers).toBe(5);
    });

    it("can add and edit customers", async () => {
      await as(manager, async (c) => {
        await c.query("insert into public.customers (full_name, mobile) values ('New Guest', '9000000001')");
        const r = await c.query("update public.customers set full_name = 'Asha S.' where id = $1", [customerId]);
        expect(r.rowCount).toBe(1);
      });
    });

    it("cannot delete customers", async () => {
      const deleted = await as(manager, async (c) => (await c.query("delete from public.customers")).rowCount);
      expect(deleted).toBe(0);
    });

    it("cannot create or change offers", async () => {
      await as(manager, async (c) => {
        expect(
          await errorCode(c.query("insert into public.offers (code, title) values ('FREE_MEAL', 'Free meal')")),
        ).toBe("42501");
      });
      const updated = await as(manager, async (c) =>
        (await c.query("update public.offers set min_bill_amount = 0 where code = 'FLAT_10'")).rowCount,
      );
      expect(updated).toBe(0);
    });

    it("cannot create admins, promote themselves, or demote the owner", async () => {
      await as(manager, async (c) => {
        expect(
          await errorCode(
            c.query("insert into public.admin_users (id, email, full_name, role) values ($1, 'x@y.z', 'X', 'owner')", [
              ids.stranger,
            ]),
          ),
        ).toBe("42501");
      });
      const promoted = await as(manager, async (c) =>
        (await c.query("update public.admin_users set role = 'owner' where id = $1", [ids.manager])).rowCount,
      );
      const demoted = await as(manager, async (c) =>
        (await c.query("update public.admin_users set is_active = false where id = $1", [ids.owner])).rowCount,
      );
      expect(promoted).toBe(0);
      expect(demoted).toBe(0);
    });

    it("cannot write visits, rewards or feedback directly", async () => {
      await as(manager, async (c) => {
        expect(
          await errorCode(
            c.query(
              "insert into public.visits (customer_id, visit_number, party_size, submission_key) values ($1, 9, 2, gen_random_uuid())",
              [otherCustomerId],
            ),
          ),
        ).toBe("42501");
      });
      await as(manager, async (c) => {
        expect(
          await errorCode(c.query("update public.offer_redemptions set status = 'redeemed'")),
        ).toBe("42501");
      });
    });

    it("cannot read the audit log", async () => {
      const n = await as(manager, async (c) => (await c.query("select count(*)::int n from public.audit_logs")).rows[0].n);
      expect(n).toBe(0);
    });
  });

  describe("owner permissions", () => {
    it("can create and edit offers", async () => {
      await as(owner, async (c) => {
        await c.query("insert into public.offers (code, title, min_bill_amount) values ('MOCKTAIL', 'Mocktail', 800)");
        const r = await c.query("update public.offers set is_active = false where code = 'ICE_CREAM'");
        expect(r.rowCount).toBe(1);
      });
    });

    it("can manage admin users", async () => {
      await as(owner, async (c) => {
        await c.query(
          "insert into public.admin_users (id, email, full_name, role, created_by) values ($1, 'stranger@test.local', 'New Manager', 'manager', $2)",
          [ids.stranger, ids.owner],
        );
        const r = await c.query("update public.admin_users set role = 'owner' where id = $1", [ids.manager]);
        expect(r.rowCount).toBe(1);
      });
    });

    it("cannot deactivate the last active owner", async () => {
      await as(owner, async (c) => {
        expect(
          await errorCode(c.query("update public.admin_users set is_active = false where id = $1", [ids.owner])),
        ).toBe("P0001");
      });
    });

    it("can read the audit log", async () => {
      const n = await as(owner, async (c) => (await c.query("select count(*)::int n from public.audit_logs")).rows[0].n);
      expect(n).toBeGreaterThan(0);
    });
  });

  describe("audit log", () => {
    it("records who changed what", async () => {
      const newId = await asCommitted(manager, async (c) => {
        const r = await c.query(
          "insert into public.customers (full_name, mobile) values ('Audit Test', '9000000099') returning id",
        );
        await c.query("update public.customers set family_member_count = 3 where id = $1", [r.rows[0].id]);
        return r.rows[0].id as string;
      });

      const { rows } = await db.query(
        "select action, actor_type, actor_id, changed_fields from public.audit_logs where record_id = $1 order by occurred_at, action",
        [newId],
      );
      expect(rows).toEqual([
        { action: "insert", actor_type: "admin", actor_id: ids.manager, changed_fields: null },
        { action: "update", actor_type: "admin", actor_id: ids.manager, changed_fields: ["family_member_count"] },
      ]);
    });

    it("is append-only, even for the service role", async () => {
      for (const sql of ["update public.audit_logs set action = 'x'", "delete from public.audit_logs"]) {
        const code = await as({ role: "service_role" }, (c) => errorCode(c.query(sql)));
        expect(code).toBe("42501");
      }
    });
  });
});
