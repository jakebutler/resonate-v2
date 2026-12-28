"use client";
import { useConvex } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

/**
 * Says when another post about the same article is close to the day in the
 * editor. The day is the owner's choice, so this never stops anything, also
 * not when the question itself fails.
 */
export function DateRemark({ postId, date, time, timezone, version }: {
  postId: Id<"v2Posts">; date: string; time: string; timezone: string;
  /** Changes with what is saved, such as the text and its link. */
  version: string;
}) {
  const client = useConvex();
  const asked = JSON.stringify([postId, date, time, timezone, version]);
  const [answer, setAnswer] = useState<{ asked: string; words: string | null }>();
  useEffect(() => {
    if (!date) return;
    let current = true;
    const timer = setTimeout(() => {
      client.query(api.feed.dateRemark, { postId, scheduledDate: date, ...(time ? { scheduledTime: time } : {}), timezone })
        .then((words) => { if (current) setAnswer({ asked, words }); }, () => {});
    }, 400);
    return () => { current = false; clearTimeout(timer); };
  }, [client, asked, postId, date, time, timezone]);
  // An answer about another day is no answer.
  return <p role="status" className="text-rs-sm text-rs-attention empty:hidden">{answer?.asked === asked && date ? answer.words : null}</p>;
}
