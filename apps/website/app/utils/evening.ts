import { type Sponsor, calledOf } from "./sponsors.ts";

// The shore at dusk, with a house for each sponsor we hope for: every sponsor lights a
// window. On /sponsors, and with their faces under it as /sponsors.svg, which the README
// shows. Made as text, because the server's routes can't use components.

export const WIDE = 1200;
export const HIGH = 420;
/** Each house has this many. The first ones light a house each. */
const WINDOWS = 3;
const WALLS = ["#7c2b39", "#a5672b", "#6c2734", "#44506f", "#7c2b39", "#8a5a34", "#5a2733"];
const LAMP = "#ffd089";

const n = (x: number) => +x.toFixed(1);
/** The same every time, so that a page is the same from the server and in the browser. */
const odd = (i: number) => { const x = Math.sin(i * 127.1 + 3.7) * 4375.85; return x - Math.floor(x); };
const words = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const FIR = "M0 0h-1l-.3-5-8 1 5-6-4 1 5-7-4 1 5-7-3 1 4-7-2 1L0-38l2.9 11-2-1 4.3 8-3-1 4.4 7-3.6-1 5 6-3-1 4 6-8-1L1 0Z";
const firs = (many: number, from: number, to: number, y: (x: number) => number, size: number, fill: string) =>
  `<g fill="${fill}">${Array.from({ length: many }, (_, i) => {
    const x = from + ((to - from) * (i + odd(i + many) * 0.8)) / many;
    return `<path d="${FIR}" transform="translate(${n(x)} ${n(y(x))}) scale(${n(size * (0.7 + 0.6 * odd(i * 3 + 1)))})"/>`;
  }).join("")}</g>`;

const SHORE = 300;
/** A house on the quay, `lit` of its windows with light in them, and the light on the water. */
function house(i: number, of: number, lit: number) {
  const step = Math.min(88, 600 / of);
  const size = Math.min(1, step / 88) * (0.92 + 0.16 * odd(i + 4));
  const x = WIDE / 2 + (i - (of - 1) / 2) * step;
  const wall = WALLS[i % WALLS.length]!;
  // Two by the water and one under the roof. A house with one light has it in a different place than the next.
  const places = [[-17, -25], [7, -25], [-5, -47]] as const;
  const order = [i % 2, 1 - (i % 2), 2];
  const windows = order.map((place, w) => {
    const [wx, wy] = places[place]!;
    const on = w < lit;
    return `<rect x="${wx}" y="${wy}" width="10" height="11" rx=".6" fill="${on ? LAMP : "#171a33"}" stroke="${on ? "#fff3da" : "#8f8fb0"}" stroke-width="1.1"/>${on ? `<path d="M${wx + 5} ${wy}v11M${wx} ${wy + 5.5}h10" stroke="#a8642a" stroke-width=".7"/>` : ""}`;
  }).join("");
  const glow = order.slice(0, lit).map((place) => `<circle cx="${places[place]![0] + 5}" cy="${places[place]![1] + 5.5}" r="26" fill="url(#lamp)"/>`).join("");
  const onWater = order.slice(0, lit).map((place, w) => {
    const wx = places[place]![0] + 5;
    return Array.from({ length: 7 }, (_, r) => `<path d="M${n(wx - 5 + r * 0.55 + 2 * odd(i * 7 + r + w))} ${n(12 + r * 9 + w * 2)}h${n(11 - r * 1.1)}" opacity="${n(0.85 - r * 0.11)}"/>`).join("");
  }).join("");
  return `<g transform="translate(${n(x)} ${SHORE}) scale(${size.toFixed(2)})">
<path d="M-22 0v9M-8 0v9M8 0v9M22 0v9" stroke="#0d1024" stroke-width="3"/><path d="M-30-2h60v4h-60z" fill="#1a1c35"/>
<path d="M-25-2v-32L0-58l25 24v32z" fill="${wall}"/><path d="M-25-2v-32L0-58v56z" fill="#000" opacity=".16"/>
<path d="M-30-32 0-62l30 30" fill="none" stroke="#1c1e39" stroke-width="6" stroke-linejoin="round"/><path d="M12-52v-12h6v18z" fill="#1c1e39"/>
<path d="M-25-2v-31M25-2v-31" stroke="#d9d3e6" stroke-opacity=".5" stroke-width="1.6"/>${windows}${glow}
<g stroke="${LAMP}" stroke-width="2.4" stroke-linecap="round">${onWater}</g></g>`;
}

