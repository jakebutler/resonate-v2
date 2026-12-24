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

it.each([
  ["an earlier try that did arrive", () => Response.json({ name: "invalid_idempotent_request" }, { status: 409 }), { ok: true }],
  ["a try that is still running", () => Response.json({ name: "concurrent_idempotent_requests" }, { status: 409 }), { ok: false, problem: "409 concurrent_idempotent_requests" }],
  ["a refusal", () => Response.json({ name: "validation_error", message: "secret details" }, { status: 422 }), { ok: false, problem: "422 validation_error" }],
  ["an answer nobody can read", () => new Response("<html>", { status: 502 }), { ok: false, problem: "502 error" }],
  ["no answer", () => Promise.reject(new Error("timeout")), { ok: false, problem: "no answer" }],
])("knows what %s means", async (_, answer, expected) => {
  expect(await send(answer).result).toEqual(expected);
});
