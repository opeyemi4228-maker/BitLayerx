import { append, newId } from "@/lib/store";

/**
 * Accounts created on the sign-up page, each with a phone number verified by
 * SMS code.
 *
 * Same durability rules as leads (see lib/leads.js): logged first, written to
 * the local store, and forwarded to LEAD_WEBHOOK_URL when it is set, because
 * the local file does not survive on a serverless host.
 */
export async function saveAccount(input) {
  const account = {
    id: newId("acct"),
    createdAt: new Date().toISOString(),
    ...input,
  };

  console.log("[ACCOUNT]", JSON.stringify(account));

  const persisted = append("accounts", account);

  let forwarded = false;
  const url = process.env.LEAD_WEBHOOK_URL;
  if (url) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text:
            `New verified sign-up: ${account.name} (${account.email})\n` +
            `Phone: ${account.phone} (verified by SMS)\n` +
            `Company: ${account.company || "not stated"}`,
          account,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      forwarded = res.ok;
    } catch {
      forwarded = false;
    }
  }

  return { account, persisted, forwarded };
}
