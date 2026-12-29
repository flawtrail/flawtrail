/** Something the visual check found on a page. The page finds most of them (page/inspect.ts), and the check says the rest. */
export type FindingKind = "past-page" | "cut-off" | "word-broken" | "over-margin" | "picture-missing" | "picture-shape" | "page-empty" | "heading-alone" | "link-dead" | "page-number" | "contrast" | "font" | "loading" | "word-picture";

export interface Finding {
  kind: FindingKind;
  /** Which page, counted from 1 as on the contact sheet. */
  page?: number;
  /** `<h1 class="title">`, as somebody finds it in the template. */
  element?: string;
  /** What wrote it: templates/cover.vue:12. Left out for what Flawtrail draws itself. */
  from?: string;
  message: string;
  /** What to do about it. */
  fix: string;
  /** A person has to look: what is behind the text differs, or it may be meant that way. */
  unsure?: true;
}

/** A text on a page, for what is measured from outside it. */
export interface InkedText {
  page: number;
  element: string;
  from?: string;
  text: string;
  /** Lines, in pixels from the corner of the page. */
  lines: { x: number; y: number; width: number; height: number }[];
  /** 0 to 255, and 0 to 1 for how much of it covers what is behind. */
  colour: [number, number, number, number];
  /** What it has to reach: less for large text. */
  needs: 3 | 4.5;
}

/** What each font on the pages was used for. */
export interface FontUse {
  /** The first family the page asks for. */
  family: string;
  /** The whole CSS of it, for trying it elsewhere. */
  style: string;
  characters: string;
  page: number;
  element: string;
  from?: string;
}

export interface Inspection {
  findings: Finding[];
  fonts: FontUse[];
  /** Pages with text of a kind that `seen` doesn't have yet: the same text on the same ground is as readable everywhere. */
  contrastPages: number[];
  seen: string[];
}

export interface Inspector {
  inspect: (seen: string[]) => Inspection;
  /** The findings about contrast on this page, from a picture of it without its text. */
  contrast: (page: number, picture: string) => Promise<Finding[]>;
  /** Puts these texts on the page for a while, one element each, with the id `flawtrail-probe`. */
  probe: (texts: { style: string; text: string }[]) => void;
}
