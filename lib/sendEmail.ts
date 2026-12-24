export type SendResult = { ok: true } | { ok: false; problem: string };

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
  try {
    const response = await request("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${settings.apiKey}`, "Content-Type": "application/json", "Idempotency-Key": key },
      body: JSON.stringify({ from: settings.from, to: [to], ...content }),
      signal: AbortSignal.timeout(15_000),
    });
    if (response.ok) return { ok: true };
    const { name } = (await response.json().catch(() => ({}))) as { name?: unknown };
    // This key was used before with other words, so an earlier try did arrive.
    if (name === "invalid_idempotent_request") return { ok: true };
    return { ok: false, problem: `${response.status} ${typeof name === "string" ? name.slice(0, 60) : "error"}` };
  } catch {
    return { ok: false, problem: "no answer" };
  }
}
