import type { Mock } from "vitest";
import type { GrantCapability } from "../../../lib/accessGrants";

/** Callers seed both identities as owners before running this contract. */
export async function expectGrantEnforced({
  run,
  capability,
  scope,
  spies,
}: {
  run: (subject: string) => Promise<unknown>;
  capability: GrantCapability;
  scope: string;
  spies: Mock[];
}) {
  const setting = "RESONATE_ACCESS_GRANTS";
  const previous = process.env[setting];
  const subject = "user_granted";
  const valid = JSON.stringify([{ subject, capability, scope }]);
  try {
    process.env[setting] = valid;
    for (const spy of spies) spy.mockClear();
    await run(subject);
    if (!spies.length || spies.some((spy) => !spy.mock.calls.length))
      throw new Error("A granted call did not reach all expected effects");
    for (const [actor, raw] of [
      ["user_ungranted", valid],
      [subject, "[]"],
      [subject, "{"],
    ] as const) {
      process.env[setting] = raw;
      for (const spy of spies) spy.mockClear();
      const rejected = await run(actor).then(
        () => false,
        (e: unknown) => {
          if (!(e instanceof Error) || !e.message.includes("GRANT_REQUIRED"))
            throw e;
          return true;
        },
      );
      if (!rejected) throw new Error("An ungranted request resolved");
      if (spies.some((spy) => spy.mock.calls.length))
        throw new Error("A refused request had side effects");
    }
  } finally {
    if (previous === undefined) delete process.env[setting];
    else process.env[setting] = previous;
  }
}
