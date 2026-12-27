/** Everything in the pictures is drawn this much larger than on a screen, so that it is sharp on a good one. */
export const PICTURE_SCALE = 1.4;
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
} as const satisfies Record<string, readonly [number, number]>;

export const sizeOf = (name: string) => {
  const [width, height] = name in CUTS ? CUTS[name as keyof typeof CUTS] : SCREEN;
  return { width: Math.round(width * PICTURE_SCALE), height: Math.round(height * PICTURE_SCALE), whole: !(name in CUTS) };
};
