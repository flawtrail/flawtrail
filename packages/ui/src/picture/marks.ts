// The marks somebody puts on a picture, as points in the picture's own pixels.
// Nothing here knows about the screen or about a canvas.

export type MarkKind = "blackout" | "blur" | "box" | "arrow" | "crop";

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  width: number;
  height: number;
}
export interface Rect extends Point, Size {}

/** Two opposite corners of an area, or where an arrow starts and what it points at. A crop is the area to keep. */
export interface Mark {
  id: number;
  kind: MarkKind;
  /** Of a box or an arrow. */
  color: string;
  from: Point;
  to: Point;
}

/** The first is the default: it stands out on light and on dark screenshots. */
export const MARK_COLORS = [
  { name: "Red", value: "#e8372c" },
  { name: "Yellow", value: "#f7b500" },
  { name: "Green", value: "#18a058" },
  { name: "Blue", value: "#2f7bf6" },
] as const;

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

export const colored = (kind: MarkKind) => kind === "box" || kind === "arrow";

export const inside = (p: Point, picture: Size): Point => ({ x: clamp(p.x, 0, picture.width), y: clamp(p.y, 0, picture.height) });

export const within = (p: Point, r: Rect) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;

export function boundsOf(m: Pick<Mark, "from" | "to">): Rect {
  const x = Math.min(m.from.x, m.to.x);
  const y = Math.min(m.from.y, m.to.y);
  return { x, y, width: Math.abs(m.to.x - m.from.x), height: Math.abs(m.to.y - m.from.y) };
}

/** Every pixel the area touches, also the ones it touches only partly: half a pixel would show half of what is under it. */
export function pixelsOf(m: Pick<Mark, "from" | "to">, picture: Size): Rect {
  const b = boundsOf(m);
  const x = clamp(Math.floor(b.x), 0, picture.width - 1);
  const y = clamp(Math.floor(b.y), 0, picture.height - 1);
  return { x, y, width: clamp(Math.ceil(b.x + b.width), x + 1, picture.width) - x, height: clamp(Math.ceil(b.y + b.height), y + 1, picture.height) - y };
}

/** On whole pixels, with the top left corner of an area first. */
export function settled(m: Mark, picture: Size): Mark {
  if (m.kind === "arrow") {
    const whole = (p: Point) => inside({ x: Math.round(p.x), y: Math.round(p.y) }, picture);
    return { ...m, from: whole(m.from), to: whole(m.to) };
  }
  const r = pixelsOf(m, picture);
  return { ...m, from: { x: r.x, y: r.y }, to: { x: r.x + r.width, y: r.y + r.height } };
}

/** Moved by whole pixels, and never out of the picture. */
export function moved(m: Mark, dx: number, dy: number, picture: Size): Mark {
  const b = boundsOf(m);
  const x = clamp(Math.round(dx), -b.x, picture.width - b.x - b.width);
  const y = clamp(Math.round(dy), -b.y, picture.height - b.y - b.height);
  return { ...m, from: { x: m.from.x + x, y: m.from.y + y }, to: { x: m.to.x + x, y: m.to.y + y } };
}

export type Handle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "from" | "to";

/** Where a settled mark can be taken hold of. */
export function handlesOf(m: Mark): { id: Handle; at: Point }[] {
  if (m.kind === "arrow") return [{ id: "from", at: m.from }, { id: "to", at: m.to }];
  const { from: a, to: b } = m;
  const cx = (a.x + b.x) / 2;
  const cy = (a.y + b.y) / 2;
  return [
    { id: "n", at: { x: cx, y: a.y } },
    { id: "e", at: { x: b.x, y: cy } },
    { id: "s", at: { x: cx, y: b.y } },
    { id: "w", at: { x: a.x, y: cy } },
    { id: "nw", at: { x: a.x, y: a.y } },
    { id: "ne", at: { x: b.x, y: a.y } },
    { id: "se", at: { x: b.x, y: b.y } },
    { id: "sw", at: { x: a.x, y: b.y } },
  ];
}

