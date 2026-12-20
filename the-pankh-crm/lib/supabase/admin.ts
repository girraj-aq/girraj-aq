import "server-only";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getPublicEnv } from "@/lib/env";

/**
 * Privileged Supabase client using the SECRET (service role) key.
 * It bypasses Row Level Security, so it must only be used in server code
 * after the request has been validated and authorised. Never import this
 * from a Client Component — the "server-only" import makes that a build error.
 */
export function createSupabaseAdminClient() {
  const secret = z.string().min(20).safeParse(process.env.SUPABASE_SECRET_KEY);
  if (!secret.success) {
    throw new Error("SUPABASE_SECRET_KEY is missing. See .env.example.");
  }
  const { NEXT_PUBLIC_SUPABASE_URL } = getPublicEnv();

  return createClient(NEXT_PUBLIC_SUPABASE_URL, secret.data, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
