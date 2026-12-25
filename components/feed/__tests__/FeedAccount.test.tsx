import { render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { FeedAccount } from "../FeedAccount";
import type { Overview } from "../types";

const fx = vi.hoisted(() => ({ answers: {} as Record<string, unknown> }));
vi.mock("convex/react", () => ({
  useQuery: (ref: Parameters<typeof getFunctionName>[0]) => fx.answers[getFunctionName(ref)],
  useMutation: () => vi.fn(), useAction: () => vi.fn(),
}));
const page = { accountName: "Harbor team", canEdit: true, now: 1, buffer: null, cadence: { perWeek: 3, weekdays: [2], time: "09:00", timezone: "UTC", saved: true } } as unknown as Overview;
const link = (over: object = {}) => {
  render(<FeedAccount brandId="corvo" page={{ ...page, ...over }} onForm={() => {}} />);
  return screen.queryByRole("link", { name: "Compare your voice with these posts" });
};
beforeEach(() => { fx.answers = {
  "linkedInHistory:status": { running: false, completeAt: 1, problem: null },
  "accessGrants:myGrants": { grants: [{ capability: "voice:edit", scope: "corvo" }] },
  "voice:listForBrand": [{ chosen: false }, { chosen: true }],
}; });

it("leads to the chosen voice, and back to this account", () => {
  expect(link()).toHaveAttribute("href", "/settings/voice?brand=corvo&open=chosen&return=%2Fqueue%3FbrandId%3Dcorvo");
});
it.each<[string, object, object?]>([
  ["no voice is chosen", { "voice:listForBrand": [{ chosen: false }] }],
  ["the voice of this brand cannot be changed", { "accessGrants:myGrants": { grants: [{ capability: "voice:edit", scope: "personal" }, { capability: "other", scope: "corvo" }] } }],
  ["no account is linked", { "linkedInHistory:status": null }],
  ["it is still being read", { "voice:listForBrand": undefined }],
  ["this is somebody else's account", {}, { canEdit: false }],
])("leads nowhere when %s", (_, answers, over) => {
  Object.assign(fx.answers, answers);
  expect(link(over)).toBeNull();
});

it("says what counts for the rhythm of the personal profile", () => {
  const rhythm = (brandId: "corvo" | "personal") => {
    const ui = render(<FeedAccount brandId={brandId} page={{ ...page, cadence: { ...page.cadence, perWeek: 1, weekdays: [3, 4] } }} onForm={() => {}} />);
    const text = screen.getByText(/^1 post a week/).textContent;
    ui.unmount();
    return text;
  };
  expect(rhythm("personal")).toBe("1 post a week, on Wednesday or Thursday at 9:00 AM (UTC time). Only posts about an article count here. Whatever else you post is extra.");
  expect(rhythm("corvo")).toBe("1 post a week, on Wednesday or Thursday at 9:00 AM (UTC time).");
});
