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
export type SceneName = "pile" | "agent" | "triage" | "report" | "plugins" | "tool" | "owner" | "retest" | "fixed" | "vdp" | "themes" | "nomore" | "ending";
export type Colour = "night" | "violet" | "red" | "amber" | "green";

interface Scene {
  name: SceneName;
  beats: number;
  /** For the list of chapters. */
  title?: string;
  /** The first fills the picture for a beat and then goes under it. The others take its place there. */
  words?: [beat: number, text: string][];
  /** How many beats it does, when that isn't one. */
  fills?: number;
  colour?: Colour;
  /** What happens, for whoever can't see it. */
  line?: string;
}
const STORY: Scene[] = [
  { name: "pile", beats: 4, title: "The old way", line: "A report is saved under a new name eight times in one night, from report.docx at 16:12 to report_ok_really_final_now.docx at 03:14. Then all eight are selected and swept away." },
  { name: "agent", beats: 8, title: "An agent finds it", line: "An AI agent tries another customer's power meter. Four requests are refused. The fifth goes through, and turns off the power in somebody else's home." },
  { name: "triage", beats: 8, title: "A human verifies it", words: [[12, "A human verifies it."], [18, "Accepted."]], colour: "violet", line: "What the agent found waits in a queue. A tester reads it, down to the request and the answer that prove it, and accepts it." },
  { name: "report", beats: 12, title: "The team reports it", words: [[20, "The team reports it."], [28, "As PDF or Word."]], colour: "night", line: "Aisha, Jonas and Ingrid write in the same finding at the same time, each with their name beside the cursor. It is in the report, which can be downloaded as PDF or Word." },
  { name: "plugins", beats: 8, title: "There's a plugin for that", words: [[32, "There's a plugin for that."], [35.75, "You see what it may do."], [39, "Installed."]], fills: 1.5, colour: "violet", line: "The icons of seventeen plugins come up, among them Slack, GitHub and ServiceNow. The administrator finds the one for Jira, reads what it may do and what AI agents may use it for, and installs it." },
  { name: "tool", beats: 8, title: "Agents use plugins too", words: [[40, "Agents use them too."], [42.25, "But they ask first."], [46, "Yes."]], colour: "night", line: "The agent asks the plugin for a Jira ticket. Nothing is sent until a person has read it. The owner of the meters says yes, and the ticket SEC-142 is on the finding." },
  { name: "owner", beats: 6, title: "The owner fixes it", words: [[48, "The owner fixes it."], [53, "Ready for a retest."]], colour: "amber", line: "The owner says that the work has begun, writes what has changed and asks for a retest." },
  { name: "retest", beats: 6, title: "A tester confirms it", words: [[54, "A tester confirms it."], [59, "Fixed?"]], colour: "amber", line: "The tester sends the same request once more and records that it's fixed." },
  { name: "fixed", beats: 4, title: "The fix holds", line: "The request that went through is refused now." },
  { name: "vdp", beats: 8, title: "Others can report too", words: [[64, "Let others report too."], [66.25, "With Flawtrail VDP."], [69, "Only you can read it."], [70.5, "And you can reply."]], colour: "night", line: "With Flawtrail VDP, a company has a page for people outside it who find a vulnerability. Somebody writes a report there without an account and sets the severity to high. It's encrypted before it's sent, and only the company can read it. The reply is on a private page." },
  { name: "themes", beats: 8, title: "In your own design", words: [[72, "In your own design."], [78.5, "Eleven to start from."]], colour: "violet", line: "One report in all eleven themes, dealt like cards, faster and faster, until they stand side by side. No more report_final_FINAL.docx: it is crossed out. Then the name, and the address of the live demo." },
  { name: "nomore", beats: 2 },
  { name: "ending", beats: 6 },
];
const before = (i: number) => STORY.slice(0, i).reduce((n, s) => n + s.beats, 0);
export const BEATS = before(STORY.length);
export const FRAMES = BEATS * BEAT;

