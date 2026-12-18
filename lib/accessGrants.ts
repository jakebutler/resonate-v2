import { z } from "zod";

const subject = z.string().regex(/^[^\s*]+$/);
const brand = z.enum(["personal", "corvo", "lower-db", "freshproof"]);
export const repositoryScope = z
  .string()
  .regex(
    /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,37}[a-zA-Z0-9])?\/(?!\.{1,2}$)[a-zA-Z0-9_.-]{1,100}$/,
  );
const grantsSchema = z.array(
  z.discriminatedUnion("capability", [
    z
      .object({
        subject,
        capability: z.literal("source:github-import"),
        scope: repositoryScope,
      })
      .strict(),
    z
      .object({ subject, capability: z.literal("voice:edit"), scope: brand })
      .strict(),
    z
      .object({
        subject,
        capability: z.literal("accounts:manage"),
        scope: brand,
      })
      .strict(),
  ]),
);

export type AccessGrant = z.infer<typeof grantsSchema>[number];
export type GrantCapability = AccessGrant["capability"];

export function parseGrants(raw: string | undefined) {
  if (!raw?.trim()) return { ok: false } as const;
  try {
    const result = grantsSchema.safeParse(JSON.parse(raw));
    if (result.success) return { ok: true, grants: result.data } as const;
  } catch {
    // Never include the setting or parser diagnostics in an error response.
  }
  return { ok: false } as const;
}

export function holdsGrant(
  grants: readonly AccessGrant[],
  subject: string,
  capability: GrantCapability,
  scope: string,
) {
  return grants.some(
    (grant) =>
      grant.subject === subject &&
      grant.capability === capability &&
      (capability === "source:github-import"
        ? repositoryScope.safeParse(scope).success &&
          grant.scope.toLowerCase() === scope.toLowerCase()
        : grant.scope === scope),
  );
}
