import { NextResponse } from "next/server";
import {
  COOKIE_NAME,
  CODE_TTL_MS,
  RESEND_AFTER_MS,
  normalisePhone,
  maskPhone,
  generateCode,
  createChallenge,
  readChallenge,
  sendCodeSms,
  rateLimiter,
  clientIp,
} from "@/lib/otp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// SMS costs money and can be used to harass a stranger's phone, so sending is
// limited per IP and per destination number, on top of the resend cooldown.
const perIp = rateLimiter({ windowMs: 60 * 60_000, max: 10 });
const perPhone = rateLimiter({ windowMs: 60 * 60_000, max: 5 });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function fail(message, status = 400, extra = {}) {
  return NextResponse.json({ success: false, message, ...extra }, { status });
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return fail("Malformed request.");
  }

  // Honeypot. A real browser never fills a field it cannot see.
  if (body.website) return NextResponse.json({ success: true, maskedPhone: "" });

  const name = String(body.name ?? "").trim().slice(0, 120);
  const email = String(body.email ?? "").trim().toLowerCase().slice(0, 200);
  const company = String(body.company ?? "").trim().slice(0, 160);
  const phone = normalisePhone(body.phone);

  const errors = [];
  if (name.length < 2) errors.push("your full name");
  if (!EMAIL_RE.test(email)) errors.push("a valid email address");
  if (!phone) errors.push("a valid Nigerian mobile number");
  if (errors.length) return fail(`Please enter ${errors.join(", ")}.`);
  if (body.consent !== true) {
    return fail("Please agree to the Terms and Privacy Policy to continue.");
  }

  // Resend cooldown, measured from the code already issued to this number.
  const existing = readChallenge(request.cookies.get(COOKIE_NAME)?.value);
  if (existing && existing.phone === phone) {
    const wait = existing.issuedAt + RESEND_AFTER_MS - Date.now();
    if (wait > 0) {
      return fail(`Please wait ${Math.ceil(wait / 1000)} seconds before asking for a new code.`, 429, {
        retryAfter: Math.ceil(wait / 1000),
      });
    }
  }

  if (perIp(clientIp(request)) || perPhone(phone)) {
    return fail("Too many codes requested. Please try again in an hour.", 429);
  }

  const code = generateCode();
  const result = await sendCodeSms(phone, code);
  if (!result.sent) {
    console.error("[OTP] send failed:", result.reason);
    return fail(
      "We could not send a text to that number just now. Please check it and try again, or call +234 802 540 1891.",
      502
    );
  }

  const challenge = createChallenge({ phone, code, profile: { name, email, company } });

  const res = NextResponse.json({
    success: true,
    maskedPhone: maskPhone(phone),
    expiresIn: CODE_TTL_MS / 1000,
    resendAfter: RESEND_AFTER_MS / 1000,
  });
  res.cookies.set(COOKIE_NAME, challenge.value, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/api/signup",
    maxAge: CODE_TTL_MS / 1000,
  });
  return res;
}
