import { mkdir, readdir, writeFile, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { THEME_ENDING, writeTheme } from "@flawtrail/plugin-kit/theme";
import { isThemeFile, themeToFiles } from "@flawtrail/plugin-kit/theme-files";
import type { Command } from "../cli";
import { Problem, say, tell } from "../say";
import { loadTheme, openThemeFile } from "../theme";
import { besideTheme, onePath, short, text, working } from "./render";

export const pack: Command = {
  about: "make the file that Flawtrail imports",
  help: `flawtrail-theme pack <folder> [--share]

Makes one file of the folder, for Settings, Report themes, Import. Your company's
name and logo stay in it.

  --share        for others, as in the public list of themes
  --out <file>   where to (beside the folder)`,
  options: { share: { type: "boolean" }, out: { type: "string" } },
  async run(args, o) {
    const found = await loadTheme(onePath(args, "pack"));
    if (!found.isFolder) throw new Problem(`${args[0]} is a file already.`);
    const { theme, assets } = working(found);
    if (!theme) throw new Problem(`${found.name} doesn't work yet.`, 1);
    const own = {
      format: "flawtrail-theme",
      formatVersion: 1,
      name: theme.name,
      description: theme.description,
      exportedAt: new Date().toISOString(),
      tokens: theme.tokens,
      components: theme.components,
      assets: theme.assets.map((a) => ({ id: a.id, name: a.name, mime: assets.get(a.id)!.type, data: a.data })),
    };
    const to = resolve(text(o.out) ?? besideTheme(found, o.share ? `${theme.id}-${theme.version}${THEME_ENDING}` : `${theme.id}.flawtrail-theme.json`));
    await mkdir(dirname(to), { recursive: true });
    await writeFile(to, o.share ? writeTheme(theme) : `${JSON.stringify(own, null, 2)}\n`);
    say(o.json ? JSON.stringify({ file: to }) : short(to));
    if (o.share && !o.json) tell("Others get what is in it. Is the company in it made up, and may each font and picture be passed on?");
    return 0;
  },
};

export const open: Command = {
  about: "make a folder of such a file again",
  help: `flawtrail-theme open <file> <new folder>

Takes a theme that was exported from Flawtrail, or shared, apart into a folder.`,
  options: {},
  async run([from, to, ...more], { json }) {
    if (!from || !to || more.length) throw new Problem("Say which file and which folder: flawtrail-theme open <file> <new folder>");
    const text = await readFile(from, "utf8").catch((e: NodeJS.ErrnoException) => {
      throw new Problem(e.code === "EISDIR" ? `${from} is a folder.` : `There is no ${from}.`);
    });
    const files = Object.entries(themeToFiles(openThemeFile(text)));
    // It can come from anywhere, and a name in it can point out of the folder.
    const odd = files.find(([name]) => !isThemeFile(name));
    if (odd) throw new Problem(`There is a part in it with a name a theme can't have: ${odd[0].slice(0, 60)}`, 1);
    const folder = resolve(to);
    await mkdir(folder, { recursive: true });
    if ((await readdir(folder)).length) throw new Problem(`${to} isn't empty. Choose a new folder.`);
    for (const [name, content] of files) {
      await mkdir(dirname(join(folder, name)), { recursive: true });
      await writeFile(join(folder, name), content, { encoding: name.startsWith("assets/") ? "base64" : "utf8", flag: "wx" });
    }
    say(json ? JSON.stringify({ folder, files: files.map(([name]) => name) }) : short(folder));
    return 0;
  },
};
