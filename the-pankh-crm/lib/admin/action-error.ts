import type { PostgrestError } from "@supabase/supabase-js";

/** Database error codes whose message is written for staff (see the migrations). */
const STAFF_MESSAGE_CODES = new Set(["P0002", "22023", "PK001", "PK002", "PK003", "PK004", "PK005"]);

/** Turns a database error into a message for staff, without leaking internals. */
export function staffErrorMessage(error: PostgrestError, context: string): string {
  if (error.code === "42501") return "You do not have permission to do this.";
  if (STAFF_MESSAGE_CODES.has(error.code)) return error.message;
  console.error(`${context} failed`, error.code, error.message);
  return "Something went wrong. Please refresh and try again.";
}

export type ActionState = { error?: string; success?: string } | undefined;