/** As above, with the beat each begins on. */
export const ACTS = STORY.map((s, i) => ({ ...s, from: before(i), to: before(i + 1) }));
/** The beat a scene begins on. */
export const from = (name: SceneName) => ACTS.find((a) => a.name === name)!.from;
/** What a night with a report in Word looks like. */
export const PILE: [beat: number, name: string, time: string][] = [
  [0, "report.docx", "16:12"],
  [0.5, "report_v2.docx", "18:40"],
  [1, "report_final.docx", "21:05"],
  [1.5, "report_final_FINAL.docx", "23:47"],
  [2, "report_FINAL_jonas_edits.docx", "00:31"],
  [2.25, "report_FINAL_use_this_one.docx", "01:58"],
  [2.5, "report_FINAL_use_this_one (1).docx", "02:36"],
  [2.75, "report_ok_really_final_now.docx", "03:14"],
];
/** All of them are selected, and gone. */
export const SWEPT = { selected: 3, gone: 3.5 };
/** One report in each theme that comes with Flawtrail, from dark to light: in any other order, pages that follow each other this quickly would flash. */
export const THEMES = ["mosaic", "assurance", "monogram", "stripes", "corporate", "technical", "perimeter", "fathom", "flawtrail", "nordic", "editorial"] as const;
/** The beat on which each is dealt. The first stays for a beat, and each one for less than the one before. */
export const DEALT = THEMES.reduce<number[]>((at, _, i) => [...at, i > 1 ? at[i - 1]! + 0.75 * 0.88 ** (i - 2) : i ? 73.75 : 72.5], []);
/** Then all of them are seen at once. */
export const WALL = 78.5;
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
  { shot: "triage", runs: [[13, 0.5], [14.5, 1.3], [15.25, 2], [18, 4.167], [20, 5.6]], views: [{ beat: 13, x: 968, y: 376, zoom: 2.05 }, { beat: 18.1, x: 760, y: 390, zoom: 1.15 }] },
  { shot: "write", runs: [[21, 0.4], [28, 5.6]], views: [{ beat: 21, x: 590, y: 398, zoom: 1.83 }] },
  { shot: "report", runs: [[28, 0.2], [30, 1.367], [32, 2.85]], views: [{ beat: 28, x: 1040, y: 215, zoom: 2.65 }] },
  { shot: "store", runs: [[33.4, 0.35], [35.25, 1.9], [35.5, 2.083], [38.25, 3.7], [39, 4.133], [40, 5.233]], views: [{ beat: 33.4, x: 870, y: 360, zoom: 1.55 }, { beat: 35.6, x: 995, y: 355, zoom: 2.9 }, { beat: 37.4, x: 870, y: 450, zoom: 1.6 }, { beat: 38.6, x: 760, y: 385, zoom: 1.19 }] },
  { shot: "ticket", runs: [[44, 0.85], [44.5, 1.367], [44.75, 1.55], [46, 3.033], [46.5, 3.4], [48, 4.7]], views: [{ beat: 44, x: 1000, y: 430, zoom: 2.2 }, { beat: 44.6, x: 640, y: 320, zoom: 1.75 }, { beat: 46.2, x: 1010, y: 440, zoom: 2.2 }] },
  { shot: "owner", runs: [[49, 0.4], [49.75, 1.167], [50.75, 2.467], [51, 2.87], [52.5, 4.85], [53, 5.367], [54, 6.5]], views: [{ beat: 49, x: 760, y: 313, zoom: 1.23 }, { beat: 50.85, x: 640, y: 322, zoom: 1.75 }, { beat: 53.1, x: 760, y: 313, zoom: 1.23 }] },
  { shot: "retest", runs: [[55, 0.4], [55.75, 1.3], [56.5, 2.867], [57, 3.467], [58.5, 5.3], [59, 6.033], [60, 7]], views: [{ beat: 55, x: 760, y: 390, zoom: 1.23 }, { beat: 55.85, x: 640, y: 250, zoom: 1.6 }, { beat: 58.55, x: 640, y: 410, zoom: 1.6 }, { beat: 59.2, x: 760, y: 390, zoom: 1.23 }] },
  { shot: "vdp", runs: [[65, 0.35], [66, 1.267], [66.1, 1.37]], views: [{ beat: 65, x: 340, y: 283, zoom: 1.95 }] },
  { shot: "vdp", runs: [[66.1, 2.1], [67.45, 3.98]], views: [{ beat: 66.1, x: 285, y: 215, zoom: 2.35 }] },
  { shot: "vdp", runs: [[67.45, 4.9], [67.75, 5.167], [68.25, 5.8], [69, 6.867], [69.5, 7.05]], views: [{ beat: 67.45, x: 300, y: 210, zoom: 2.2 }, { beat: 68.5, x: 300, y: 480, zoom: 2.2 }] },
  { shot: "vdp", runs: [[69.5, 7.1], [70.5, 8.2]], views: [{ beat: 69.5, x: 365, y: 160, zoom: 1.8 }] },
  { shot: "vdp", runs: [[70.5, 8.75], [72, 10.3]], views: [{ beat: 70.5, x: 355, y: 308, zoom: 1.74 }] },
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
