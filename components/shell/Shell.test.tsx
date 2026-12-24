import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@clerk/nextjs", () => ({
  UserButton: () => <div data-testid="clerk-user-button" />,
}));
vi.mock(
  "next/link",
  () =>
    ({
      default: ({
        href,
        children,
        ...rest
      }: {
        href: string;
        children: React.ReactNode;
        [key: string]: unknown;
      }) => (
        <a href={href} {...rest}>
          {children}
        </a>
      ),
    }) as const
);

const fx = vi.hoisted(() => ({ signedIn: true, waiting: undefined as unknown, count: vi.fn() }));
vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isAuthenticated: fx.signedIn }),
  useMutation: () => fx.count,
  useQueries: (queries: Record<string, unknown>) => Object.fromEntries(Object.keys(queries).map((key) => [key, fx.waiting])),
}));

async function importShell() {
  return await import("@/components/shell/Shell");
}

function stubBypass() {
  vi.stubEnv("E2E_BYPASS_AUTH", "1");
  vi.stubEnv("NEXT_PUBLIC_E2E_BYPASS_AUTH", "");
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("CONVEX_CLOUD_URL", "");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("Shell E2E_BYPASS_AUTH failsafe", () => {
  it("renders the bypass indicator instead of the Clerk control when the bypass is enabled in dev", async () => {
    stubBypass();
    const { Shell } = await importShell();
    render(<Shell activeSurface="calendar">content</Shell>);
    expect(screen.getByLabelText("Signed in (E2E bypass)")).toBeDefined();
    expect(screen.queryByTestId("clerk-user-button")).toBeNull();
  });

  it("renders the Clerk control when the bypass flag is unset", async () => {
    stubBypass();
    vi.stubEnv("E2E_BYPASS_AUTH", "");
    const { Shell } = await importShell();
    render(<Shell activeSurface="calendar">content</Shell>);
    expect(screen.getByTestId("clerk-user-button")).toBeDefined();
  });

  it("fails closed to the Clerk control when VERCEL_ENV is production", async () => {
    stubBypass();
    vi.stubEnv("VERCEL_ENV", "production");
    const { Shell } = await importShell();
    render(<Shell activeSurface="calendar">content</Shell>);
    expect(screen.getByTestId("clerk-user-button")).toBeDefined();
    expect(screen.queryByLabelText("Signed in (E2E bypass)")).toBeNull();
  });

  it("fails closed to the Clerk control when the server points at the production Convex deployment", async () => {
    stubBypass();
    vi.stubEnv("CONVEX_CLOUD_URL", "https://healthy-platypus-553.convex.cloud");
    const { Shell } = await importShell();
    render(<Shell activeSurface="calendar">content</Shell>);
    expect(screen.queryByLabelText("Signed in (E2E bypass)")).toBeNull();
  });
});

describe("the count beside Queue", () => {
  const link = async (waiting: unknown, signedIn = true) => {
    Object.assign(fx, { waiting, signedIn });
    const { Shell } = await importShell();
    const ui = render(<Shell activeSurface="calendar">content</Shell>);
    const found = screen.getByRole("link", { name: /^Queue/ });
    const said = [found.getAttribute("href"), found.textContent];
    ui.unmount();
    return said;
  };
  it("adds up every account, and says it in words too", async () => {
    expect(await link([{ brandId: "corvo", waiting: 3, old: false }, { brandId: "personal", waiting: 2, old: false }])).toEqual(["/queue", "Queue5 (5 posts need you)"]);
    expect(await link([{ brandId: "corvo", waiting: 1 }])).toEqual(["/queue", "Queue1 (1 post needs you)"]);
    expect((await link([{ brandId: "corvo", waiting: 240 }]))[1]).toBe("Queue99+ (240 posts need you)");
  });
  it("shows no number when there is nothing to do, or nobody knows", async () => {
    for (const waiting of [[], [{ brandId: "corvo", waiting: 0 }], undefined, new Error("offline")]) expect((await link(waiting))[1]).toBe("Queue");
    expect((await link([{ brandId: "corvo", waiting: 3 }], false))[1]).toBe("Queue");
  });

  describe("after a change", () => {
    const fresh = [{ brandId: "corvo", waiting: 3, old: false }, { brandId: "personal", waiting: 1, old: false }];
    const old = [{ ...fresh[0], old: true }, fresh[1]];
    const hide = (hidden: boolean) => { vi.spyOn(document, "hidden", "get").mockReturnValue(hidden); document.dispatchEvent(new Event("visibilitychange")); };
    const wait = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
    const open = async () => {
      vi.useFakeTimers({ now: Date.parse("2035-02-05T17:00:00Z") });
      fx.count.mockReset().mockResolvedValue(null);
      Object.assign(fx, { waiting: fresh, signedIn: true });
      const { Shell } = await importShell();
      const ui = render(<Shell activeSurface="calendar">content</Shell>);
      return { ui, now: (waiting: unknown) => { fx.waiting = waiting; ui.rerender(<Shell activeSurface="calendar">content</Shell>); } };
    };
    const said = () => screen.getByRole("link", { name: /^Queue/ }).textContent;
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

    it("has the server count again after a few quiet seconds, and says that it does", async () => {
      const { now } = await open();
      await wait(120);
      expect(fx.count).not.toHaveBeenCalled();
      now(old);
      expect(said()).toBe("Queue4 (counting again)");
      await wait(4);
      expect(fx.count).not.toHaveBeenCalled();
      await wait(2);
      expect(fx.count).toHaveBeenCalledExactlyOnceWith({ brandId: "corvo", timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, onlyIfOld: true });
      now(fresh);
      expect(said()).toBe("Queue4 (4 posts need you)");
    });
    it("counts at most once a minute, however much changes, and tries again after a failure", async () => {
      const { now } = await open();
      fx.count.mockRejectedValue(new Error("offline"));
      now(old);
      await wait(6);
      expect(fx.count).toHaveBeenCalledOnce();
      now(fresh);
      now(old);
      await wait(50);
      expect(fx.count).toHaveBeenCalledOnce();
      await wait(12);
      expect(fx.count).toHaveBeenCalledTimes(2);
      await wait(61);
      expect(fx.count).toHaveBeenCalledTimes(3);
    });
    it("does not ask again on coming back to the tab while the first answer is on its way", async () => {
      const { now } = await open();
      fx.count.mockReturnValue(new Promise(() => {}));
      now(old);
      await wait(6);
      expect(fx.count).toHaveBeenCalledOnce();
      hide(true);
      hide(false);
      await wait(50);
      expect(fx.count).toHaveBeenCalledOnce();
      await wait(10);
      expect(fx.count).toHaveBeenCalledTimes(2);
    });
    it("leaves it alone in a tab nobody looks at, and when the page is left", async () => {
      const { ui, now } = await open();
      hide(true);
      now(old);
      await wait(300);
      expect(fx.count).not.toHaveBeenCalled();
      hide(false);
      await wait(6);
      expect(fx.count).toHaveBeenCalledOnce();
      ui.unmount();
      hide(false);
      await wait(300);
      expect(fx.count).toHaveBeenCalledOnce();
    });
  });
});
