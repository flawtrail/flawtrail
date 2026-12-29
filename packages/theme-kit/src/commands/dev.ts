import { randomBytes } from "node:crypto";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { BUILTIN_CATALOGUE } from "@flawtrail/core";
import type { Command } from "../cli";
import { assetAnswer, choiceFrom, maker, reportAnswer, type Maker } from "../files";
import { readReportFile, type OwnReport } from "../report-file";
import { isOpenPage, type OpenPage, type Preview } from "../inspection";
import { announce } from "../mcp/previews";
import { file, isKey, json, serve } from "../server";
import { Problem, place, say, tell } from "../say";
import { loadTheme, watchTheme, type Theme, type WorkingTheme } from "../theme";
import { onePath, text } from "./render";

/** Of the kit. Not one that the app or its plugin host has. */
const PORT = 4460;

/** What the page knows without a report. */
export interface DevState {
  name: string;
  path: string;
  version: string;
  problems: Theme["problems"];
  notes: Theme["notes"];
  /** What is shown is from before the last change, which doesn't work. */
  behind: boolean;
  /** The theme's file name of the report somebody gave. */
  own: string | null;
  /** Why the report file or the theme can't be read at all. */
  error: string | null;
  /** Built-in components that the theme draws its own way, and those that are its own. */
  components: { overrides: string[]; own: string[] };
}

export const dev: Command = {
  about: "show it on real pages while you change it",
  help: `flawtrail-theme dev <folder>

Opens a page on this computer that shows the theme as Flawtrail prints it, and
follows every change you save. Ends with Ctrl+C.

  --port <number>   (${PORT}, or the next one that is free)
  --report <file>   with a report of your own as well. "flawtrail-theme reference report" says how
  --in-editor       for an extension that shows the page inside an editor like VS Code. The
                    address then has a key, and nobody without it can put the page in theirs`,
  options: { port: { type: "string" }, report: { type: "string" }, "in-editor": { type: "boolean" } },
  async run(args, o) {
    const path = onePath(args, "dev");
    const port = o.port === undefined ? PORT : Number(o.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Problem(`${String(o.port)} isn't a port.`);
    const reportPath = text(o.report);

    let latest = await loadTheme(path);
    let own: OwnReport | undefined = reportPath ? await readReportFile(reportPath) : undefined;
    let shown: WorkingTheme | undefined = latest.checked && !latest.problems.length ? (latest as WorkingTheme) : undefined;
    let error: string | null = null;
    let round = 0;
    const listeners = new Set<(event: string) => void>();
    const problems = () => {
      for (const p of latest.problems) tell(`  ${place(p)}  ${p.message}`);
      if (error) tell(`  ${error}`);
    };

    let reading: Promise<void> | undefined;
    const reload = async () => {
      try {
        latest = await loadTheme(path);
        if (reportPath) own = await readReportFile(reportPath);
        error = null;
        if (latest.checked && !latest.problems.length) shown = latest as WorkingTheme;
      } catch (e) {
        if (!(e instanceof Problem)) throw e;
        error = e.message;
      }
      round++;
      tell(`${new Date().toLocaleTimeString()}  ${latest.problems.length || error ? "Saved, with a problem:" : "Saved"}`);
      problems();
      for (const send of listeners) send(String(round));
    };
    // One after the other: a slow one mustn't end after the one that came later.
    const changed = () => (reading = (reading ?? Promise.resolve()).then(reload).catch((e: unknown) => tell(String(e))));
    const stops = [watchTheme(path, changed), ...(reportPath ? [watchTheme(reportPath, changed)] : [])];

    const key = o["in-editor"] ? randomBytes(16).toString("hex") : "";
    let make: Maker | undefined;
    const works = () => {
      if (!shown) throw new Problem("The theme doesn't work yet. Put its problems right first.");
      return { theme: shown, own };
    };
    /** The pages that are open now, with what each has said last. */
    const pages = new Map<string, { page: OpenPage | null; at: number }>();
    const agents = randomBytes(16).toString("hex");
    const server = await serve(async (what, query, { live, sent, key: said }) => {
      const id = /^[0-9a-f]{32}$/.exec(query.get("page") ?? "")?.[0];
      if (what === "/changes") {
        live((send) => {
          const mine = { page: null, at: Date.now() };
          listeners.add(send);
          if (id) pages.set(id, mine);
          return () => {
            listeners.delete(send);
            // It can have come again before this one was gone.
            if (id && pages.get(id) === mine) pages.delete(id);
          };
        });
        return undefined;
      }
      if (what === "/inspector" && sent !== undefined) {
        const it = id && pages.get(id);
        if (!it) return json({ message: "This page isn't open." }, 404);
        it.page = isOpenPage(sent) ? sent : null;
        if (it.page?.state.because !== "pages") it.at = Date.now();
        return json({}, it.page ? 200 : 400);
      }
      if (what === "/inspector") {
        if (!isKey(said, agents)) return json({ message: "This needs the key." }, 403);
        const open = [...pages].slice(-20).map(([id, { page, at }]) => ({ id, page, ago: Math.max(0, Math.round((Date.now() - at) / 1000)) }));
        return json({ version: shown?.version ?? "", inEditor: !!key, pages: open } satisfies Preview);
      }
      if (what === "/state") return json(stateOf());
      if (what.startsWith("/assets/")) return assetAnswer(works(), what);
      if (what === "/report") return reportAnswer(works(), choiceFrom(query, !!own));
      if (what === "/pdf" || what === "/docx") {
        make ??= await maker();
        const [it, choice] = [works(), choiceFrom(query, !!own)];
        const name = `${it.theme.theme?.id ?? "report"}${what === "/pdf" ? ".pdf" : ".docx"}`;
        return what === "/pdf" ? file("application/pdf", (await make.pdf(it, choice)).file, name) : file("application/vnd.openxmlformats-officedocument.wordprocessingml.document", await make.word(it, choice), name);
      }
      return undefined;
    }, port, key, ["/inspector"]);
    const url = `${server.origin}/${key && `?key=${key}`}`;

    const stateOf = (): DevState => {
      const code = Object.keys(shown?.checked.tokens.code?.components ?? {});
      const builtin = new Set(BUILTIN_CATALOGUE.map((c) => c.name));
      return {
        name: latest.name, path: latest.path, version: `${round}`, problems: latest.problems, notes: latest.notes, error,
        behind: !!shown && shown !== latest, own: reportPath ? reportPath.split(/[\\/]/).at(-1)! : null,
        components: { overrides: code.filter((n) => builtin.has(n)), own: code.filter((n) => !builtin.has(n)) },
      };
    };

    const leave = await announce(path, server.port, agents).catch((e: Error) => tell(`Agents can't see what you select here: ${e.message}`));
    say(o.json ? JSON.stringify({ url, port: server.port }) : `${latest.name}: ${url}`);
    if (!o.json) tell("It follows every change you save. Ctrl+C ends it.");
    problems();
    if (!(await stat(path)).isDirectory()) tell(`${extname(path)} is a file. Take it apart first to change it: flawtrail-theme open ${path} <new folder>`);

    await new Promise<void>((done) => {
      process.once("SIGINT", () => done());
      process.once("SIGTERM", () => done());
    });
    leave?.();
    for (const stop of stops) stop();
    await make?.close();
    await server.close();
    return 0;
  },
};
