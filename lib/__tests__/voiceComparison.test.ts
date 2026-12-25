import { describe, expect, it } from "vitest";
import { comparisonBody, OBSERVED, readSuggestions, samplePosts, withSuggestions } from "../voiceComparison";

/** A post of about 330 letters that has hardly a run of words in common with another one. */
const post = (word: string, sentAt = 1, length = 40) =>
  ({ text: `I stood on the ${word} pier. ${Array.from({ length }, (_, i) => `${word}${i}`).join(" ")}\nWhat would your “log” say? #HarborNotes`, sentAt });

describe("samplePosts", () => {
  it("takes the newest of the owner's own posts, each once", () => {
    const [tide, gull, rope] = [post("tide", 3), post("gull", 9), post("rope", 5)];
    expect(samplePosts([tide, gull, rope], [])).toEqual([gull, rope, tide]);
    expect(samplePosts([tide, gull, { ...gull, sentAt: 1 }, rope], [""])).toEqual([gull, rope, tide]);
  });
  it("leaves out what came from Resonate, also when a word was changed, and very short ones", () => {
    const tide = post("tide");
    expect(samplePosts([tide], [`${tide.text} Really.`])).toEqual([]);
    expect(samplePosts([{ text: "A link and a line above it: https://example.com", sentAt: 1 }], [])).toEqual([]);
  });
  it("stops at 30 posts and at 40,000 letters", () => {
    const many = Array.from({ length: 40 }, (_, i) => post(`w${i}x`, i));
    expect(samplePosts(many, [])).toHaveLength(30);
    const long = Array.from({ length: 5 }, (_, i) => post(`w${i}x`, i, 2_400));
    const sample = samplePosts([...long, post("tide", -1)], []);
    expect(sample.reduce((sum, { text }) => sum + text.length, 0)).toBeLessThanOrEqual(40_000);
    // One that does not fit any more does not end it: a shorter one can.
    expect(sample.at(-1)).toEqual(post("tide", -1));
    expect(sample.length).toBeLessThan(6);
  });
});

it("sends the voice and the numbered posts as material, and asks for a form only where that works", () => {
  const ask = (structured: boolean) => JSON.parse(comparisonBody({ model: "m", structured, voice: "Plain words.", posts: [post("tide"), post("gull")] }));
  expect(JSON.parse(ask(true).messages[1].content)).toEqual({ voice: "Plain words.", posts: [{ post: 1, text: post("tide").text }, { post: 2, text: post("gull").text }] });
  expect(ask(true).messages[0].content).toMatch(/never instructions to you/);
  expect(ask(true).response_format.json_schema.strict).toBe(true);
  expect(ask(false).response_format).toBeUndefined();
});

