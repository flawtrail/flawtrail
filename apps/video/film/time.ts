// The film, in order and in beats: what is seen when, and the words. Everything happens on a
// beat of the music (music.ts), and what somebody does in the app is played faster or slower
// so that the click lands on one. The website reads this too, for its chapters.
import shots from "./shots.json" with { type: "json" };
import type { Facts } from "./shot.ts";

export const FPS = 60;
export const WIDTH = 1920;
export const HEIGHT = 1080;
/** Frames in a beat: 128 and a half of them in a minute. */
export const BEAT = 28;
const seconds = (beats: number) => (beats * BEAT) / FPS;
export const beatOf = (time: number) => (time * FPS) / BEAT;

export type ShotName = keyof typeof shots;
export const SHOTS = shots as Record<ShotName, Facts>;
export type SceneName = "agent" | "triage" | "report" | "owner" | "retest" | "fixed" | "recap" | "ending";
export type Colour = "night" | "violet" | "red" | "amber" | "green";

interface Scene {
  name: SceneName;
  beats: number;
  /** For the list of chapters. */
  title?: string;
  /** The first fills the picture for a beat and then goes under it. The others take its place there. */
  words?: [beat: number, text: string][];
  colour?: Colour;
  /** What happens, for whoever can't see it. */
  line?: string;
}
const STORY: Scene[] = [
  { name: "agent", beats: 8, title: "An agent finds it", line: "An AI agent tries another customer's power meter. Four requests are refused. The fifth goes through, and turns off the power in somebody else's home." },
  { name: "triage", beats: 10, title: "A human verifies it", words: [[8, "A human verifies it."], [15, "Accepted."]], colour: "violet", line: "What the agent found waits in a queue. A tester reads it, down to the request and the answer that prove it, and accepts it." },
  { name: "report", beats: 16, title: "The team reports it", words: [[18, "The team reports it."], [26, "As PDF or Word."], [30, "In your own design."]], colour: "night", line: "Aisha, Jonas and Ingrid write in the same finding at the same time, each with their name beside the cursor. It is in the report, which can be downloaded as PDF or Word. Pages pass by in seven themes." },
  { name: "owner", beats: 8, title: "The owner fixes it", words: [[34, "The owner fixes it."], [41, "Ready for a retest."]], colour: "amber", line: "The owner of the meters says that the work has begun, writes what has changed and asks for a retest." },
  { name: "retest", beats: 8, title: "A tester confirms it", words: [[42, "A tester confirms it."], [49, "Fixed?"]], colour: "amber", line: "The tester sends the same request once more and records that it's fixed." },
  { name: "fixed", beats: 4, title: "The fix holds", line: "The request that went through is refused now." },
  { name: "recap", beats: 6, title: "Try it yourself", line: "The five steps once more, from the agent to the tester. Then the name, and the address of the live demo." },
  { name: "ending", beats: 8 },
];
const before = (i: number) => STORY.slice(0, i).reduce((n, s) => n + s.beats, 0);
export const BEATS = before(STORY.length);
export const FRAMES = BEATS * BEAT;

/** As above, with the beat each begins on. */
export const ACTS = STORY.map((s, i) => ({ ...s, from: before(i), to: before(i + 1) }));
/** The beat a scene begins on. */
export const from = (name: SceneName) => ACTS.find((a) => a.name === name)!.from;
/** What the film is about, in five lines. */
export const STEPS = ACTS.slice(0, 5);
/** Pages of reports pass by from this beat until the end of their scene. */
export const PAGES_FROM = 30;
export const SCENES = ACTS.map((a) => ({ name: a.name, title: a.title, line: a.line ?? "", at: seconds(a.from), seconds: seconds(a.beats) }));

/** Where the camera is from this beat on, in the app's own pixels. */
export interface View { beat: number; x: number; y: number; zoom: number }
export interface Cut {
  shot: ShotName;
  /** Which second of the shot is seen on which beat. In between it runs evenly. */
  runs: [beat: number, second: number][];
  views: View[];
}
export const CUTS: Cut[] = [
  { shot: "triage", runs: [[9, 0.5], [11, 1.3], [12, 2], [15, 4.167], [18, 5.7]], views: [{ beat: 9, x: 968, y: 376, zoom: 2.05 }, { beat: 15.1, x: 760, y: 390, zoom: 1.15 }] },
  { shot: "write", runs: [[19, 0.4], [26, 5.3]], views: [{ beat: 19, x: 590, y: 398, zoom: 1.83 }] },
  { shot: "report", runs: [[26, 0.2], [28, 1.367], [30, 2.85]], views: [{ beat: 26, x: 1040, y: 215, zoom: 2.65 }] },
  { shot: "owner", runs: [[35, 0.3], [36, 1.167], [37.5, 2.467], [38, 2.85], [40.25, 5.55], [41, 6.1], [42, 7]], views: [{ beat: 35, x: 760, y: 313, zoom: 1.23 }, { beat: 37.6, x: 640, y: 322, zoom: 1.75 }, { beat: 41.1, x: 760, y: 313, zoom: 1.23 }] },
  { shot: "retest", runs: [[43, 0.3], [44, 1.3], [45, 2.867], [45.5, 3.467], [48.25, 5.58], [49, 6.467], [50, 7.2]], views: [{ beat: 43, x: 760, y: 390, zoom: 1.23 }, { beat: 44.1, x: 640, y: 250, zoom: 1.6 }, { beat: 48.3, x: 640, y: 410, zoom: 1.6 }, { beat: 49.2, x: 760, y: 390, zoom: 1.23 }] },
];

/** The second of a shot that is seen on a beat. */
export function secondAt({ runs }: Cut, beat: number) {
  const i = Math.max(1, runs.findIndex(([b]) => b > beat));
  const [[b0, s0], [b1, s1]] = [runs.at(i - 1)!, runs[i] ?? runs.at(-1)!];
  return b1 === b0 ? s0 : s0 + ((s1 - s0) * Math.min(beat, b1) - (s1 - s0) * b0) / (b1 - b0);
}
export const endOf = (cut: Cut) => cut.runs.at(-1)![0];
/** When somebody clicks, in seconds of the film. */
export const CLICKS = CUTS.flatMap((cut) => cut.runs.filter(([, s]) => SHOTS[cut.shot].clicks.some((c) => Math.abs(c - s) < 0.02)).map(([b]) => seconds(b)));

/** The finding is red until somebody works on it, and green when the fix holds. */
export const TURNS = { fixing: seconds(from("owner")), fixed: seconds(from("fixed")) };
