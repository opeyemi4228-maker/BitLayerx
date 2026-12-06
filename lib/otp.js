import crypto from "node:crypto";

/**
 * Phone verification by SMS one-time code.
 *
 * Used by the sign-up page. There is no database, so a pending verification
 * lives in a signed, httpOnly cookie. The cookie never holds the code itself,
 * only an HMAC of it, so neither the visitor nor anyone who copies the cookie
 * can read the code back out of it. The secret never leaves the server.
 *
 * Codes are sent through Termii (https://termii.com), a Nigerian SMS gateway.
 * Configure it with:
 *
 *   TERMII_API_KEY     required in production
 *   TERMII_SENDER_ID   the approved sender ID, e.g. "BitLayerX"
 *   TERMII_CHANNEL     "dnd" (default, reaches DND numbers, for transactional
 *                      messages like OTPs) or "generic"
 *   TERMII_BASE_URL    the base URL shown in your Termii dashboard
 *   OTP_SECRET         signs the cookie; falls back to ADMIN_SESSION_SECRET
 *
 * In development without TERMII_API_KEY the code is printed to the server log
 * instead of being sent, so the flow can be tested end to end for free.
 */

export const CODE_LENGTH = 6;
export const CODE_TTL_MS = 10 * 60_000; // a code is good for ten minutes
export const RESEND_AFTER_MS = 60_000; // and a new one can be asked for after one
export const MAX_ATTEMPTS = 5; // wrong guesses before the code is burned
export const COOKIE_NAME = "blx_otp";

function secret() {
  const s = process.env.OTP_SECRET || process.env.ADMIN_SESSION_SECRET;
  if (!s) throw new Error("OTP_SECRET is not set.");
  return s;
}

/**
 * Normalises a Nigerian mobile number to international form without the
 * plus sign, which is what Termii expects: 2348025401891.
 *
 * Accepts 08025401891, 8025401891, +234 802 540 1891, 234-802-540-1891 and
 * the like. Returns null for anything that is not a Nigerian mobile number.
 */
export function normalisePhone(input) {
  let d = String(input ?? "").replace(/\D/g, "");
  if (d.startsWith("234")) d = d.slice(3);
  if (d.startsWith("0")) d = d.slice(1);
  // Nigerian mobile numbers: ten digits after the country code, starting 7, 8 or 9.
  if (!/^[789][01]\d{8}$/.test(d)) return null;
  return `234${d}`;
}

/** +234 802 *** 1891, for showing which number a code went to. */
export function maskPhone(phone) {
  const local = phone.slice(3);
  return `+234 ${local.slice(0, 3)} *** ${local.slice(-4)}`;
}

export function generateCode() {
  return String(crypto.randomInt(0, 10 ** CODE_LENGTH)).padStart(CODE_LENGTH, "0");
}

function hmac(value) {
  return crypto.createHmac("sha256", secret()).update(value).digest("base64url");
}

function hashCode(challengeId, phone, code) {
  return hmac(`otp:${challengeId}:${phone}:${code}`);
}

/** Builds the signed cookie value for a fresh challenge. */
export function createChallenge({ phone, code, profile }) {
  const id = crypto.randomUUID();
  const now = Date.now();
  const payload = {
    id,
    phone,
    profile,
    codeHash: hashCode(id, phone, code),
    issuedAt: now,
    expiresAt: now + CODE_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return { id, value: `${body}.${hmac(body)}`, payload };
}

/** Reads and authenticates a challenge cookie. Null if absent or tampered with. */
export function readChallenge(value) {
  if (!value) return null;
  const [body, sig] = String(value).split(".");
  if (!body || !sig) return null;
  if (!safeEqual(sig, hmac(body))) return null;
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function codeMatches(challenge, code) {
  return safeEqual(challenge.codeHash, hashCode(challenge.id, challenge.phone, code));
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/**
 * Wrong-guess counter per challenge.
 *
 * Kept on the server, not in the cookie, so replaying an older cookie does not
 * reset it. In memory is enough: a challenge lives ten minutes, the code space
 * is a million, and the routes are rate limited per IP on top of this.
 */
const ATTEMPTS = new Map();

export function recordFailedAttempt(id) {
  const n = (ATTEMPTS.get(id) ?? 0) + 1;
  ATTEMPTS.set(id, n);
  if (ATTEMPTS.size > 10_000) ATTEMPTS.clear();
  return n;
}

export function attemptsUsed(id) {
  return ATTEMPTS.get(id) ?? 0;
}

// Challenges that have already verified an account. A code works once.
const USED = new Set();

export function burnChallenge(id) {
  USED.add(id);
  if (USED.size > 10_000) USED.clear();
}

export function isUsed(id) {
  return USED.has(id);
}

/** A small sliding-window rate limiter, one per route. */
export function rateLimiter({ windowMs, max }) {
  const hits = new Map();
  return function limited(key) {
    const now = Date.now();
    const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) hits.clear();
    return recent.length > max;
  };
}

export function clientIp(request) {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    request.headers.get("x-real-ip") ??
    "unknown"
  );
}

/**
 * Sends the code by SMS.
 *
 * Returns { sent: true } on success, { sent: false, reason } otherwise. The
 * reason is for the server log, never for the visitor.
 */
export async function sendCodeSms(phone, code) {
  const text =
    `Your BitLayerX verification code is ${code}. ` +
    `It expires in ${CODE_TTL_MS / 60_000} minutes. Do not share it with anyone.`;

  const apiKey = process.env.TERMII_API_KEY;

  if (!apiKey) {
    if (process.env.NODE_ENV !== "production") {
      console.log(`[OTP] (dev, not sent) ${maskPhone(phone)} → ${code}`);
      return { sent: true, dev: true };
    }
    return { sent: false, reason: "TERMII_API_KEY is not set" };
  }

  const base = (process.env.TERMII_BASE_URL || "https://v3.api.termii.com").replace(/\/+$/, "");

  try {
    const res = await fetch(`${base}/api/sms/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        to: phone,
        from: process.env.TERMII_SENDER_ID || "BitLayerX",
        sms: text,
        type: "plain",
        channel: process.env.TERMII_CHANNEL || "dnd",
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || (data.code && data.code !== "ok")) {
      return { sent: false, reason: `Termii ${res.status}: ${data.message || "unknown error"}` };
    }
    return { sent: true, messageId: data.message_id };
  } catch (err) {
    return { sent: false, reason: `Termii request failed: ${err.message}` };
  }
}
