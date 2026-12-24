import { useState } from "react";

/**
 * The version of a post that the owner is deciding about. Live data can bring
 * another one while a form is open. Their decision must not move along with it
 * until they have seen the change. `live` is null while there is nothing to decide.
 */
export function usePin(live: string | null) {
  const [pinned, setPinned] = useState(live);
  // What was shown stays the measure, also while there is nothing to decide for a moment.
  if (pinned === null && live !== null) setPinned(live);
  return { value: live === null ? null : (pinned ?? live), changed: pinned !== null && live !== null && pinned !== live, release: () => setPinned(live) };
}