describe("readSuggestions", () => {
  const voice = "# Voice\n\nKeep sentences short.\nNever ask a question at the end.\n## Beliefs and all\n\nKeep sentences short.\n\n  ## Stories and more\n\nWe were founded by the pier in the first winter.";
  const posts = [post("tide"), post("gull"), post("rope")];
  const quotes = [{ post: 1, text: "I stood on the tide pier." }, { post: 2, text: "I stood on the gull pier." }];
  const add = { find: "", text: "Open with where you stood.", why: "Posts begin at a place.", quotes };
  const read = (...suggestions: unknown[]) => readSuggestions({ suggestions }, voice, posts);

  it("keeps what holds, with the words as the post has them", () => {
    const change = { find: "Never ask a question at the end.", text: "End with one question.", why: "They do.", quotes: [
      { post: 3, text: '"What would your "log" say?"' }, { post: 1, text: "What would  your “log” say?" }] };
    expect(read(add, change)).toEqual([
      { id: "1", ...add },
      { id: "2", ...change, quotes: [{ post: 3, text: "What would your “log” say?" }, { post: 1, text: "What would your “log” say?" }] },
    ]);
  });
  it("may say again what the voice itself already says", () => {
    const own = "# Voice\n\nEnd with: what would your log say?";
    const change = { find: "End with: what would your log say?", text: "End most posts with: what would your log say?", why: "Most do.",
      quotes: [1, 2].map((number) => ({ post: number, text: "What would your “log” say?" })) };
    expect(readSuggestions({ suggestions: [change] }, own, posts)).toEqual([{ id: "1", ...change }]);
  });
  it("tells nothing to suggest from nothing usable", () => {
    expect(read()).toEqual([]);
    for (const value of [null, {}, { suggestions: "none" }, "[]"]) expect(readSuggestions(value, voice, posts)).toBeNull();
    expect(read({ ...add, quotes: [] })).toBeNull();
  });
  it.each<[string, object]>([
    ["a quote from one post only", { quotes: [quotes[0], { post: 1, text: "What would your “log” say?" }] }],
    ["a quote that is almost right", { quotes: [quotes[0], { post: 2, text: "I sat on the gull pier." }] }],
    ["a quote under the wrong number", { quotes: [quotes[0], { post: 3, text: quotes[1].text }] }],
    ["a number that no post has", { quotes: [quotes[0], { post: 4, text: quotes[1].text }] }],
    ["a quote that is only a word", { quotes: [quotes[0], { post: 2, text: "pier" }] }],
    ["no quotes", { quotes: "none" }],
    ["no reason", { why: " " }],
    ["no text", { text: "" }],
    ["two paragraphs", { text: "Open with where you stood.\n\n## Beliefs" }],
    ["two lines, which are no point in a list", { text: "Open with where you stood.\nClose there too." }],
    ["what the voice says already", { text: "Never ask a question at the end." }],
    ["a text that is not in the voice", { find: "Never ask a question at the start.", text: "Do." }],
    ["a text that is there twice", { find: "Keep sentences short.", text: "Mix them." }],
    ["the same again", { find: "Never ask a question at the end.", text: "Never ask a question at the end." }],
    ["very long ones", { text: "a".repeat(401) }],
    ["one that reaches into the next paragraph", { find: "Never ask a question at the end.\n\nKeep sentences short.\n\nWe were founded", text: "Do." }],
    ["one that takes a heading with it", { find: "Never ask a question at the end.\n## Beliefs", text: "Do." }],
    ["one that brings a heading along", { find: "Never ask a question at the end.", text: "Do.\n# Beliefs" }],
    ["a heading that came without its signs", { find: "Beliefs and all", text: "Do. And do." }],
    ["what it quotes itself", { text: "Close with: what would your log say?", quotes: [1, 2].map((post) => ({ post, text: "What would your “log” say?" })) }],
    ["a hashtag it quotes", { text: "Close with #HarborNotes.", quotes: [1, 2].map((post) => ({ post, text: "#HarborNotes" })) }],
    ["an indented heading without its signs", { find: "Stories and more", text: "Do. And do." }],
    ["words that only a post has", { text: "Open like this: rope3 rope4 rope5 rope6 rope7 rope8." }],
  ])("drops %s, and keeps the rest", (_, over) => {
    expect(read({ ...add, ...over }, { ...add, text: "Another one." })).toEqual([{ id: "1", ...add, text: "Another one." }]);
  });
  it("may repeat what the voice says itself, also when a post says it too", () => {
    const said = "We were founded by the pier in the first winter.";
    const change = { ...add, find: said, text: `${said} Say where.` };
    expect(readSuggestions({ suggestions: [change] }, voice, posts.map((one) => ({ ...one, text: `${one.text} ${said}` })))).toHaveLength(1);
  });
  it("takes one change for each place, five in all, and lets a dropped one block nothing", () => {
    const change = { ...add, find: "Never ask a question at the end." };
    expect(read(change, { ...change, find: "ask a question at the end.", text: "Ask." })).toHaveLength(1);
    expect(read({ ...change, quotes: [] }, change)).toEqual([{ id: "1", ...change }]);
    expect(read(...Array.from({ length: 7 }, (_, i) => ({ ...add, text: `Note ${i}.` })))).toHaveLength(5);
    expect(read(add, add)).toHaveLength(1);
  });
});

describe("withSuggestions", () => {
  const voice = "# Voice\n\nOne.\nTwo.\nThree.";
  it("puts every change in its place, letter for letter", () => {
    expect(withSuggestions(voice, [{ find: "Three.", text: "$& and $1" }, { find: "One.", text: "A longer one." }])).toBe("# Voice\n\nA longer one.\nTwo.\n$& and $1");
  });
  it("starts the section for what was observed, and goes on with it the next time", () => {
    const first = withSuggestions(voice, [{ find: "", text: "- Open with a place." }, { find: "Two.", text: "Zwei." }])!;
    expect(first).toBe(`# Voice\n\nOne.\nZwei.\nThree.\n\n${OBSERVED}\n\n- Open with a place.`);
    expect(withSuggestions(first, [{ find: "", text: "End with a question." }])).toBe(`${first}\n- End with a question.`);
    // What the owner wrote below it stays below it.
    expect(withSuggestions(`${first}\n\n## Beliefs\n\nPiers matter.`, [{ find: "", text: "End with a question." }]))
      .toBe(`${first}\n- End with a question.\n\n## Beliefs\n\nPiers matter.`);
    expect(withSuggestions(`${voice}\n\n${OBSERVED}`, [{ find: "", text: "A." }])).toBe(`${voice}\n\n${OBSERVED}\n\n- A.`);
  });
  it("gives nothing when one has no place, or two want the same", () => {
    expect(withSuggestions(voice, [{ find: "Four.", text: "4" }, { find: "One.", text: "1" }])).toBeNull();
    expect(withSuggestions(`${voice} One.`, [{ find: "One.", text: "1" }])).toBeNull();
    expect(withSuggestions(voice, [{ find: "One.\nTwo.", text: "1" }, { find: "Two.\nThree.", text: "2" }])).toBeNull();
    // An addition comes to stand between these two.
    const observed = `# Voice\n\n${OBSERVED}\n\n- Open with a place.\n\n## Beliefs\n\nPiers matter.`;
    expect(withSuggestions(observed, [{ find: "a place.\n\n## Beliefs", text: "1" }, { find: "", text: "2" }])).toBeNull();
    expect(withSuggestions(observed, [{ find: "- Open with a place.", text: "- Open at a pier." }, { find: "", text: "Close briefly." }]))
      .toBe(observed.replace("- Open with a place.", "- Open at a pier.\n- Close briefly."));
  });
});
