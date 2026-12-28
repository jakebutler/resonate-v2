"use client";
import { useQueries, type RequestForQueries } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

type Day = { postId: Id<"v2Posts">; date: string; time: string; timezone: string };

/**
 * Says when another post about the same article is close to the day in the
 * editor. The day is the owner's choice, so this never stops anything, also
 * not when the question itself fails.
 */
export function DateRemark({ postId, date, time, timezone }: Day) {
  const [asked, setAsked] = useState<Day>();
  useEffect(() => {
    // Not for every key that is pressed.
    const timer = setTimeout(() => setAsked({ postId, date, time, timezone }), 400);
    return () => clearTimeout(timer);
  }, [postId, date, time, timezone]);
  const queries = useMemo((): RequestForQueries => (asked?.date ? { remark: { query: api.feed.dateRemark, args: {
    postId: asked.postId, scheduledDate: asked.date, ...(asked.time ? { scheduledTime: asked.time } : {}), timezone: asked.timezone,
  } } } : {}), [asked]);
  // An error is no answer, such as from a server that does not know the question yet.
  const answer: unknown = useQueries(queries).remark;
  // Nor is an answer about another day.
  const current = asked?.postId === postId && asked.date === date && asked.time === time && asked.timezone === timezone;
  return <p role="status" className="text-rs-sm text-rs-attention empty:hidden">{current && typeof answer === "string" ? answer : null}</p>;
}
