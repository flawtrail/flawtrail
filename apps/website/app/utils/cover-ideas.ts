// The covers on /custom-report-template, drawn while somebody types: their name and
// their colour, with the findings of an example.

export const COLOURS = [
  { name: "Midnight", hex: "#1b2a5e" },
  { name: "Violet", hex: "#5b3fd6" },
  { name: "Pine", hex: "#0f5f50" },
  { name: "Brick", hex: "#b3392a" },
  { name: "Signal yellow", hex: "#f5c518" },
  { name: "Ink", hex: "#17171d" },
];

export const IDEAS = [
  { id: "stripes", title: "A stripe for each finding", text: "As wide as it is serious. The ones that are fixed are cut short, so the next report looks better than this one." },
  { id: "initial", title: "Your initial", text: "As large as the page, and cut off by it. It needs nothing but a good typeface." },
  { id: "letters", title: "Your name in squares", text: "And after it a dot for each finding, as large as it is serious. A ring is one that is fixed." },
];

/** What the example found: how serious, and whether it is fixed. */
const FOUND = [
  { score: 9.1, fixed: false },
  { score: 5.4, fixed: true },
  { score: 7.5, fixed: false },
  { score: 3.1, fixed: true },
  { score: 6.5, fixed: false },
  { score: 4.3, fixed: false },
  { score: 8.2, fixed: true },
];

const rgb = (hex: string) => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
/** `amount` of the way from one colour to the other. */
export const mixed = (from: string, to: string, amount: number) => `#${rgb(from).map((v, i) => Math.round(v + (rgb(to)[i]! - v) * amount).toString(16).padStart(2, "0")).join("")}`;
const light = (hex: string) => {
  const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
/** Black or white, whichever can be read best on it. */
export const inkOn = (hex: string) => (1.05 / (light(hex) + 0.05) >= (light(hex) + 0.05) / 0.055 ? "#ffffff" : "#14141a");

const WIDE = 210, GAP = 5;
/** Stripes side by side from edge to edge of the page, in millimetres. */
export function stripes() {
  const unit = (WIDE - GAP * (FOUND.length - 1)) / FOUND.reduce((n, f) => n + f.score, 0);
  let x = 0;
  return FOUND.map((f) => {
    const s = { x, width: f.score * unit, height: f.fixed ? 78 : 186, fixed: f.fixed };
    x += s.width + GAP;
    return s;
  });
}

/** The letters of a name in squares, as many down as across, and the findings in those after it. */
export function squares(name: string) {
  const all = [...name.trim().toLocaleUpperCase("en")];
  const across = Math.min(6, Math.ceil(Math.sqrt(all.length + FOUND.length)));
  const cell = WIDE / across;
  const at = (n: number) => ({ x: (n % across) * cell, y: Math.floor(n / across) * cell });
  const letters = all.slice(0, across ** 2 - FOUND.length).map((letter, n) => ({ letter, ...at(n) }));
  const dots = FOUND.map((f, n) => ({ ...at(letters.length + n), r: (f.score / 10) ** 1.2 * cell * 0.46, fixed: f.fixed }));
  return { across, cell, letters: letters.filter((l) => l.letter !== " "), dots };
}
