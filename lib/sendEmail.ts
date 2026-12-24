/** Why an email did not go out, in words of our own. What the service answers never reaches the page. */
export type MailProblem = "setup" | "refused" | "limit" | "unavailable";
export type SendResult = { ok: true } | { ok: false; problem: MailProblem } | { ok: false; busy: true };

const problemOf = (status: number): MailProblem =>
  status === 401 || status === 403 ? "setup" : status === 429 ? "limit" : status >= 400 && status < 500 ? "refused" : "unavailable";

/**
 * One email through Resend. The same key never sends twice within a day, so an
 * answer that got lost can simply be asked for again.
 */
export async function sendEmail(
  email: { key: string; to: string; subject: string; text: string; html: string },
  settings: { apiKey: string; from: string },
  request: typeof fetch = fetch,
): Promise<SendResult> {
  const { key, to, ...content } = email;
  const ask = () => request("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${settings.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ from: settings.from, to: [to], ...content }),
    signal: AbortSignal.timeout(15_000),
  });
  try {
    // Without an answer it may have gone out. An hour from now the email can be another one, so ask at once.
    const response = await ask().catch(ask);
    if (response.ok) return { ok: true };
    const { name } = (await response.json().catch(() => ({}))) as { name?: unknown };
    // The same email is being sent at this moment, and whoever does that will hear how it went.
    if (name === "concurrent_idempotent_requests") return { ok: false, busy: true };
    console.error("An email was refused", response.status, String(name).replace(/[^a-z_]/gi, "").slice(0, 60));
    return { ok: false, problem: problemOf(response.status) };
  } catch {
    return { ok: false, problem: "unavailable" };
  }
}
