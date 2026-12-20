/**
 * Shared helpers for database integration tests. Each suite gets its own
 * throw-away database with the Supabase stand-in, all migrations and the seed.
 * Requires TEST_DATABASE_URL (a disposable PostgreSQL superuser connection).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

export const ADMIN_URL = process.env.TEST_DATABASE_URL;
const ROOT = join(__dirname, "..", "..");

export type Who = { role: "anon" | "authenticated" | "service_role"; sub?: string; aal?: "aal1" | "aal2" };

export type TestDatabase = {
  db: Client;
  /** Opens an extra connection to the same test database (caller must end it). */
  connect(): Promise<Client>;
  /** Run `fn` as an API role inside a transaction that is rolled back. */
  as<T>(who: Who, fn: (c: Client) => Promise<T>): Promise<T>;
  /** Same as `as`, but commits. */
  asCommitted<T>(who: Who, fn: (c: Client) => Promise<T>): Promise<T>;
  /** Run SQL as superuser, roll back, and return the SQLSTATE it failed with. */
  failsWith(sql: string, params?: unknown[]): Promise<string | undefined>;
  drop(): Promise<void>;
};

export async function errorCode(p: Promise<unknown>): Promise<string | undefined> {
  try {
    await p;
    return undefined;
  } catch (e) {
    return (e as { code?: string }).code;
  }
}

export async function createTestDatabase(): Promise<TestDatabase> {
  if (!ADMIN_URL) throw new Error("TEST_DATABASE_URL is not set");
  const dbName = `pankh_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;

  const admin = new Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  await admin.end();

  const url = new URL(ADMIN_URL);
  url.pathname = `/${dbName}`;
  const db = new Client({ connectionString: url.toString() });
  await db.connect();

  await db.query(readFileSync(join(ROOT, "tests/integration/supabase-auth-stub.sql"), "utf8"));
  const migrationsDir = join(ROOT, "supabase/migrations");
  for (const file of readdirSync(migrationsDir).sort()) {
    await db.query(readFileSync(join(migrationsDir, file), "utf8"));
  }
  await db.query(readFileSync(join(ROOT, "supabase/seed.sql"), "utf8"));

  async function begin(who: Who) {
    await db.query("begin");
    await db.query(`set local role ${who.role}`);
    const claims = who.sub ? { sub: who.sub, role: who.role, aal: who.aal ?? "aal1" } : { role: who.role };
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims)]);
  }

  return {
    db,
    async connect() {
      const c = new Client({ connectionString: url.toString() });
      await c.connect();
      return c;
    },
    async as(who, fn) {
      await begin(who);
      try {
        return await fn(db);
      } finally {
        await db.query("rollback");
      }
    },
    async asCommitted(who, fn) {
      await begin(who);
      try {
        const result = await fn(db);
        await db.query("commit");
        return result;
      } catch (e) {
        await db.query("rollback");
        throw e;
      }
    },
    async failsWith(sql, params = []) {
      await db.query("begin");
      try {
        await db.query(sql, params);
        return undefined;
      } catch (e) {
        return (e as { code?: string }).code;
      } finally {
        await db.query("rollback");
      }
    },
    async drop() {
      await db.end();
      const a = new Client({ connectionString: ADMIN_URL });
      await a.connect();
      await a.query(`drop database if exists ${dbName} with (force)`);
      await a.end();
    },
  };
}
