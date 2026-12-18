import { expect, it } from "vitest";
import { detect } from "../patterns";

it.each([
  "On Tuesday, Jo found a brass beacon in the boat shed. It still worked.",
  "I bought a bespoke coat from Mina on 4 May. She moved the left pocket down an inch so I could reach it on the bike.",
  "We cultivate beans on 3 acres near Benton. The farm shop has a wide range of seeds, but only two grew in our clay.",
  "Buckle up before I open the gate. Our journey to the mill takes 18 minutes if the bridge is open.",
  "Who else needs a ride to the pier? I’ve got room for 2 people and a folding chair.",
  "Sam showed me how to amplify the signal from a broken radio. We heard the 6 o’clock news through a paper cup.",
  "I took this picture this morning in Kent. The north star is just above the chimney.",
  "I’m going to summarize the invoice for Rae. The total is $82, including the new hinge.",
  "My first job as an AI engineer was to label 32 photos of ducks. The last one was a goose.",
  "I didn’t agree. When the rain stopped, I went back out with Lina and checked every latch along the east fence. One was loose. We fixed it.",
])("leaves plain, specific prose out of revisions for both brands: %s", text => {
  for (const brand of ["personal", "corvo"]) {
    expect(detect(text, { brand }).filter(f => f.severity !== "note")).toEqual([]);
  }
});

it("keeps a literal unlock advisory for the general catalog and respects Corvo's existing jargon rule", () => {
  const text = "I unlock the gate at 7 each morning.";
  expect(detect(text).map(f => f.severity)).toEqual(["note"]);
  expect(detect(text, { brand: "corvo" })).toEqual([
    expect.objectContaining({ ruleId: "corvo-jargon", severity: "revise" }),
  ]);
});