/** The top of the nearest hills, from left to right. */
const HILLS = [[0, 196], [70, 218], [158, 172], [254, 232], [338, 216], [430, 252], [678, 250], [774, 216], [848, 230], [940, 168], [1024, 212], [1096, 186], [WIDE, 238]] as const;
function hillAt(x: number) {
  const i = Math.max(1, HILLS.findIndex(([to]) => to >= x));
  const [[x0, y0], [x1, y1]] = [HILLS[i - 1]!, HILLS[i]!];
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
}
/** Cabins in the hills, of which only a window is seen. */
const cabins = (many: number) => {
  const at = Array.from({ length: Math.min(many, 300) }, (_, i) => {
    const x = 14 + ((i * 0.618034 + 0.09) % 1) * (WIDE - 28);
    const top = hillAt(x) + 16;
    return [n(x), n(top + odd(i * 9 + 5) * Math.max(6, 276 - top))] as const;
  });
  return at.length ? `<g fill="url(#lamp)">${at.map(([x, y]) => `<circle cx="${n(x + 1.5)}" cy="${n(y + 1.5)}" r="9"/>`).join("")}</g><path fill="${LAMP}" d="${at.map(([x, y]) => `M${x} ${y}h3v3h-3z`).join("")}"/>` : "";
};

/** Where a boat lies when it is there, and how near it is. The first ones are where a phone shows them too. */
const BOATS = [[612, 401, 1.2], [398, 392, 1.05], [838, 394, 1.05], [226, 356, 0.8], [972, 350, 0.78], [118, 396, 1.15], [1078, 392, 1.15], [70, 338, 0.6], [1148, 334, 0.6]] as const;
/** A rowing boat with a lantern on a pole, seen from the side, and its light on the water. */
const boat = (i: number) => {
  const [x, y, size] = BOATS[i]!;
  const hull = WALLS[(i * 3 + 1) % WALLS.length]!;
  const ripples = [0, 1, 2].map((r) => `<path d="M${n(15 - 4.5 + r + 2 * odd(i * 5 + r))} ${8 + r * 4.6}h${n(9 - r * 1.8)}" opacity="${n(0.8 - r * 0.22)}"/>`).join("");
  return `<g class="boat" transform="translate(${x} ${y}) scale(${i % 2 ? -size : size} ${size})">
<path d="M-27 3q27 5 54 0l3 3q-30 5-60 0z" fill="#0d1024" opacity=".5"/><path d="M15-4v-18" stroke="#b98a5c" stroke-width="2"/>
<path d="M-32-12q4 3 9 4h46q5-1 9-5-2 13-11 17h-41q-9-4-12-16z" fill="${hull}"/><path d="M-32-12q4 3 9 4h46q5-1 9-5" fill="none" stroke="#d9d3e6" stroke-opacity=".6" stroke-width="1.6"/><path d="M-28-4q28 4 57 0" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="1.2"/>
<path d="M-9-9-25 5" stroke="#8a5a34" stroke-width="2" stroke-linecap="round"/>
<circle cx="15" cy="-25" r="25" fill="url(#lamp)"/><rect x="11.5" y="-30" width="7" height="9" rx="1.6" fill="${LAMP}" stroke="#fff3da"/><g stroke="${LAMP}" stroke-width="2.2" stroke-linecap="round">${ripples}</g></g>`;
};

/** Where the light of everybody is: in the windows by the water, then in boats, and then up in the hills. */
export function placesOf(houses: number, lit: number) {
  const windows = Math.min(lit, Math.max(1, Math.min(houses, 12)) * WINDOWS);
  const boats = Math.min(lit - windows, BOATS.length);
  return { windows, boats, cabins: lit - windows - boats };
}

/** What is inside the picture. `lit`: how many windows. */
export function evening(houses: number, lit: number) {
  const shown = Math.max(1, Math.min(houses, 12));
  const { windows: light, boats, cabins: up } = placesOf(houses, lit);
  const stars = Array.from({ length: 70 }, (_, i) => `<circle cx="${n(odd(i) * WIDE)}" cy="${n(odd(i * 5 + 2) ** 1.3 * 128 + 6)}" r="${i % 9 ? n(0.6 + 0.5 * odd(i + 7)) : 1.5}" opacity="${n(0.35 + 0.6 * odd(i * 2))}"/>`).join("");
  const waves = Array.from({ length: 46 }, (_, i) => `M${n(odd(i * 3) * WIDE)} ${n(SHORE + 16 + odd(i * 11) * 98)}h${n(16 + 46 * odd(i + 20))}`).join("");
  return `<defs>
<linearGradient id="dusk" x2="0" y2="1"><stop stop-color="#14163a"/><stop offset=".45" stop-color="#3a3478"/><stop offset=".78" stop-color="#a0608f"/><stop offset="1" stop-color="#f0a184"/></linearGradient>
<linearGradient id="sea" x2="0" y2="1"><stop stop-color="#7d4f83"/><stop offset=".3" stop-color="#3a3370"/><stop offset="1" stop-color="#15173a"/></linearGradient>
<radialGradient id="lamp"><stop stop-color="${LAMP}" stop-opacity=".6"/><stop offset="1" stop-color="${LAMP}" stop-opacity="0"/></radialGradient></defs>
<path fill="url(#dusk)" d="M0 0h${WIDE}v${SHORE}H0z"/><g fill="#fff">${stars}</g>
<path fill="#6d4a86" opacity=".75" d="m0 214 92-46 60 18 74-52 58 34 48-14 86 52 74-30 60 22 92-62 70 40 64-22 82 56 76-44 74 20 90-58 100 48v124H0Z"/>
<path fill="#463a73" d="m0 196 70 22 88-46 96 60 84-16 92 36 118 4 130-6 96-34 74 14 92-62 84 44 72-26 104 52v72H0Z"/>
<path fill="#2b2a59" d="m0 246 130 10 120 22 190 14h330l140-18 130-26 160-20v80H0Z"/>
${cabins(up)}<path fill="url(#sea)" d="M0 ${SHORE}h${WIDE}v${HIGH - SHORE}H0z"/><path d="${waves}" stroke="#c98fa6" stroke-width="1.4" stroke-linecap="round" opacity=".32"/>
<path fill="#1b1d3d" d="M0 268q150 6 250 26l70 8-60 10H0Zm${WIDE} -14q-170 14-280 40l-60 9 70 9h270Z"/><path fill="#1b1d3d" d="M300 296h600l24 6-24 4H300l-24-4z"/>
${firs(24, 0, 250, (x) => 278 + x * 0.09, 1.25, "#121430")}${firs(26, 930, WIDE, (x) => 300 - (x - 930) * 0.1, 1.35, "#121430")}
${Array.from({ length: shown }, (_, i) => house(i, shown, Math.floor(light / shown) + (i < light % shown ? 1 : 0))).join("\n")}
${Array.from({ length: boats }, (_, i) => i).sort((a, b) => BOATS[a]![1] - BOATS[b]![1]).map(boat).join("\n")}`;
}

