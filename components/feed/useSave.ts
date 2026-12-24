import { useState } from "react";
import { refusalText } from "@/lib/feed/refusal";

/** One save at a time, with the sentence to show when it is refused. */
export function useSave(onBusy?: (busy: boolean) => void) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const mark = (next: boolean) => { setBusy(next); onBusy?.(next); };
  async function save(run: () => Promise<unknown>) {
    mark(true);
    setProblem(undefined);
    try {
      await run();
      return true;
    } catch (error) {
      setProblem(refusalText(error));
      return false;
    } finally {
      mark(false);
    }
  }
  return { busy, problem, setProblem, save };
}
