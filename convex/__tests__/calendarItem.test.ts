import { expect, it } from "vitest";
import { convexTest } from "convex-test";
import schema from "../schema";
import { api } from "../_generated/api";

it("hydrates the same calendar row while enforcing ownership and variant review", async () => {
  const t = convexTest(schema, import.meta.glob("../**/*.ts"));
  const user = t.withIdentity({ subject: "owner" });
  const other = t.withIdentity({ subject: "other" });
  await user.mutation(api.publishing.seedMvpWorkspace, {});
  const { postId } = await user.mutation(api.publishing.createPostWithIntent, {
    brandId: "corvo", channelId: "linkedin", title: "Draft", content: "Sample",
    scheduledDate: "2030-10-07", scheduledTime: "09:00", timezone: "UTC",
  });
  const get = () => user.query(api.publishing.getCalendarItem, { postId });
  const rows = await user.query(api.publishing.listCalendarItems, {});
  expect(rows).toHaveLength(1);
  expect(await get()).toEqual(rows[0]);
  expect(await other.query(api.publishing.getCalendarItem, { postId })).toBeNull();
  expect(await user.query(api.publishing.getCalendarItem, { postId: "invalid" })).toBeNull();
  for (const variantReviewStatus of ["pending", "rejected"] as const) {
    await t.run(ctx => ctx.db.patch(postId, { variantReviewStatus }));
    expect(await get()).toBeNull();
    expect(await user.query(api.publishing.listCalendarItems, {})).toEqual([]);
  }
  await t.run(ctx => ctx.db.delete(postId));
  expect(await get()).toBeNull();
});
