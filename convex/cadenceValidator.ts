import { v } from "convex/values";

export const cadenceValidator = v.object({
  everyWeeks: v.number(),
  weekdays: v.array(v.number()),
  time: v.string(),
  startDate: v.string(),
  timezone: v.string(),
});
