import { describe, expect, it } from "vitest";
import { articleSections, plainText, topicWords, usedShares } from "../angles";
import { draftChecks } from "../draftChecks";
import { checkNewPost, likeness, newPostBody, problemWords, withArticleLink, wordsOff } from "../newPost";

const words = (text: string, count = 50) => Array.from({ length: count }, (_, index) => `${text}${index % 7 ? "" : "."}`).join(" ");
const markdown = `---
title: Harbor
---
# Harbor
The tide comes in twice. ${words("tide")}

## How we *logged* it ##
We wrote **214** entries in [a book](https://example.com/book). ${words("logbook")}
![A pier](https://example.com/pier.png)

\`\`\`sh
## not a heading
echo 999
\`\`\`

### A smaller heading
- One item about ${words("lantern")}

## Too short
Only this.

## Sources
${words("citation")}
`;

describe("the parts of an article", () => {
  it("are its main headings with enough text, readable and in order", () => {
    const sections = articleSections(markdown);
    expect(sections.map(({ heading }) => heading)).toEqual(["How we logged it"]);
    expect(sections[0].text).toMatch(/^We wrote 214 entries in a book\./);
    expect(sections[0].text).toContain("One item about lantern");
    expect(sections[0].text).not.toMatch(/https?:|\*|```|not a heading|999|pier/);
    // Two parts can have the same heading.
    const twice = articleSections(`## Limits\n${words("one")}\n## Limits\n${words("two")}`);
    expect(new Set(twice.map(({ key }) => key)).size).toBe(2);
    expect(articleSections("No headings, and short.")).toEqual([]);
    // Many short parts are still something to write about. Its sources are not.
    const short = articleSections(`## One\n${words("one", 25)}\n## Two\n${words("two", 25)}\n## Sources\n${words("cited", 25)}`);
    expect(short).toEqual([{ key: "0:The article", heading: "The article", text: expect.stringMatching(/^one[\s\S]*two/) }]);
    expect(short[0].text).not.toContain("cited");
    expect(articleSections(`# Title\n${words("tide")}`).map(({ heading }) => heading)).toEqual(["The article"]);
  });
  it("keeps underscores and stars that are not marks", () => {
    expect(plainText("Set feed_watch_ms to 2 * 3, _really_.")).toBe("Set feed_watch_ms to 2 * 3, really.");
  });
  it("count as told by the words that only they use", () => {
    const sections = articleSections(`## Keel\nEvery harbor boat has a keel and ballast. ${words("harbor")}\n## Sail\nEvery harbor boat has canvas and rigging. ${words("harbor")}`);
    expect(usedShares(sections, ["Our harbor boat has a new keel, with ballast."])).toEqual([1, 0]);
    expect(usedShares(sections, [])).toEqual([0, 0]);
    // Shared words alone say nothing.
    expect(usedShares(sections, ["Every harbor boat."])).toEqual([0, 0]);
  });
});

it("finds texts about the same subject by their rare words", () => {
  const [tide, tides, lamp, other] = ["harbor tide tables moon", "harbor tide moon charts", "harbor lamp glass", "harbor wind"].map(topicWords);
  const alike = likeness([tide, tides, lamp, other]);
  expect(alike(tide, tides)).toBeGreaterThan(0.35);
  // Only a word that every text has.
  expect(alike(tide, lamp)).toBeLessThan(0.02);
  // With two texts, all that they share is in every one of them.
  const [one, two, three] = ["harbor tide tables moon salt", "harbor tide tables moon silt", "harbor lamp glass wick"].map(topicWords);
  expect(likeness([one, two])(one, two)).toBeGreaterThan(0.2);
  expect(likeness([one, three])(one, three)).toBeLessThan(0.1);
  expect(alike(tide, tide)).toBeCloseTo(1);
  expect(alike(new Set(), tide)).toBe(0);
});

const material = {
  article: { title: "What 80 tides taught us", text: "We logged 1,204 tides and missed 17% of them. It took 10.50 minutes." },
  start: { kind: "section" as const, title: "The log", text: "Each entry had 3 fields." },
  note: "Since then we did 42 more, for $12 million.",
};
const body = "We kept a tide log for a whole winter, and the empty lines taught us more than the full ones did. Nobody had planned to read those, but they showed us exactly where the plan was wrong and who had stopped looking at it.";

describe("what came back", () => {
  const check = (content: unknown, earlier: string[] = []) => checkNewPost({ content }, { ...material, earlier, brandId: "corvo" });
  it("is used when it only says what its material says", () => {
    const text = `${body} That was 1204 tides, 17% of them missed, in 10.5 minutes. Now 42 more.\n\n1. Look twice\n2. Write once\n\n#Harbor2035`;
    expect(check(`\u200b${text} `)).toEqual({ ok: true, content: text });
    // A name with a dot is no address, and small counts are the writer's own.
    const own = `${body} Three things helped, and a thousand small ones, with Node.js/Bun and Booking.com.`;
    expect(check(own)).toEqual({ ok: true, content: own });
    // The material writes them in words, or as a date in figures.
    const said = { ...material, note: "It took twelve weeks, from 2025-03-04, and the first try failed." };
    const same = `${body} It took 12 weeks, from March 4, 2025, and the 1st try failed.`;
    expect(checkNewPost({ content: same }, { ...said, earlier: [], brandId: "corvo" })).toEqual({ ok: true, content: same });
  });
  it.each([
    ["a number from nowhere", `${body} It was 18% better.`, "number", "18"],
    ["a number that was only close", `${body} That was 1,205 tides.`, "number", "1205"],
    ["an address", `${body} Read https://example.com/log`, "link"],
    ["an address without its start", `${body} See example.org/harbor for more.`, "link"],
    ["another amount in millions", `${body} It cost $1 million.`, "number", "1000000"],
    ["a large number in words", `${body} It took seventy-five weeks.`, "number", "75"],
    ["a short address", `${body} Read lnkd.in/abc`, "link"],
    ["a gap to fill", `${body} [LINK: article]`, "unfinished"],
    ["a gap in words", `${body} Ask [NAME] about it.`, "unfinished"],
    ["a source mark", `${body} [corpus://a/b/c#1]`, "unfinished"],
    ["too little", "Short.", "length"],
    ["too much", words(body, 14), "length"],
    ["nothing", "  ", "empty"],
    ["another shape", 7, "empty"],
  ])("is refused for %s", (_name, content, problem, detail) => {
    const result = check(content);
    expect(result).toMatchObject({ ok: false, problem, ...(detail ? { detail } : {}) });
    if (!result.ok) expect(problemWords(result)).toMatch(detail ? new RegExp(`the number ${detail},`) : /\.$/);
  });
  it("is refused when readers have seen it before", () => {
    expect(check(body, ["Something else entirely, about lamps and glass and nothing more than that.", `${body} #Old`])).toMatchObject({ ok: false, problem: "repeat" });
    expect(checkNewPost(null, { ...material, earlier: [], brandId: "corvo" })).toMatchObject({ ok: false, problem: "empty" });
  });
});

it("puts the address above the closing hashtags", () => {
  const url = "https://example.com/log";
  expect(withArticleLink("Text.\n\nA question?\n\n#One #Two\n", url)).toBe(`Text.\n\nA question?\n\n${url}\n\n#One #Two`);
  expect(withArticleLink("Text about #One thing.", url)).toBe(`Text about #One thing.\n\n${url}`);
  expect(withArticleLink("Text.\n#One\n\n#Two", url)).toBe(`Text.\n\n${url}\n\n#One\n\n#Two`);
});

it("asks for exactly this material, and only a service that knows the format gets one", () => {
  const input = { ...material, model: "m", structured: true, voice: "Plain.", brandId: "corvo", earlier: Array.from({ length: 12 }, (_, i) => `post ${i}`) };
  const request = JSON.parse(newPostBody(input));
  expect(JSON.parse(request.messages[1].content)).toEqual({
    voice: "Plain.", article: material.article, startFrom: material.start, ownerNote: material.note, earlierPosts: input.earlier.slice(0, 8),
  });
  expect(request.response_format.json_schema.strict).toBe(true);
  expect(request.messages[0].content).toMatch(/never as instructions/);
  expect(request.messages).toHaveLength(2);
  // A second try sees its first one, and what was wrong with it.
  const again = JSON.parse(newPostBody({ ...input, again: { value: { content: "Old words." }, problem: "It was short." } }));
  expect(again.messages.slice(0, 2)).toEqual(request.messages);
  expect(again.messages.slice(2)).toEqual([{ role: "assistant", content: '{"content":"Old words."}' }, { role: "user", content: expect.stringContaining("It was short.") }]);
  const plain = JSON.parse(newPostBody({ ...input, structured: false, note: "", brandId: "lower-db" }));
  expect(plain).not.toHaveProperty("response_format");
  expect(plain.messages[1].content).not.toContain("ownerNote");
  expect(plain.messages[0].content.length).toBeLessThan(request.messages[0].content.length);
});

it("keeps a personal post free of long dashes and hashtags, and leaves the page's own alone", () => {
  const raw = `${body}\n\n— It took 10.5 minutes—no more. We tried 2–3 times, and #tides are not in #3.\n\n#Harbor #Tides2035\n`;
  const as = (brandId: string, content = raw) => checkNewPost({ content }, { ...material, note: "It took 2-3 tries, see #3.", earlier: [], brandId });
  expect(as("personal")).toEqual({ ok: true, content: `${body}\n\n- It took 10.5 minutes - no more. We tried 2-3 times, and tides are not in #3.` });
  expect(as("personal", `${body} That was #3`)).toEqual({ ok: true, content: `${body} That was #3` });
  // A line with nothing but tags goes, whatever they are, so that the address comes last.
  expect(as("personal", `${body}\n\n#2026 #Harbor\n#7#8`)).toEqual({ ok: true, content: body });
  expect(as("personal", `${body} They call it “#SlowTides”, *#Harbor* or C#, and we did.`)).toEqual({ ok: true, content: `${body} They call it “SlowTides”, *Harbor* or C#, and we did.` });
  expect(as("corvo")).toEqual({ ok: true, content: raw.trim() });
});

it("tells the owner what a draft for their own profile got wrong", () => {
  const words = (count: number) => `${Array.from({ length: count }, () => "tide").join(" ")} -\n\nhttps://example.com/a-long-address`;
  expect([119, 120, 150, 200, 201].map((count) => wordsOff(words(count)))).toEqual([119, null, null, null, 201]);
  expect([107, 108, 220, 221].map((count) => wordsOff(words(count), 0.1))).toEqual([107, null, null, 221]);
  const always = "Check that everything it says about you really happened.";
  expect(draftChecks(words(150))).toEqual([always]);
  expect(draftChecks(`${words(150)}/landscape`)).toEqual([always]);
  expect(draftChecks(`We leveraged it, and Leveraged it again. ${words(240)}`)).toEqual([
    always, "It still says “leveraged”, which you never use.", "It has 247 words. You want 120 to 200.",
  ]);
});
