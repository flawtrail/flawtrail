import { mkdir, readdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { DEMO, contrast, readableOn } from "@flawtrail/core";
import type { Command } from "../cli";
import { Problem, say, tell } from "../say";
import { schemaAddress } from "../schemas";
import { shippedTheme, shippedThemes } from "../shipped";
import { changelog, json, startFiles } from "../start";
import { idFor, loadTheme } from "../theme";
import { onePath, short, text } from "./render";

const NAME = /^[a-z][a-z0-9-]{1,39}$/;
const COLOUR = /^#[0-9a-f]{6}$/i;

export const init: Command = {
  about: "start a new theme",
  help: `flawtrail-theme init <folder>

Makes a folder with a small theme that works, or a copy of one that comes with
Flawtrail. In a terminal it asks for what you leave out.

  --name <name>      what the theme is called
  --company <name>   your company, on the cover and in the footer
  --colour <colour>  its main colour, such as #1f5a6e
  --from <theme>     start from one that comes with Flawtrail: ${shippedThemes().join(", ")}
  --no-schema        leave out the $schema line, which editors complete the JSON files by`,
  options: { "no-schema": { type: "boolean" }, name: { type: "string" }, company: { type: "string" }, colour: { type: "string" }, color: { type: "string" }, from: { type: "string" } },
  async run(args, o) {
    const folder = resolve(onePath(args, "init"));
    const there = await readdir(folder).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT") return [];
      throw new Problem(e.code === "ENOTDIR" ? `${args[0]} is a file.` : `${args[0]} can't be used: ${e.message}`);
    });
    if (there.length) throw new Problem(`${args[0]} isn't empty. Choose a new folder.`);

    const given = { name: text(o.name), company: text(o.company), colour: text(o.colour) ?? text(o.color), from: text(o.from) };
    const answers = await ask(given, { name: words(basename(folder)), asks: !o.json && !!process.stdin.isTTY && !!process.stdout.isTTY });
    const name = answers.name.trim().slice(0, 60);
    const company = answers.company.trim().slice(0, 80);
    const { from } = answers;
    if (from && !shippedThemes().includes(from)) throw new Problem(`There is no theme "${from}". There are: ${shippedThemes().join(", ")}.`);
    const colour = colourOf(answers.colour);
    const id = NAME.test(basename(folder)) ? basename(folder) : idFor(name);

    const files = from ? await copyOf(from, { id, name, company, colour }) : startFiles({ id, name, company: company || DEMO.company, madeUp: !company, colour: colour ?? "#1f5a6e", readable: readableOn(colour ?? "#1f5a6e", "#ffffff") });
    if (o["no-schema"]) for (const file of Object.keys(files)) if (file.endsWith(".json")) files[file] = withoutSchema(files[file]!);
    for (const [file, content] of Object.entries(files)) {
      await mkdir(dirname(join(folder, file)), { recursive: true });
      await writeFile(join(folder, file), content, { encoding: file.startsWith("assets/") ? "base64" : "utf8", flag: "wx" });
    }

    const made = await loadTheme(folder);
    if (made.problems.length) throw new Error(`The new theme has a problem: ${made.problems[0]!.message}`);
    if (o.json) say(JSON.stringify({ folder, id, name, files: Object.keys(files) }));
    else {
      say(`${name} is in ${short(folder)}`, ...Object.keys(files).map((f) => `  ${f}`));
      tell("", "Look at it while you change it:", `  flawtrail-theme dev ${short(folder)}`, "See if it holds up:", `  flawtrail-theme check ${short(folder)} --visual`);
    }
    return 0;
  },
};

function withoutSchema(text: string): string {
  const { $schema, ...rest } = JSON.parse(text) as { $schema?: string };
  return $schema ? json(rest) : text;
}

function colourOf(said: string | undefined): string | undefined {
  if (!said) return undefined;
  const hex = said.startsWith("#") ? said : `#${said}`;
  const long = /^#[0-9a-f]{3}$/i.test(hex) ? `#${[...hex.slice(1)].map((c) => c + c).join("")}` : hex;
  if (!COLOUR.test(long)) throw new Problem(`${said} isn't a colour. Write one as #1f5a6e.`);
  return long.toLowerCase();
}

