import type { Component } from "vue";

export type MenuEntry =
  | {
      label: string;
      value?: string;
      icon?: string | Component;
      shortcut?: string;
      description?: string;
      danger?: boolean;
      disabled?: boolean;
      checked?: boolean;
      onSelect?: () => void;
      children?: MenuEntry[];
    }
  | { separator: true }
  | { group: string };

export function isSeparator(e: MenuEntry): e is { separator: true } {
  return "separator" in e;
}
export function isGroup(e: MenuEntry): e is { group: string } {
  return "group" in e;
}
