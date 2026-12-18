import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// Without this group, text-rs-md is interpreted as a color and removed by text-rs-ink.
const twMerge = extendTailwindMerge({
  extend: {
    theme: { radius: ["control", "panel"], shadow: ["overlay"] },
    classGroups: {
      "font-size": [{ text: ["rs-xs", "rs-sm", "rs-md", "rs-lg", "rs-xl", "rs-2xl"] }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
