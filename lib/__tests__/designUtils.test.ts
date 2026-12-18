import { expect, it } from "vitest";
import { cn } from "../utils";

it.each(["xs", "sm", "md", "lg", "xl", "2xl"])("keeps the %s type scale independent of ink", size => {
  const type = "text-rs-" + size;
  expect(cn("text-sm text-rs-ink", type, "text-rs-on-action")).toBe(type + " text-rs-on-action");
  expect(cn("text-rs-ink", type, "text-lg")).toBe("text-rs-ink text-lg");
});
