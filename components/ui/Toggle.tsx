"use client";

import { Switch } from "@/components/ui/switch";

interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
}

export function Toggle({ checked, onChange }: ToggleProps) {
  return (
    <Switch
      checked={checked}
      className="data-checked:bg-rs-action data-unchecked:bg-rs-line-strong"
      onCheckedChange={onChange}
    />
  );
}
