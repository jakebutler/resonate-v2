import { expect, it } from "vitest";
import { corvoWritingIssue } from "../../corvoWriting";
import { reviewRevision } from "../guard";
import { detect } from "../patterns";

const corvo = { brand: "corvo" };
const hit = (text: string, id: string) => detect(text, corvo).find(f => f.ruleId === id);

it.each(["We leverage queues.", "Let us delve in.", "A pivotal sprint.", "The vendor landscape shifted.",
  "Our partner ecosystem grew.", "In today's fast-paced world, builds lag."])(
  "requires Corvo drafts to drop banned words without blocking author publishing: %s", text => {
    expect(hit(text, "corvo-banned")).toMatchObject({ severity: "revise", strict: true });
    expect(corvoWritingIssue("corvo", text)).toMatchObject({ blocks: false });
  });

it.each(["A robust cache.", "A seamless handoff.", "We streamlined review.", "Empower the team.",
  "Talk to stakeholders.", "A deep dive on CI.", "At the end of the day, it shipped."])(
  "asks for a rewrite of avoid-list jargon without making it mandatory: %s", text => {
    const finding = hit(text, "corvo-jargon");
    expect(finding).toMatchObject({ severity: "revise" });
    expect(finding?.strict).toBeUndefined();
  });

it("keeps game-changing as the only hard publishing stop", () => {
  expect(corvoWritingIssue("corvo", "A game-changing cache.")).toMatchObject({ blocks: true });
  expect(detect("We leverage a game-changer.", corvo).filter(f => f.severity === "block")).toHaveLength(1);
});

it.each(["Here's the kicker: the cache was cold.", "Here's the thing. Builds were slow.",
  "Builds got faster. And that's how we do CI.", "Builds got faster. Agree?", "Builds got faster. Thoughts? 👇"])(
  "treats stock openers, tagline endings and engagement bait as must-remove: %s", text => {
    expect(detect(text, corvo).some(f => f.strict)).toBe(true);
  });

it("makes inflated significance, promotion and chatbot artifacts must-remove for Corvo only", () => {
  for (const text of ["It plays a pivotal role.", "A revolutionary runner.", "Great question! Builds lag."]) {
    expect(detect(text, corvo).some(f => f.strict)).toBe(true);
    expect(detect(text, { brand: "lower-db" }).some(f => f.strict)).toBe(false);
  }
});

it("keeps the banned words out of drafts for the personal profile too, and stops nothing its author types", () => {
  const personal = { brand: "personal" };
  for (const text of ["We leverage queues.", "A pivotal sprint.", "A game-changer for the harbor."]) {
    expect(detect(text, personal).filter(f => f.strict)).toHaveLength(1);
    expect(corvoWritingIssue("personal", text)).toMatchObject({ blocks: false });
  }
  expect(detect("A robust cache. Here's the kicker: it was cold.", personal).some(f => f.strict)).toBe(false);
  const draft = { content: "We leverage queues at the harbor, and the boats leave on time.", citations: [] };
  const edit = (text: string, before: string, after: string) => reviewRevision(draft, { text, changes: [{ ruleId: "personal-banned", before, after }] }, "personal", []).content;
  expect(edit("We rely on queues at the harbor, and the boats leave on time.", "leverage", "rely on")).toBe("We rely on queues at the harbor, and the boats leave on time.");
  expect(edit("We delve in queues at the harbor, and the boats leave on time.", "leverage", "delve in")).toBe(draft.content);
});

it("flags a contrastive reframe as an opener but only notes it mid-piece", () => {
  expect(hit("It's not just speed, it's trust. We measured both.", "negative-parallel"))
    .toMatchObject({ severity: "revise", strict: true });
  expect(hit("We measured queue time first. The fix was not just caching, it was ordering.", "negative-parallel"))
    .toMatchObject({ severity: "note" });
});

it("allows about one em dash per 200 words for Corvo", () => {
  const words = Array.from({ length: 200 }, (_, i) => "word" + i).join(" ");
  const text = words + " — one. Two — three.";
  expect(detect(text, corvo).filter(f => f.ruleId === "dash-density")).toHaveLength(1);
  expect(detect(text, { brand: "personal" }).filter(f => f.ruleId === "dash-density")).toHaveLength(0);
});

it("flags a single em dash in a short Corvo post", () => {
  const text = "The new kiln fires faster—it also uses more gas.";
  expect(hit(text, "dash-density")).toMatchObject({ severity: "revise", excerpt: "—" });
  expect(detect(text, { brand: "personal" }).filter(f => f.ruleId === "dash-density")).toHaveLength(0);
});

it("asks Corvo drafts to vary uniform rhythm", () => {
  expect(hit("We sew. They mend. I stitch. We hem.", "sentence-rhythm")).toMatchObject({ severity: "revise" });
});

it("flags broetry but leaves an occasional standalone line alone", () => {
  const broetry = Array.from({ length: 6 }, (_, i) => "Line number " + i + " stands alone.").join("\n\n");
  expect(hit(broetry, "corvo-broetry")).toMatchObject({ strict: true });
  expect(hit("A longer opening paragraph sets the scene for the reader here.\n\nOne punchline.\n\nThen we explain why it matters in a full paragraph.", "corvo-broetry")).toBeUndefined();
});

it("keeps the original draft when a must-remove phrase survives the edit", () => {
  const draft = { content: "We leverage a cold cache. It cut builds from 41 to 12 minutes.", citations: [] };
  const kept = "We leverage a warm cache. It cut builds from 41 to 12 minutes.";
  const changes = [{ ruleId: "corvo-banned", before: "cold", after: "warm" }];
  expect(reviewRevision(draft, { text: kept, changes }, "corvo", []).humanizer).toMatchObject({
    applied: false, rejectedReason: expect.stringMatching(/never uses/),
  });
  const fixed = "We use a cold cache. It cut builds from 41 to 12 minutes.";
  expect(reviewRevision(draft, { text: fixed, changes: [{ ruleId: "corvo-banned", before: "leverage", after: "use" }] },
    "corvo", []).humanizer.applied).toBe(true);
});
