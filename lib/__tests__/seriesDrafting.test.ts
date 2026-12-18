import { expect, it } from "vitest";
import { buildSeriesRequests, inputBudget, parseDraft, parseOutline } from "../seriesDrafting";

const first = "corpus://corvo/fiction#excerpt-1";
const second = "corpus://corvo/fiction#excerpt-2";
const excluded = "corpus://corvo/fiction#excerpt-3";
const context = {
  model: "example-model", title: "Kites", channel: "x", voice: '“風” 🌿\n"String"',
  parts: [
    { seq: 1, partId: "a", title: "Hidden title", angle: "Hidden angle", excerptCitations: [first, excluded] },
    { seq: 2, partId: "b", title: "Manual", angle: "User angle" },
    { seq: 3, partId: "c", title: "Other", excerptCitations: [second] },
  ],
  passages: [
    { citation: first, text: "Flying", provenance: "Wet field" },
    { citation: second, text: "Landing", provenance: "Grass" },
  ],
};

it("constructs safe ordered requests with the exact wire bytes, including repeated outline, voice and instructions", () => {
  for (const kind of ["outline", "drafts"] as const) {
    const calls = buildSeriesRequests(context, kind);
    expect(calls).toHaveLength(kind === "outline" ? 1 : 3);
    for (const { body } of calls) {
      expect(body).not.toMatch(/Hidden|excerpt-3/);
      expect(body).toContain("Manual");
      const payload = JSON.parse(body);
      expect(payload.messages[0].content).toContain("JSON");
      expect(JSON.parse(payload.messages[1].content)).toMatchObject({
        voice: context.voice, title: "Kites", channel: "x", partCount: 3,
      });
    }
    const bytes = calls.map(call => Buffer.byteLength(call.body));
    expect(inputBudget(calls)).toMatchObject({
      requestBytes: bytes, totalBytes: bytes.reduce((a,b) => a+b), tooLarge: false,
    });
    if (kind === "drafts") {
      expect(calls.map(call => call.offered)).toEqual([[first], [], [second]]);
      expect(calls[0].body).not.toMatch(/Landing|Grass/);
      expect(calls[1].body).not.toMatch(/Flying|Landing|Grass|Wet field/);
    } else {
      expect(calls[0].offered).toEqual([first, second]);
      expect(calls[0].body).toContain("Wet field");
    }
  }
});

it("admits exactly the per-call and run limits and refuses either limit plus one UTF-8 byte", () => {
  const pad = (size: number) => {
    const request = (voice: string) => buildSeriesRequests({ ...context, voice }, "outline")[0];
    return request(context.voice + "x".repeat(size - Buffer.byteLength(request(context.voice).body)));
  };
  const max = pad(200_000);
  expect(inputBudget([max])).toMatchObject({ tooLarge: false, totalBytes: 200_000 });
  expect(inputBudget([pad(200_001)])).toMatchObject({ tooLarge: true, totalBytes: 200_001 });
  const full = Array(5).fill(max);
  expect(inputBudget(full)).toMatchObject({ tooLarge: false, totalBytes: 1_000_000 });
  expect(inputBudget([...full.slice(1), pad(190_000), pad(10_001)])).toMatchObject({
    tooLarge: true, totalBytes: 1_000_001,
  });
});

it("validates every field in first-use order and uses the plan's Unicode code point limits", () => {
  const part = { title: "🌿".repeat(200), angle: "🌱".repeat(600), citations: [first] };
  const parse = (changes: object) => parseOutline({ parts: [{ ...part, ...changes }] }, 1, [first, second]);
  expect(parse({})).toMatchObject([{ title: part.title, angle: part.angle, citations: [first] }]);
  expect(parse({ citations: [] })).toBeNull();
  expect(parse({ title: "one [" + second + "]", angle: first + ".", citations: [second] }))
    .toMatchObject([{ citations: [second, first] }]);
  for (const changes of [
    { title: part.title + "!" }, { angle: part.angle + "!" }, { angle: " " },
    { title: excluded }, { angle: "[" + excluded + "]" }, { citations: [excluded] },
    { citations: null }, { title: "[TITLE: fill]" }, { angle: "[ANGLE: fill]" },
    { extra: excluded },
  ]) expect(parse(changes)).toBeNull();
});

it("lifts markers from every returned field, deduplicates citations and keeps only clean post copy", () => {
  const parse = (changes: object) => parseDraft({ content: "Fly.", citations: [], ...changes }, [first, second]);
  expect(parse({})).toEqual({ content: "Fly.", citations: [] });
  expect(parse({ content: " Fly [" + second + "]. ", title: "Lift [" + first + "]", citations: [second] }))
    .toEqual({ content: "Fly.", citations: [second, first] });
  for (const field of ["title", "firstComment", "linkedinFirstComment"]) {
    expect(parse({ [field]: "Lift [" + first + "]" })).toEqual({ content: "Fly.", citations: [first] });
    expect(parse({ [field]: "Lift [" + excluded + "]" })).toBeNull();
    expect(parse({ [field]: "Lift " + excluded })).toBeNull();
  }
  for (const changes of [
    { content: "  " }, { content: "[" + first + "]" }, { content: "Fly " + first },
    { content: "[TITLE: here]" }, { content: "Fly {{later}}" }, { content: "See http://localhost:3000" },
    { content: "Fly [" + excluded + "]" }, { firstComment: "[TODO: here]" }, { title: 4 },
    { citations: [excluded] }, { citations: null }, { citations: [false] }, { extra: { label: excluded } },
  ]) expect(parse(changes)).toBeNull();
  expect(parseDraft({ content: "Fly." }, [])).toBeNull();
  expect(parseDraft(null, [])).toBeNull();
});

it.each([["linkedin", "LinkedIn feed post"], ["linkedin-article", "long-form LinkedIn article"], ["corvo-blog", "blog article"]])("instructs the model about %s and scopes editorial rules to the brand", (channel, expected) => {
  const prompt = (brandId: string) => JSON.parse(buildSeriesRequests({ ...context, structured: true, channel, brandId }, "drafts")[0].body).messages[0].content;
  expect(prompt("corvo")).toContain(expected);
  expect(prompt("corvo")).toContain("Never write game-changing");
  expect(prompt("personal")).not.toContain("Never write game-changing");
});
