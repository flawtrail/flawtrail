// The logo with the people who helped standing on its path: on /contributors (PeopleTrail)
// and in the picture of a link to it (OgImage/Page). The first ones stand at the foot.
// With more of them they stand two and three beside each other, and there is always a
// place left for the next one.

/** What of the logo is in the drawing. ProductMark has the same numbers. */
export const TRAIL = { x: 7.5, y: 4.5, width: 34, height: 41, stem: "M11 42V20A12 12 0 0 1 23 8h15", arm: "M11 42V36A12 12 0 0 1 23 24h1" };
const ROAD = 5.9;

interface Place { x: number; y: number }
/** Straight up, round the bend, straight on: every place on one lane, `gap` apart. */
function lane(up: number, radius: number, from: number, along: number, gap: number, at: (part: "up" | "bend" | "along", way: number) => Place) {
  const bend = radius * (Math.PI / 2 - from);
  const all = up + bend + along;
  const count = Math.floor(all / gap);
  return Array.from({ length: count + 1 }, (_, i) => {
    const way = (all * i) / count;
    return { way: way / all, ...(way < up ? at("up", way) : way < up + bend ? at("bend", from + (way - up) / radius) : at("along", way - up - bend)) };
  });
}
function placesIn(lanes: number) {
  const gap = ROAD / lanes, size = gap * 0.9;
  // From left to right. Several go as far into the round ends as a face has room, one alone stays in the middle of them.
  const beside = Array.from({ length: lanes }, (_, i) => ((lanes - 1) / 2 - i) * gap).map((o) => ({ radius: 12 + o, o, end: lanes === 1 ? 0 : Math.sqrt(((ROAD - size) / 2) ** 2 - o ** 2) }));
  const inOrder = (all: (Place & { way: number })[][]) => all.flat().sort((a, b) => a.way - b.way);
  const stem = beside.map(({ radius, o, end }) => lane(22 + end, radius, 0, 15 + end, gap, (part, w) => (part === "up" ? { x: 11 - o, y: 42 + end - w } : part === "bend" ? { x: 23 - radius * Math.cos(w), y: 20 - radius * Math.sin(w) } : { x: 23 + w, y: 8 - o })));
  // The arm starts where it is clear of the stem.
  const arm = beside.map(({ radius, o, end }) => lane(0, radius, Math.acos((9 - size / 2) / radius), 1 + end, gap, (part, w) => (part === "bend" ? { x: 23 - radius * Math.cos(w), y: 36 - radius * Math.sin(w) } : { x: 23 + w, y: 24 - o })));
  return { size, places: [...inOrder(stem), ...inOrder(arm)] };
}

/** Who stands where, for so many people. All numbers are shares of the drawing; `left` and `top` are the middle of a place. */
export function trailOf<P>(people: P[]) {
  const all = [1, 2, 3].map(placesIn);
  const { size, places } = all.find((r) => r.places.length > people.length) ?? all[2]!;
  const at = places.map((p) => ({ left: (p.x - TRAIL.x) / TRAIL.width, top: (p.y - TRAIL.y) / TRAIL.height }));
  const standing = people.slice(0, at.length - 1).map((person, i) => ({ person, ...at[i]! }));
  return { size: size / TRAIL.width, standing, next: at[standing.length]!, free: at.slice(standing.length + 1) };
}