/** "quiet-serif" as a name: Quiet serif. */
const words = (s: string): string => {
  const w = s.replace(/[-_.\s]+/g, " ").trim();
  return w ? w[0]!.toUpperCase() + w.slice(1) : "My theme";
};

interface Answers {
  name: string;
  /** Empty: a made-up one. */
  company: string;
  colour?: string;
  from?: string;
}

/** What wasn't given. Without anybody at a terminal it is decided here. */
async function ask(given: Partial<Answers>, { name, asks }: { name: string; asks: boolean }): Promise<Answers> {
  const { name: named, company, colour, from } = given;
  if (!asks) return { name: named || name, company: company ?? "", colour, from };
  const io = createInterface({ input: process.stdin, output: process.stderr });
  /** Asks until it is an answer. */
  const question = async (q: string, check: (a: string) => unknown = () => {}): Promise<string> => {
    for (;;) {
      const a = (await io.question(q)).trim();
      try {
        check(a);
        return a;
      } catch (e) {
        if (!(e instanceof Problem)) throw e;
        tell(e.message);
      }
    }
  };
  try {
    const themes = shippedThemes();
    return {
      name: named || (await question(`Name of the theme (${name}): `)) || name,
      company: company ?? (await question(`Your company (${DEMO.company}, made up): `)),
      from: from ?? ((await question(`Start from ${themes.join(", ")}, or a small one of its own (Enter): `, (a) => {
        if (a && !themes.includes(a)) throw new Problem("There is no such theme.");
      })) || undefined),
      colour: colour ?? ((await question("Main colour, such as #1f5a6e (Enter for its own): ", colourOf)) || undefined),
    };
  } finally {
    io.close();
  }
}

type Values = { colors?: Record<string, unknown>; tables?: Record<string, unknown>; cover?: Record<string, unknown>; identity?: Record<string, unknown> } & Record<string, unknown>;

/** A theme that comes with Flawtrail as the start of somebody's own, in their colour. */
async function copyOf(from: string, { id, name, company, colour }: { id: string; name: string; company: string; colour?: string }): Promise<Record<string, string>> {
  const files = await shippedTheme(from);
  const { $schema: _, source: __, demo, values, ...about } = JSON.parse(files["theme.json"]!) as { $schema?: string; source?: string; demo?: string[]; values: Values; name: string; version: string; publisher: string; license: string };
  const old = String(values.colors?.primary ?? "");
  let settings = files["settings.json"] === undefined ? undefined : (JSON.parse(files["settings.json"]) as unknown);
  if (colour && COLOUR.test(old)) {
    const paint = (v: unknown): unknown =>
      typeof v === "string" ? (v.toLowerCase() === old.toLowerCase() ? colour : v) : Array.isArray(v) ? v.map(paint) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, paint(x)])) : v;
    Object.assign(values, paint(values));
    settings = settings && paint(settings);
    stayReadable(values, colour);
  }
  const mine = company && company !== DEMO.company;
  if (mine) values.identity = { ...values.identity, companyName: company };
  return {
    ...files,
    "theme.json": json({
      $schema: schemaAddress("theme"), ...about, id, name, version: "1.0.0",
      ...(mine && { publisher: company }),
      ...(demo?.length && !mine && { demo }), values,
    }),
    ...(settings !== undefined && { "settings.json": json({ $schema: schemaAddress("settings"), ...(settings as object) }) }),
    "CHANGELOG.md": changelog(`Made from ${about.name} ${about.version} by ${about.publisher} (${about.license}).`),
  };
}

/** What was written in the old colour, or on it, has to be read in the new one too. */
function stayReadable(values: Values, colour: string) {
  const paper = String(values.colors?.background ?? "#ffffff");
  for (const key of ["heading", "link", "text", "muted"]) if (values.colors?.[key] === colour) values.colors[key] = readableOn(colour, paper);
  for (const [part, ground, ink] of [["tables", "headerBackground", "headerText"], ["cover", "background", "textColor"]] as const) {
    const set = values[part];
    if (set?.[ground] === colour && contrast(colour, String(set[ink] ?? "#000000")) < 4.5) set[ink] = contrast(colour, "#ffffff") >= 4.5 ? "#ffffff" : "#14181b";
  }
}
