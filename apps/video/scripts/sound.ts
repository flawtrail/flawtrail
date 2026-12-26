// Puts the music under the film:  pnpm --filter @flawtrail/video sound
//
// After a change to film/music.ts. Making the film (render.ts) does it too.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { music, RATE } from "../film/music.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const [TRACK, SILENT, DONE] = [here("../out/music.wav"), here("../out/silent.mp4"), here("../out/film.mp4")];
/** The film as people see it. */
const SHOWN = here("../../website/public/film/film.mp4");

/** As a file that ffmpeg reads: two channels of numbers, with a word before them about what they are. */
export function writeMusic(to = TRACK) {
  const [left, right] = music();
  const data = Buffer.alloc(left.length * 8);
  left.forEach((l, i) => { data.writeFloatLE(l, i * 8); data.writeFloatLE(right[i]!, i * 8 + 4); });
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(3, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 8, 28); head.writeUInt16LE(8, 32); head.writeUInt16LE(32, 34);
  head.write("data", 36); head.writeUInt32LE(data.length, 40);
  writeFileSync(to, Buffer.concat([head, data]));
}

/** As loud as other films on the web, and never too loud for a moment. Measured first, so that all of it is turned by the same amount: in one go, ffmpeg makes quiet parts louder and loud ones quieter as it comes to them. */
function loudness() {
  const wanted = "loudnorm=I=-15:TP=-1.5:LRA=9";
  const said = spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", TRACK, "-af", `${wanted}:print_format=json`, "-f", "null", "-"], { encoding: "utf8" }).stderr;
  const is = JSON.parse(said.slice(said.lastIndexOf("{"), said.lastIndexOf("}") + 1)) as Record<string, string>;
  return `${wanted}:linear=true:measured_I=${is.input_i}:measured_TP=${is.input_tp}:measured_LRA=${is.input_lra}:measured_thresh=${is.input_thresh}:offset=${is.target_offset}`;
}

export function addSound() {
  writeMusic();
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", SILENT, "-i", TRACK, "-map", "0:v", "-map", "1:a", "-af", loudness(), "-ar", "48000", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", DONE]);
  cpSync(DONE, SHOWN);
}

if (import.meta.main) {
  if (process.argv[2] === "only") writeMusic();
  else addSound();
}
