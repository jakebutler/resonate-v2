"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function CopyButton({ text, primary = false, small = false, what = "text" }: { text: string; primary?: boolean; small?: boolean; what?: string }) {
  const [last, setLast] = useState<{ text: string; ok: boolean }>();
  // "Copied" is only true for the text that was copied.
  const now = last?.text === text ? last : undefined;
  return <Button variant={primary ? "primary" : small ? "secondary" : "ghost"} size={primary ? "default" : "sm"} onClick={() => {
    navigator.clipboard.writeText(text).then(() => setLast({ text, ok: true }), () => setLast({ text, ok: false }));
  }}>{now ? (now.ok ? "Copied" : `Select the ${what} to copy it`) : `Copy the ${what}`}</Button>;
}
