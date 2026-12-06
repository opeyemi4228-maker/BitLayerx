"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ShieldCheck, MessageSquareText, Lock } from "lucide-react";
import { Section, Container, Heading, Lede, PageHero } from "@/components/ui/primitives";

const inputCls =
  "w-full rounded-xl border border-black/[0.14] bg-white px-4 py-3 text-[16px] text-[#111111] placeholder:text-[#9A9A9A] transition-colors focus:border-[#0040FF] focus:outline-none focus:ring-2 focus:ring-[#0040FF]/20";

const labelCls = "block text-[13.5px] font-semibold text-[#111111] mb-2";

const primaryBtn =
  "inline-flex w-full items-center justify-center rounded-full bg-[#0040FF] px-7 py-[0.95rem] text-[1.0625rem] font-medium text-white transition-colors hover:bg-black disabled:cursor-not-allowed disabled:opacity-60";

const CODE_LENGTH = 6;

async function post(url, payload) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok && data.success !== false, data };
}

export default function SignupClient() {
  // details → code → done
  const [step, setStep] = useState("details");
  const [details, setDetails] = useState({ name: "", email: "", company: "", phone: "", consent: false });
  const [maskedPhone, setMaskedPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [account, setAccount] = useState(null);
  const codeRef = useRef(null);
  const honeypot = useRef(null);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  useEffect(() => {
    if (step === "code") codeRef.current?.focus();
  }, [step]);

  function update(e) {
    const { name, value, type, checked } = e.target;
    setDetails((d) => ({ ...d, [name]: type === "checkbox" ? checked : value }));
  }

  async function requestCode(e) {
    e?.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const { ok, data } = await post("/api/signup/send-code", {
      ...details,
      website: honeypot.current?.value || "",
    });
    setBusy(false);
    if (!ok) {
      if (data.retryAfter) setCooldown(data.retryAfter);
      setError(data.message || "Something went wrong. Please try again.");
      return;
    }
    setMaskedPhone(data.maskedPhone);
    setCooldown(data.resendAfter ?? 60);
    setCode("");
    if (step === "code") setNotice("A new code is on its way.");
    setStep("code");
  }

  async function verify(e) {
    e?.preventDefault();
    if (code.length !== CODE_LENGTH) {
      setError(`Enter all ${CODE_LENGTH} digits.`);
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    const { ok, data } = await post("/api/signup/verify", { code });
    setBusy(false);
    if (!ok) {
      setError(data.message || "We could not check that code. Please try again.");
      if (data.expired) setCooldown(0);
      setCode("");
      codeRef.current?.focus();
      return;
    }
    setAccount(data.account);
    setStep("done");
  }

  function onCodeChange(e) {
    const digits = e.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH);
    setCode(digits);
    setError("");
  }

  if (step === "done") {
    return (
      <Section tone="white">
        <Container width="text" className="text-center">
          <div
            aria-hidden="true"
            className="mx-auto mb-8 flex h-16 w-16 items-center justify-center rounded-full bg-[#0040FF]/10 text-[#0040FF]"
          >
            <ShieldCheck size={30} strokeWidth={2} />
          </div>
          <Heading as="h1" size="lg">You are verified, {account?.name?.split(" ")[0]}.</Heading>
          <Lede className="mt-5">
            Your BitLayerX account is set up and your number {account?.phone} is
            confirmed. We will use it for project updates, quotes and support,
            and nothing else.
          </Lede>
          <div className="mt-10 flex flex-wrap justify-center gap-3">
            <Link
              href="/start-a-project"
              className="inline-flex items-center rounded-full bg-[#0040FF] px-7 py-[0.8rem] text-[1.0625rem] font-medium text-white transition-colors hover:bg-black"
            >
              Start a project
            </Link>
            <Link
              href="/packages"
              className="inline-flex items-center rounded-full border border-black/15 px-7 py-[0.8rem] text-[1.0625rem] font-medium text-[#111111] transition-colors hover:border-black/40"
            >
              See packages and prices
            </Link>
          </div>
        </Container>
      </Section>
    );
  }

  return (
    <>
      <PageHero
        eyebrow="Create an account"
        before="Sign up in"
        highlight="one minute"
        after="."
        lede="Tell us who you are and confirm your mobile number with a one-time code sent by SMS. Verified accounts get project updates, quotes and support from a real person."
      />

      <Section tone="offwhite">
        <Container width="default">
          <div className="grid items-start gap-10 lg:grid-cols-[1.35fr_1fr] lg:gap-16">
            <div className="rounded-2xl border border-black/[0.07] bg-white p-6 sm:p-9">
              <ol className="mb-8 flex items-center gap-3 text-[13px] font-semibold" aria-label="Progress">
                <li className={step === "details" ? "text-[#0040FF]" : "text-[#5E5E5E]"}>
                  <span aria-current={step === "details" ? "step" : undefined}>1. Your details</span>
                </li>
                <li aria-hidden="true" className="h-px w-8 bg-black/15" />
                <li className={step === "code" ? "text-[#0040FF]" : "text-[#5E5E5E]"}>
                  <span aria-current={step === "code" ? "step" : undefined}>2. Verify your phone</span>
                </li>
              </ol>

              {step === "details" && (
                <form onSubmit={requestCode} noValidate>
                  <Heading as="h2" size="md">Your details</Heading>
                  <div className="mt-7 grid gap-5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label htmlFor="name" className={labelCls}>
                        Full name <span className="text-[#0040FF]">*</span>
                      </label>
                      <input id="name" name="name" required autoComplete="name" value={details.name} onChange={update} className={inputCls} placeholder="Adaeze Okafor" />
                    </div>
                    <div>
                      <label htmlFor="email" className={labelCls}>
                        Email <span className="text-[#0040FF]">*</span>
                      </label>
                      <input id="email" name="email" type="email" required autoComplete="email" value={details.email} onChange={update} className={inputCls} placeholder="you@company.com" />
                    </div>
                    <div>
                      <label htmlFor="company" className={labelCls}>Company</label>
                      <input id="company" name="company" autoComplete="organization" value={details.company} onChange={update} className={inputCls} placeholder="Optional" />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="phone" className={labelCls}>
                        Mobile number <span className="text-[#0040FF]">*</span>
                      </label>
                      <div className="flex">
                        <span className="inline-flex items-center rounded-l-xl border border-r-0 border-black/[0.14] bg-[#F4F4F2] px-4 text-[16px] font-medium text-[#111111]">
                          🇳🇬 +234
                        </span>
                        <input
                          id="phone"
                          name="phone"
                          type="tel"
                          inputMode="tel"
                          required
                          autoComplete="tel-national"
                          value={details.phone}
                          onChange={update}
                          className={`${inputCls} rounded-l-none`}
                          placeholder="802 540 1891"
                          aria-describedby="phone-hint"
                        />
                      </div>
                      <p id="phone-hint" className="mt-2 text-[13px] text-[#5E5E5E]">
                        A Nigerian mobile number. We will text it a 6-digit code.
                      </p>
                    </div>
                  </div>

                  <div className="absolute -left-[9999px]" aria-hidden="true">
                    <label htmlFor="website">Do not fill this in</label>
                    <input id="website" name="website" ref={honeypot} tabIndex={-1} autoComplete="off" />
                  </div>

                  <label className="mt-6 flex items-start gap-3 text-[14px] leading-relaxed text-[#5E5E5E]">
                    <input
                      type="checkbox"
                      name="consent"
                      checked={details.consent}
                      onChange={update}
                      className="mt-1 h-4 w-4 shrink-0 accent-[#0040FF]"
                    />
                    <span>
                      I agree to the{" "}
                      <Link href="/terms" className="font-medium text-[#0040FF] underline underline-offset-4">Terms of Service</Link>{" "}
                      and{" "}
                      <Link href="/privacy" className="font-medium text-[#0040FF] underline underline-offset-4">Privacy Policy</Link>, and to
                      receive a one-time verification code by SMS.
                    </span>
                  </label>

                  {error && (
                    <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-[14.5px] text-red-700">
                      {error}
                    </p>
                  )}

                  <button type="submit" disabled={busy} className={`${primaryBtn} mt-7`}>
                    {busy ? "Sending code…" : "Send verification code"}
                  </button>

                  <p className="mt-4 text-[13px] text-[#5E5E5E]">
                    Already working with us?{" "}
                    <Link href="/contact" className="font-medium text-[#0040FF] underline underline-offset-4">Contact your project lead</Link>.
                  </p>
                </form>
              )}

              {step === "code" && (
                <form onSubmit={verify} noValidate>
                  <Heading as="h2" size="md">Enter your code</Heading>
                  <p className="mt-3 text-[15.5px] leading-relaxed text-[#5E5E5E]">
                    We sent a {CODE_LENGTH}-digit code by SMS to{" "}
                    <strong className="text-[#111111]">{maskedPhone}</strong>. It
                    expires in 10 minutes.
                  </p>

                  <label htmlFor="otp" className={`${labelCls} mt-7`}>Verification code</label>
                  <input
                    id="otp"
                    ref={codeRef}
                    name="otp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="\d*"
                    maxLength={CODE_LENGTH}
                    value={code}
                    onChange={onCodeChange}
                    className={`${inputCls} text-center font-mono text-[1.75rem] font-semibold tracking-[0.6em]`}
                    placeholder="••••••"
                    aria-invalid={Boolean(error)}
                  />

                  {error && (
                    <p role="alert" className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-[14.5px] text-red-700">
                      {error}
                    </p>
                  )}
                  {notice && !error && (
                    <p role="status" className="mt-5 rounded-xl bg-[#0040FF]/[0.06] px-4 py-3 text-[14.5px] text-[#0040FF]">
                      {notice}
                    </p>
                  )}

                  <button type="submit" disabled={busy || code.length !== CODE_LENGTH} className={`${primaryBtn} mt-7`}>
                    {busy ? "Checking…" : "Verify and create account"}
                  </button>

                  <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-[14px]">
                    <button
                      type="button"
                      onClick={requestCode}
                      disabled={busy || cooldown > 0}
                      className="font-medium text-[#0040FF] underline underline-offset-4 disabled:cursor-not-allowed disabled:text-[#9A9A9A] disabled:no-underline"
                    >
                      {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStep("details");
                        setError("");
                        setNotice("");
                      }}
                      className="font-medium text-[#5E5E5E] hover:text-[#111111]"
                    >
                      Change number
                    </button>
                  </div>
                </form>
              )}
            </div>

            <aside>
              <h2 className="border-b-2 border-[#111111] pb-3 text-[12px] font-bold uppercase tracking-[0.16em] text-[#111111]">
                How verification works
              </h2>
              <ul className="mt-6 space-y-6">
                {[
                  {
                    icon: MessageSquareText,
                    title: "One text, one code",
                    body: "We send a single 6-digit code to your number. It works once and expires after 10 minutes.",
                  },
                  {
                    icon: Lock,
                    title: "Never share it",
                    body: "BitLayerX staff will never ask you for your code by phone, email or WhatsApp.",
                  },
                  {
                    icon: ShieldCheck,
                    title: "No marketing texts",
                    body: "Your number is used for verification, project updates and support. We do not sell or share it.",
                  },
                ].map(({ icon: Icon, title, body }) => (
                  <li key={title} className="flex gap-4">
                    <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#0040FF]/10 text-[#0040FF]">
                      <Icon size={17} strokeWidth={2} />
                    </span>
                    <div>
                      <p className="text-[15.5px] font-bold text-[#111111]">{title}</p>
                      <p className="mt-1 text-[14.5px] leading-relaxed text-[#5E5E5E]">{body}</p>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="mt-8 rounded-2xl border border-black/[0.07] bg-white p-6 text-[14px] leading-relaxed text-[#5E5E5E]">
                <p className="font-semibold text-[#111111]">BitLayerX Technologies Ltd</p>
                <p className="mt-1">RC 9834403</p>
                <p className="mt-1">6th Avenue, Gwarinpa, Abuja, FCT 900108, Nigeria</p>
                <p className="mt-1">
                  <a href="tel:+2348025401891" className="hover:text-[#0040FF]">+234 802 540 1891</a>
                  {" · "}
                  <a href="mailto:hello@bitlayerx.com" className="hover:text-[#0040FF]">hello@bitlayerx.com</a>
                </p>
              </div>
            </aside>
          </div>
        </Container>
      </Section>
    </>
  );
}
