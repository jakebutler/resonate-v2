import { expect, it, vi } from "vitest";
import { sendEmail } from "../sendEmail";

const email = { key: "feed-1", to: "me@example.com", subject: "Hello", text: "Hello", html: "<p>Hello</p>" };
const send = (answer: () => Response | Promise<Response>) => {
  const request = vi.fn(async (..._: Parameters<typeof fetch>) => answer());
  return { request, result: sendEmail(email, { apiKey: "secret", from: "Queue <queue@example.com>" }, request as typeof fetch) };
};

it("sends one email under its own key", async () => {
  const { request, result } = send(() => Response.json({ id: "one" }));
  expect(await result).toEqual({ ok: true });
  const [url, init] = request.mock.calls[0];
  expect(url).toBe("https://api.resend.com/emails");
  expect(init).toMatchObject({ method: "POST", headers: { Authorization: "Bearer secret", "Idempotency-Key": "feed-1" } });
  expect(JSON.parse(String(init!.body))).toEqual({
    from: "Queue <queue@example.com>", to: ["me@example.com"], subject: "Hello", text: "Hello", html: "<p>Hello</p>",
  });
});

it("asks once more, for the same email, when an answer gets lost", async () => {
  let calls = 0;
  const { request, result } = send(() => (calls++ ? Response.json({ id: "one" }) : Promise.reject(new Error("timeout"))));
  expect(await result).toEqual({ ok: true });
  const [first, second, ...more] = request.mock.calls.map(([, init]) => [init!.headers, init!.body]);
  expect(second).toEqual(first);
  expect(more).toEqual([]);
});

it.each([
  ["a try that is still running", () => Response.json({ name: "concurrent_idempotent_requests" }, { status: 409 }), { ok: false, busy: true }],
  ["a refusal", () => Response.json({ name: "validation_error", message: "secret details" }, { status: 422 }), { ok: false, problem: "refused" }],
  ["a sender that is not set up", () => Response.json({ name: "validation_error" }, { status: 403 }), { ok: false, problem: "setup" }],
  ["too many emails", () => Response.json({ name: "daily_quota_exceeded" }, { status: 429 }), { ok: false, problem: "limit" }],
  ["an answer nobody can read", () => new Response("<html>", { status: 502 }), { ok: false, problem: "unavailable" }],
  ["no answer", () => Promise.reject(new Error("timeout")), { ok: false, problem: "unavailable" }],
])("knows what %s means, without repeating what the service wrote", async (_, answer, expected) => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await send(answer).result).toEqual(expected);
  expect(JSON.stringify(error.mock.calls)).not.toMatch(/secret|html/);
  error.mockRestore();
});
