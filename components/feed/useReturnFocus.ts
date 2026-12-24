import { useState } from "react";

/** Puts the focus back where it was when a panel opened. The sheet itself only knows that when it has its own button. */
export function useReturnFocus(fallback: () => HTMLElement | null) {
  const [opener] = useState(() => (typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null)));
  return (event: Event) => {
    event.preventDefault();
    const target = opener?.isConnected && opener !== document.body ? opener : fallback();
    target?.focus({ preventScroll: true });
  };
}
