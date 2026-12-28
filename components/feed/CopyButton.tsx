"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

/** Every copy button on the page. The clipboard holds one text, so only the button with that text says "Copied". */
const buttons = new Set<(copied: string) => void>();

export function CopyButton({ text, primary = false, small = false, what = "text" }: { text: string; primary?: boolean; small?: boolean; what?: string }) {
  const [last, setLast] = useState<{ text: string; ok: boolean }>();
  // "Copied" is only true for the text that was copied.
  const now = last?.text === text ? last : undefined;
  useEffect(() => {
    const hear = (copied: string) => setLast((old) => old?.text === copied ? old : undefined);
    buttons.add(hear);
    return () => { buttons.delete(hear); };
  }, []);
  return <Button variant={primary ? "primary" : small ? "secondary" : "ghost"} size={primary ? "default" : "sm"} onClick={() => {
    navigator.clipboard.writeText(text).then(() => { buttons.forEach((hear) => hear(text)); setLast({ text, ok: true }); }, () => setLast({ text, ok: false }));
  }}>{now ? (now.ok ? "Copied" : `Select the ${what} to copy it`) : `Copy the ${what}`}</Button>;
}
