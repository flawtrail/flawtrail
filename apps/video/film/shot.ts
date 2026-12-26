// What the recorder writes down and the film plays (record/recorder.ts).

/** The app is filmed in a window of this size, three times as sharp, so that the camera can go close. Below it there is room for the words. */
export const VIEW = { width: 1280, height: 640 };
export const SHARP = 3;
/** Pictures of the app in a second. The film has twice as many, for the pointer and the camera. */
export const APP_FPS = 30;

/** When things happen in a shot, in seconds from its start. */
export interface Facts {
  seconds: number;
  marks: Record<string, number>;
  clicks: number[];
  typed: { from: number; to: number; who: "me" | "other" }[];
}
export interface Recorded extends Omit<Facts, "seconds"> {
  name: string;
  /** Which picture is seen, for each frame. Most are seen more than once. */
  frames: number[];
  /** The hand in the same frames: x, y, and 1 while it presses. */
  pointer: [x: number, y: number, down: number][];
}
