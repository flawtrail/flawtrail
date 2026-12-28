/** How much larger than on a screen the pictures are taken. The website makes the sizes it needs from them, and is sharp on any screen. A part of a screen is shown about as large as it is, and a phone has three dots for each. */
export const PICTURE_SCALE = { screen: 2, cut: 3 } as const;
/** How much larger than in the app they are when somebody has them shown large. */
const LARGE = 1.4;
/** A whole screen. The side menu is folded away: it is the same in every picture. */
export const SCREEN = [1200, 750] as const;

/** Pictures that show only a part of a screen: how large it is in the app. scripts/pictures.ts cuts them out, and pages keep the room for them. */
export const CUTS = {
  jira: [376, 400],
  matrix: [900, 660],
  attack: [794, 1123],
  scanners: [902, 700],
  permissions: [504, 736],
  share: [510, 546],
  password: [662, 317],
  asked: [670, 480],
  plan: [780, 476],
  waits: [657, 370],
  locked: [860, 690],
  connect: [412, 468],
  // From `./gradlew pictures` in flawtrail-burp, where the screens are.
  burp: [390, 227],
  // From `pnpm test:browser pictures` in the repository vdp, as the whole screens of it are: vdp and vdp-private.
  "vdp-score": [826, 742],
} as const satisfies Record<string, readonly [number, number]>;

/** A page of a report is on white paper in the dark too, and this one is a picture of the plugin's own. */
const PAPERS: Record<string, { src: string; dots: number }> = { attack: { src: "/plugins/attack/screenshots/report.png", dots: 1191 } };

export const sizeOf = (name: string) => {
  const [width, height] = name in CUTS ? CUTS[name as keyof typeof CUTS] : SCREEN;
  return { width: Math.round(width * LARGE), height: Math.round(height * LARGE), whole: !(name in CUTS) };
};

/** The files of a picture of the app: for a light page, and for a dark one if that is another. */
export function filesOf(name: string): { src: string; dots: number; mode?: "light" | "dark" }[] {
  if (PAPERS[name]) return [PAPERS[name]];
  const dots = name in CUTS ? CUTS[name as keyof typeof CUTS][0] * PICTURE_SCALE.cut : SCREEN[0] * PICTURE_SCALE.screen;
  return (["light", "dark"] as const).map((mode) => ({ src: `/pictures/${name}-${mode}.webp`, dots, mode }));
}

/** Screens that there is a picture of in another language too, as scripts/pictures.ts takes them. */
const IN_OTHERS: readonly string[] = ["owner-nb"];
/** A picture for a page in a language. */
export const pictureIn = (language: string, name: string) => (IN_OTHERS.includes(`${name}-${language}`) ? `${name}-${language}` : name);

/** How large GitHub is asked for the pictures of people (scripts/github.ts). */
export const FACE = 256;

export const PICTURE_QUALITY = 84;
const WIDTHS = [96, 160, 240, 360, 540, 800, 1200, 1700, 2400];
/** How wide a picture is made, in dots: a few sizes, and the last one is as sharp as it gets. */
export const widthsOf = (most: number) => [...WIDTHS.filter((w) => w < most * 0.9), Math.round(most)];