/** A settled mark with one of its handles dragged to `p`. Past the opposite side it turns over. */
export function resized(m: Mark, handle: Handle, p: Point, picture: Size): Mark {
  const at = inside(p, picture);
  if (handle === "from") return { ...m, from: at };
  if (handle === "to") return { ...m, to: at };
  return {
    ...m,
    from: { x: handle.includes("w") ? at.x : m.from.x, y: handle.includes("n") ? at.y : m.from.y },
    to: { x: handle.includes("e") ? at.x : m.to.x, y: handle.includes("s") ? at.y : m.to.y },
  };
}

/** For the keyboard: the bottom right corner of an area, or the tip of an arrow, by so much. */
export function grown(m: Mark, dx: number, dy: number, picture: Size): Mark {
  const least = m.kind === "arrow" ? { x: 0, y: 0 } : { x: m.from.x + 1, y: m.from.y + 1 };
  return { ...m, to: { x: clamp(m.to.x + Math.round(dx), least.x, picture.width), y: clamp(m.to.y + Math.round(dy), least.y, picture.height) } };
}

/** For the keyboard: a mark of a useful size in the middle of the part that is in view. */
export function placed(kind: MarkKind, view: Rect): Pick<Mark, "from" | "to"> {
  const w = view.width * (kind === "crop" ? 0.8 : 0.25);
  const h = kind === "crop" ? view.height * 0.8 : colored(kind) ? view.height / 5 : Math.min(view.height / 5, w / 3);
  const c = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
  return { from: { x: c.x - w / 2, y: c.y - h / 2 }, to: { x: c.x + w / 2, y: c.y + h / 2 } };
}

/** The mark under a point, give or take `slack`. Of areas that overlap it is the smallest, so that none is out of reach. A crop has only its edge: most of the picture lies in it. */
export function markAt(marks: Mark[], p: Point, slack: number): Mark | null {
  const area = (m: Mark) => boundsOf(m).width * boundsOf(m).height;
  const arrow = marks.findLast((m) => m.kind === "arrow" && distance(p, m.from, m.to) <= slack);
  if (arrow) return arrow;
  const areas = marks.filter((m) => {
    const b = boundsOf(m);
    if (m.kind === "crop" && p.x > b.x + slack && p.x < b.x + b.width - slack && p.y > b.y + slack && p.y < b.y + b.height - slack) return false;
    return m.kind !== "arrow" && p.x >= b.x - slack && p.x <= b.x + b.width + slack && p.y >= b.y - slack && p.y <= b.y + b.height + slack;
  });
  return areas.sort((a, b) => area(a) - area(b))[0] ?? null;
}

/** From a point to a line between two others. */
function distance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Lines as thick on a large picture as on a small one, seen at the same size. */
export const lineWidth = (picture: Size) => clamp(Math.round(Math.min(picture.width, picture.height) / 180), 3, 14);

/** An arrow as one shape, from its tail around the head and back. */
export function arrowShape(m: Pick<Mark, "from" | "to">, line: number): Point[] {
  const length = Math.hypot(m.to.x - m.from.x, m.to.y - m.from.y) || 1;
  const u = { x: (m.to.x - m.from.x) / length, y: (m.to.y - m.from.y) / length };
  // A short arrow is mostly head.
  const head = Math.min(line * 5, length * 0.7);
  const point = (back: number, side: number): Point => ({ x: m.to.x - u.x * back - u.y * side, y: m.to.y - u.y * back + u.x * side });
  const wing = head * 0.52;
  const shaft = Math.min(line, wing) / 2;
  const neck = head * 0.86;
  return [point(length, -shaft), point(neck, -shaft), point(head, -wing), point(0, 0), point(head, wing), point(neck, shaft), point(length, shaft)];
}

const LAYER: Record<MarkKind, number> = { blur: 0, blackout: 1, box: 2, arrow: 2, crop: 3 };
/** The marks with this one among them, new or changed. There is one crop at most. */
export function withMark(marks: Mark[], m: Mark): Mark[] {
  const rest = m.kind === "crop" ? marks.filter((x) => x.kind !== "crop" || x.id === m.id) : marks;
  return rest.some((x) => x.id === m.id) ? rest.map((x) => (x.id === m.id ? m : x)) : [...rest, m];
}

/** The order they are painted in. Black lies over every blur, whichever came first. */
export const inOrder = (marks: Mark[]): Mark[] => [...marks].sort((a, b) => LAYER[a.kind] - LAYER[b.kind]);
