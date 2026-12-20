/** Shared helpers for the end-to-end tests (local Supabase only). */
import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
export const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
export const SECRET_KEY = process.env.SUPABASE_SECRET_KEY;
export const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

if (!SUPABASE_URL || !PUBLISHABLE_KEY || !SECRET_KEY) {
  console.error("Missing Supabase environment variables (see .env.example).");
  process.exit(1);
}
if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(SUPABASE_URL)) {
  console.error("Refusing to run: the e2e tests only run against a local Supabase stack.");
  process.exit(1);
}

/** Secret-key client for test setup and verification. */
export const admin = createClient(SUPABASE_URL, SECRET_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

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

/** RFC 6238 TOTP code for an authenticator secret. */
export function totp(secret, step = Math.floor(Date.now() / 1000 / 30)) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

export async function waitForNextTotpStep() {
  const msLeft = 30_000 - (Date.now() % 30_000);
  await new Promise((r) => setTimeout(r, msLeft + 500));
}

/** Tiny test runner: records and prints each step. */
export function createRunner() {
  const results = [];
  return {
    async step(name, fn) {
      try {
        await fn();
        results.push({ name, ok: true });
        console.log(`  ✓ ${name}`);
      } catch (error) {
        results.push({ name, ok: false });
        console.log(`  ✗ ${name}\n    ${String(error.message).split("\n").join("\n    ")}`);
      }
    },
    finish() {
      const failed = results.filter((r) => !r.ok).length;
      console.log(`\n${results.length - failed} passed, ${failed} failed`);
      process.exit(failed ? 1 : 0);
    },
  };
}

/** Creates a confirmed auth user, optionally registered as an admin. */
export async function createUser({ email, password, name, role }) {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  if (role) {
    const { error: insertError } = await admin
      .from("admin_users")
      .insert({ id: data.user.id, email, full_name: name, role });
    if (insertError) throw insertError;
  }
  return data.user.id;
}

export async function login(page, email, password) {
  await page.goto(`${APP_URL}/admin/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

/** Random, valid-looking Indian mobile number for test customers. */
export function randomMobile() {
  return `9${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
}

/** Random documentation-range IP so each run has its own rate-limit buckets. */
export function randomIp() {
  return `198.51.100.${1 + Math.floor(Math.random() * 254)}`;
}
