import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Client IP from the hosting platform's proxy headers. Only the first entry of
 * x-forwarded-for is used (the address the platform saw).
 */
async function clientIp(): Promise<string> {
  const h = await headers();
  const forwarded = h.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || h.get("x-real-ip")?.trim() || "unknown";
}

/** One-way, keyed hash so raw IPs and mobile numbers are never stored. */
function hashKey(value: string): string {
  const secret = process.env.SUPABASE_SECRET_KEY ?? "";
  return createHmac("sha256", secret).update(value).digest("base64url").slice(0, 32);
}

export async function ipBucket(action: string): Promise<string> {
  return `${action}:ip:${hashKey(await clientIp())}`;
}

export function mobileBucket(action: string, mobile: string): string {
  return `${action}:mobile:${hashKey(mobile)}`;
}

/**
 * Records a hit and returns whether the caller is still within the limit.
 * Fails closed: if the check cannot run, the request is refused.
 */
export async function withinRateLimit(bucket: string, limit: number, windowSeconds: number): Promise<boolean> {
  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase.rpc("portal_rate_limit", {
    p_bucket: bucket,
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error) {
    console.error("rate limit check failed", error.code);
    return false;
  }
  return data === true;
}

export const RATE_LIMITS = {
  lookupPerIp: { limit: 30, windowSeconds: 600 },
  checkInPerIp: { limit: 10, windowSeconds: 600 },
  checkInPerMobile: { limit: 5, windowSeconds: 3600 },
  feedbackPerIp: { limit: 20, windowSeconds: 600 },
} as const;
