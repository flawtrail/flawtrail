import type { Component } from "vue";

export type Tone = "neutral" | "info" | "warning" | "success" | "accent" | "muted" | "danger" | "attention";
export type { ButtonSize, ButtonVariant } from "@flawtrail/design/button";

export interface SelectOption<V extends string = string> {
  label: string;
  value: V;
  icon?: string | Component;
  description?: string;
  /** CSS font-family to preview the option in (font pickers). */
  font?: string;
  swatch?: string;
  disabled?: boolean;
  /** A heading above it, shared with the options right before and after it that have the same one. */
  group?: string;
}

export interface CommandItem {
  id: string;
  label: string;
  group: string;
  icon?: string | Component;
  /** At the end of the row, a few words. */
  hint?: string;
  /** Behind the name, for a sentence that may be cut off. */
  detail?: string;
  /** In front of the name: what it is a part of. */
  within?: string;
  shortcut?: string;
  keywords?: string[];
  /** Run the command. Return false to keep the palette open. */
  run?: () => void | false | Promise<void | false>;
  /** Opens a nested list instead of running. */
  children?: () => CommandItem[] | Promise<CommandItem[]>;
  /** Placeholder for the nested list. */
  childrenPlaceholder?: string;
}

export interface VideoChapter {
  /** When it begins, in seconds. */
  at: number;
  title: string;
  /** A sentence about it, where the picture is too small to read. */
  text?: string;
}

/** What is written on a film's controls, for a page in another language. */
export interface VideoWords {
  play: string;
  pause: string;
  again: string;
  time: string;
  /** Between two times: "0:12 of 0:41". */
  of: string;
  soundOff: string;
  soundOn: string;
  volume: string;
  full: string;
  leaveFull: string;
  broken: string;
  file: string;
}

/** Colours that belong together, such as those of a theme. */
export interface ColorGroup {
  label: string;
  colors: string[];
}
/** What a colour is seen with: the text on it, or the background behind it. */
export interface ColorPair {
  is: "text" | "background";
  color: string;
  /** As in "Against the page". */
  label: string;
}