/** How it is said in words, for whoever doesn't see it. */
export const eveningSays = (lit: number) => `Wooden houses by a fjord at dusk. ${lit ? `${lit} ${lit === 1 ? "light is" : "lights are"} on, one for each sponsor.` : "No window is lit yet."}`;

const FACE = 72, ROW = 118;
/** A picture of its own, with who it is. `pictures`: their files as data addresses, by id. */
export function eveningPicture(houses: number, sponsors: Sponsor[], pictures: Record<number, string>) {
  const each = 150, perRow = 7;
  const room = perRow * 4;
  // With more of them than there is room for, the last place says how many.
  const more = sponsors.length > room ? sponsors.length - room + 1 : 0;
  const shown: (Sponsor | null)[] = more ? [...sponsors.slice(0, room - 1), null] : sponsors;
  const rows = Math.ceil(shown.length / perRow);
  const high = HIGH + (rows ? rows * ROW + 28 : 0);
  const faces = shown.map((s, i) => {
    const inRow = Math.min(perRow, shown.length - Math.floor(i / perRow) * perRow);
    const x = WIDE / 2 + ((i % perRow) - (inRow - 1) / 2) * each;
    const y = HIGH + 24 + Math.floor(i / perRow) * ROW;
    if (!s) return `<g transform="translate(${n(x)} ${y})"><circle cy="${FACE / 2}" r="${FACE / 2}" fill="#3a3478"/><text y="45" fill="#fff" font-size="25" font-weight="700">+${more}</text><text y="${FACE + 22}" fill="#dcd8f0" font-size="16">more</text></g>`;
    const round = s.organisation ? 14 : FACE / 2;
    const name = calledOf(s);
    return `<g transform="translate(${n(x)} ${y})"><clipPath id="c${s.id}"><rect x="${-FACE / 2}" width="${FACE}" height="${FACE}" rx="${round}"/></clipPath><rect x="${-FACE / 2}" width="${FACE}" height="${FACE}" rx="${round}" fill="#3a3478"/>${
      pictures[s.id] ? `<image href="${pictures[s.id]}" x="${-FACE / 2}" width="${FACE}" height="${FACE}" clip-path="url(#c${s.id})" preserveAspectRatio="xMidYMid slice"/>` : `<text y="46" fill="#fff" font-size="28" font-weight="700">${words([...name][0]!.toUpperCase())}</text>`
    }<text y="${FACE + 22}" fill="#dcd8f0" font-size="${[...name].length > 16 ? 14.5 : 16}">${words([...name].length > 19 ? `${[...name].slice(0, 18).join("")}…` : name)}</text></g>`;
  }).join("");
  const says = sponsors.length ? "Every sponsor lights a window" : "Every sponsor lights a window. The first is yours.";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDE} ${high}" width="${WIDE}" height="${high}" role="img" font-family="Manrope, Inter, 'Segoe UI', system-ui, -apple-system, sans-serif" text-anchor="middle"><title>${words(eveningSays(sponsors.length))}</title><clipPath id="all"><rect width="${WIDE}" height="${high}" rx="24"/></clipPath><g clip-path="url(#all)"><path fill="#15173a" d="M0 ${HIGH - 1}h${WIDE}V${high}H0z"/>${evening(houses, sponsors.length)}<text x="${WIDE / 2}" y="82" fill="#fff" font-size="38" font-weight="800" letter-spacing="-1">${says}</text>${faces}</g></svg>`;
}
