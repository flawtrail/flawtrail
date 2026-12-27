// What read-word.mjs and read-pdf.mjs share: the way in and out.

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const MB = 1024 * 1024;
const MAX = { file: 100 * MB, words: 160 };

/** Something to tell the person who gave us the file. */
export class Problem extends Error {}

export const round = (n, digits = 1) => (Number.isFinite(n) ? Number(n.toFixed(digits)) : undefined);
/** Without what is empty. */
export const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length) && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v).length)));
/** Text from the file, for a person to read: one line, not too long. */
export const words = (s) => {
  const line = String(s ?? "").replace(/[\p{C}\s]+/gu, " ").trim();
  return line.length > MAX.words ? `${line.slice(0, MAX.words)}…` : line;
};

/**
 * Runs a reader and prints what it found. `read` gets the bytes, and gives back the
 * look and its pictures: `file` is a name of ours, never one from the document.
 */
export function run(usage, read) {
  const [from, to] = process.argv.slice(2);
  try {
    if (!from || !to) throw new Problem(`Say which file, and a new folder for its pictures: node ${usage}`);
    if (statSync(from).size > MAX.file) throw new Problem("This file is larger than 100 MB. That isn't a template.");
    const bytes = readFileSync(from);
    const folder = resolve(to);
    mkdirSync(folder, { recursive: true });
    if (readdirSync(folder).length) throw new Problem(`${folder} isn't empty. Choose a new folder.`);
    const { look, pictures } = read(bytes);
    const list = pictures.map(({ bytes: data, where, shown, note, ...p }) => {
      if (data) writeFileSync(join(folder, p.file), data, { flag: "wx" });
      return clean({ ...p, where: [...where], shown, pixelsPerInch: p.width && shown?.width ? Math.round(p.width / (shown.width / 25.4)) : undefined, note });
    });
    console.log(JSON.stringify({ units: "Sizes and spacing in points, lengths in millimetres, letterSpacing in times the size.", ...look, pictures: list }, null, 1));
  } catch (e) {
    console.error(e instanceof Problem ? e.message : e?.code === "ENOENT" ? `There is no file ${from}.` : `This file couldn't be read: ${e?.message}`);
    process.exitCode = 1;
  }
}
