import type { CookieOptionsWithName } from "@supabase/ssr";

/**
 * Admin session cookies. The app never talks to Supabase from the browser,
 * so the cookies are HTTP-only: page scripts (including injected ones) cannot
 * read the session token. Secure in production so they are sent over HTTPS only.
 */
export const SESSION_COOKIE_OPTIONS: CookieOptionsWithName = {
  path: "/",
  sameSite: "lax",
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  maxAge: 60 * 60 * 24 * 7,
};
