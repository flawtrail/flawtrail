import { SITE } from "../../site.ts";

/** The report themes shown on the front page, and in scripts/pictures.ts which draws them. What each looks like in words is in locales, themes.json. */
export const PAPER_THEMES = [
  { key: "nordic", name: "Nordic", cover: "minimal" },
  { key: "corporate", name: "Corporate", cover: "band" },
  { key: "editorial", name: "Editorial", cover: "typographic" },
  { key: "technical", name: "Technical", cover: "split" },
  { key: "assurance", name: "Assurance", cover: "minimal" },
  { key: "fathom", name: "Fathom", cover: "minimal" },
  { key: "perimeter", name: "Perimeter", cover: "minimal" },
  { key: "stripes", name: "Stripes", cover: "minimal" },
  { key: "monogram", name: "Monogram", cover: "minimal" },
  { key: "mosaic", name: "Mosaic", cover: "minimal" },
  { key: "flawtrail", name: SITE.name, cover: "minimal" },
] as const;

/** The pages shown of each. `says` finds the page. */
export const SHEETS = [
  { key: "cover" },
  { key: "finding", says: "Steps to reproduce" },
] as const;
/** Pages that only one of them has. `story` is the report they are from, if it isn't the sample. */
export const OWN_SHEETS = [
  { of: "flawtrail", key: "retested", says: "Every dot is a finding", story: "after-the-retest" },
  { of: "flawtrail", key: "far", says: "How far each finding has come", story: "after-the-retest" },
  { of: "flawtrail", key: "fixed", says: "Retested 3 December", story: "after-the-retest" },
  { of: "stripes", key: "retested", says: "Customer portal", story: "after-the-retest" },
  { of: "mosaic", key: "retested", says: "Customer portal", story: "after-the-retest" },
  { of: "fathom", key: "glance", says: "Fix these first" },
  { of: "perimeter", key: "way", says: "Close these doors first" },
  { of: "perimeter", key: "statement", says: "Statement about a security test" },
] as const;

/** How large the pictures of the pages are, in dots. */
export const PAPER = { width: 1240, height: 1754 };
