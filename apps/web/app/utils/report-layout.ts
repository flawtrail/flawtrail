// How the report workspace shares its width. The outline and the panel have a
// width of their own; the text and the pages beside it share the rest.

/** Narrower than this, neither the text nor the pages are of use. */
const TEXT_MIN = 420;
const PAGES_MIN = 300;
/** Until somebody moves the divider, the pages get half, and less when the text would get narrower than this. */
const PAGES_SHARE = 0.5;
const TEXT_GOOD = 500;
/** Beside a page at full size: the divider, the scrollbar and some air. */
const PAGES_FRAME = 68;
/** The strip that stands where the pages were. */
export const PAGES_STRIP = 40;

export interface ReportColumns {
  outline: boolean;
  pages: boolean;
  strip: boolean;
  /** What the outline and the panel take. */
  taken: number;
  /** What the text and the pages share. */
  room: number;
}

/** What there is room for. `outline` and `panel` are how wide they are, or 0 for one that is closed. */
export function reportColumns(wanted: { width: number; outline: number; panel: number; pages: boolean }): ReportColumns {
  const outline = wanted.outline > 0 && wanted.width - wanted.panel - wanted.outline >= TEXT_MIN;
  const taken = wanted.panel + (outline ? wanted.outline : 0);
  const room = wanted.width - taken;
  const pages = wanted.pages && room >= TEXT_MIN + PAGES_MIN;
  return { outline, pages, strip: !pages && room >= TEXT_MIN + PAGES_STRIP, taken, room };
}

/** How narrow and how wide the pages can be made. Wider than a page at full size would only be an empty margin. */
export const pagesLimits = (room: number, page: number) => ({ min: PAGES_MIN, max: Math.max(PAGES_MIN, Math.min(room - TEXT_MIN, page + PAGES_FRAME)) });

/** How wide the pages are. `share` is what somebody chose, as a part of the room, or null. */
export function pagesWidth(share: number | null, room: number, page: number): number {
  const { min, max } = pagesLimits(room, page);
  return Math.max(min, Math.min(max, (share ?? PAGES_SHARE) * room, share === null ? room - TEXT_GOOD : Infinity));
}

/** The same as CSS. The server doesn't know the window for certain, and nothing should move when the page wakes up. */
export function pagesWidthCss(share: number | null, taken: number, page: number): string {
  const room = `100% - ${taken}px`;
  return `max(${PAGES_MIN}px, min((${room}) * ${share ?? PAGES_SHARE}, ${room} - ${share === null ? TEXT_GOOD : TEXT_MIN}px, ${Math.round(page + PAGES_FRAME)}px))`;
}
