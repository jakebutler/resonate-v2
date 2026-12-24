import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ launch: vi.fn(), mint: vi.fn(), write: vi.fn() }));

vi.mock("@playwright/test", () => ({ chromium: { launch: mocks.launch } }));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const stubbed = { ...actual, mkdirSync: vi.fn(), writeFileSync: mocks.write };
  return { ...stubbed, default: stubbed };
});
vi.mock("../../lib/e2eClerkSession", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/e2eClerkSession")>()),
  mintClerkSignInToken: mocks.mint,
}));

import globalSetup from "../../e2e/global-setup";
import { e2eBypassEnv } from "../e2e-bypass.mjs";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("e2e global setup", () => {
  it("does not start a Clerk sign-in under the bypass, even with credentials set", async () => {
    vi.stubEnv("E2E_BYPASS_AUTH", "1");
    vi.stubEnv("CLERK_SECRET_KEY_DEV", "sk_test_example");
    vi.stubEnv("NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY", "pk_test_example");
    vi.stubEnv("E2E_CLERK_USER_ID", "user_example");
    vi.spyOn(console, "warn").mockImplementation(() => {});

    await globalSetup({ projects: [] } as unknown as Parameters<typeof globalSetup>[0]);

    expect(mocks.mint).not.toHaveBeenCalled();
    expect(mocks.launch).not.toHaveBeenCalled();
    expect(JSON.parse(mocks.write.mock.calls[0][1])).toMatchObject({
      status: "unavailable",
      reason: expect.stringContaining("bypass"),
    });
  });
});

describe("e2eBypassEnv", () => {
  it("replaces real credentials and targets with placeholders", () => {
    const env = e2eBypassEnv({
      PATH: "/bin",
      NEXT_PUBLIC_CONVEX_URL: "https://real.convex.cloud",
      NEXT_PUBLIC_CONVEX_SITE_URL: "https://real.convex.site",
      CLERK_SECRET_KEY: "real",
      CLERK_SECRET_KEY_DEV: "real",
      E2E_CLERK_USER_ID: "user_real",
      BASE_URL: "https://real.example",
    });

    expect(env).toMatchObject({
      PATH: "/bin",
      NEXT_PUBLIC_CONVEX_URL: "https://convex.test",
      NEXT_PUBLIC_CONVEX_SITE_URL: "https://convex.test",
      E2E_BYPASS_AUTH: "1",
      NEXT_PUBLIC_E2E_BYPASS_AUTH: "1",
    });
    expect(Object.values(env)).not.toContain("real");
    expect(env).not.toHaveProperty("E2E_CLERK_USER_ID");
    expect(env).not.toHaveProperty("BASE_URL");
  });
});
