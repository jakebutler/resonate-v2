import { useState } from "react";
import { refusalText } from "@/lib/feed/refusal";

/** One save at a time, with the sentence to show when it is refused. */
export function useSave() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  async function save(run: () => Promise<unknown>) {
    setBusy(true);
    setProblem(undefined);
    try {
      await run();
      return true;
    } catch (error) {
      setProblem(refusalText(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, problem, setProblem, save };
}
