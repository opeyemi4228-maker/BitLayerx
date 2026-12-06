import { NextResponse } from "next/server";
import {
  COOKIE_NAME,
  CODE_LENGTH,
  MAX_ATTEMPTS,
  readChallenge,
  codeMatches,
  recordFailedAttempt,
  attemptsUsed,
  burnChallenge,
  isUsed,
  maskPhone,
  rateLimiter,
  clientIp,
} from "@/lib/otp";
import { saveAccount } from "@/lib/accounts";
import { resolveOrigin } from "@/lib/geo";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const perIp = rateLimiter({ windowMs: 10 * 60_000, max: 20 });

function fail(message, status = 400, extra = {}) {
  return NextResponse.json({ success: false, message, ...extra }, { status });
}

export async function POST(request) {
  if (perIp(clientIp(request))) {
    return fail("Too many attempts. Please wait a few minutes and try again.", 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return fail("Malformed request.");
  }

  const code = String(body.code ?? "").replace(/\D/g, "");
  if (code.length !== CODE_LENGTH) {
    return fail(`Enter the ${CODE_LENGTH}-digit code from the text message.`);
  }

  const challenge = readChallenge(request.cookies.get(COOKIE_NAME)?.value);
  if (!challenge) {
    return fail("Your code has expired. Please request a new one.", 410, { expired: true });
  }
  if (Date.now() > challenge.expiresAt) {
    return fail("This code has expired. Please request a new one.", 410, { expired: true });
  }
  if (isUsed(challenge.id)) {
    return fail("This code has already been used. Please request a new one.", 410, { expired: true });
  }
  if (attemptsUsed(challenge.id) >= MAX_ATTEMPTS) {
    return fail("Too many incorrect attempts. Please request a new code.", 429, { expired: true });
  }

  if (!codeMatches(challenge, code)) {
    const used = recordFailedAttempt(challenge.id);
    const left = MAX_ATTEMPTS - used;
    return left > 0
      ? fail(`That code is not right. ${left} ${left === 1 ? "attempt" : "attempts"} left.`, 400, { attemptsLeft: left })
      : fail("Too many incorrect attempts. Please request a new code.", 429, { expired: true });
  }

  // A code works once.
  burnChallenge(challenge.id);

  const origin = await resolveOrigin(request.headers);
  const { account } = await saveAccount({
    ...challenge.profile,
    phone: `+${challenge.phone}`,
    phoneVerified: true,
    origin,
  });

  const res = NextResponse.json({
    success: true,
    account: {
      name: account.name,
      email: account.email,
      phone: maskPhone(challenge.phone),
    },
  });
  res.cookies.set(COOKIE_NAME, "", { path: "/api/signup", maxAge: 0 });
  return res;
}
