import { describe, expect, it } from "vitest";
import { barredPublishingCopy } from "../../../../e2e/test-support/publishingWords";

describe("shared publishing vocabulary helper", () => {
  it("matches whole words, phrases and case without matching larger words", () => {
    expect(barredPublishingCopy(["Campaign and CONVEX", "channel mapping", "dry-run"])).toEqual(["campaign", "channel mapping", "Convex", "dry-run"]);
    expect(barredPublishingCopy(["campaigning, providerless, holdall, receiptbook, shaped"])).toEqual([]);
  });
  it("excludes explicit user and source text while checking adjacent interface words", () => {
    expect(barredPublishingCopy(["Source: The canonical document", "Source count: 3", "Open packet"], ["The canonical document"])).toEqual(["packet"]);
    expect(barredPublishingCopy(["Untitled series", "They land as drafts. Nothing goes out until you schedule it."])).toEqual([]);
  });
});
