import { describe, expect, it } from "vitest";
import { loginSchema, mfaEnrollmentSchema, totpCodeSchema } from "@/lib/validation/auth";
import { parsePublicEnv } from "@/lib/env";

describe("login validation", () => {
  it("normalises the email", () => {
    const r = loginSchema.parse({ email: "  Owner@ThePankh.IN ", password: "correct-horse" });
    expect(r.email).toBe("owner@thepankh.in");
  });

  it("rejects bad input", () => {
    expect(loginSchema.safeParse({ email: "not-an-email", password: "longenough" }).success).toBe(false);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "short" }).success).toBe(false);
    expect(loginSchema.safeParse({ email: null, password: null }).success).toBe(false);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x".repeat(129) }).success).toBe(false);
  });
});

describe("MFA validation", () => {
  it("accepts only 6-digit codes", () => {
    expect(totpCodeSchema.safeParse("123456").success).toBe(true);
    expect(totpCodeSchema.safeParse(" 123456 ").success).toBe(true);
    expect(totpCodeSchema.safeParse("12345").success).toBe(false);
    expect(totpCodeSchema.safeParse("12345a").success).toBe(false);
  });

  it("requires a UUID factor id", () => {
    expect(
      mfaEnrollmentSchema.safeParse({ factorId: "6f1c6f7e-3f43-4c7c-9a52-1f3f0c3c7a11", code: "123456" }).success,
    ).toBe(true);
    expect(mfaEnrollmentSchema.safeParse({ factorId: "abc", code: "123456" }).success).toBe(false);
  });
});

describe("environment validation", () => {
  it("accepts a complete configuration", () => {
    const env = parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: "https://abc.supabase.co",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_xxxxxxxxxxxxxxxxxxxx",
    });
    expect(env.NEXT_PUBLIC_SUPABASE_URL).toBe("https://abc.supabase.co");
  });

  it("fails loudly without leaking values", () => {
    expect(() => parsePublicEnv({ NEXT_PUBLIC_SUPABASE_URL: "not a url" })).toThrow(
      /NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/,
    );
  });
});
