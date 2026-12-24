import { useState } from "react";

/**
 * The version of a post that the owner is deciding about. Live data can bring
 * another one while a form is open. Their decision must not move along with it
 * until they have seen the change. `live` is null while there is nothing to decide.
 */
export function usePin(live: string | null) {
  const [pinned, setPinned] = useState(live);
  if (pinned !== live && (pinned === null || live === null)) setPinned(live);
  return { value: pinned, changed: pinned !== null && live !== null && pinned !== live, release: () => setPinned(null) };
}
