import { useEffect, useRef, useState } from "react";
import { refusalText } from "@/lib/feed/refusal";

/** One save at a time, with the sentence to show when it is refused. */
export function useSave(onBusy?: (busy: boolean) => void) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const there = useRef(true);
  useEffect(() => { there.current = true; return () => { there.current = false; }; }, []);
  const mark = (next: boolean) => { setBusy(next); onBusy?.(next); };
  /** True when it was saved and this form is still open. A form that is gone must not close the one that took its place. */
  async function save(run: () => Promise<unknown>) {
    mark(true);
    setProblem(undefined);
    try {
      await run();
      return there.current;
    } catch (error) {
      setProblem(refusalText(error));
      return false;
    } finally {
      mark(false);
    }
  }
  return { busy, problem, setProblem, save };
}

const SLOW_MS = 10_000;
/** A save that hangs, say without a connection, must not lock anyone in. */
export function useSlow(busy: boolean) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => { window.clearTimeout(timer); setSlow(false); };
  }, [busy]);
  return busy && slow;
}
export const slowWords = "This takes longer than usual. Check your connection. You can close this, but the change may still be saved.";
