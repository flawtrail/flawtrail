import { EVIDENCE_FILES, FINDING_FILES_MAX, OTHER_FILE_MAX, TEMPLATE_FILES_MAX, endingOf, isOtherFile, otherFile, pictureFiles, readFindings, readToolCsv, readToolJson, type FileFinding, type Language, type ToolFile } from "@flawtrail/core";
import { JUNK } from "@flawtrail/core/unzip";
import { FILES_MAX, MARKDOWN, TYPES, kindOf, newBudget, untar, unzip, type FoundFile } from "./archives";
import { plural } from "./format";

// Findings in files: Markdown, a folder or ZIP of it, and the exports of
// SysReptor and Ghostwriter. Everything is read here in the browser; the
// server only gets the findings and the pictures they use.

export interface FoundFinding extends FileFinding {
  id: number;
  /** Where it came from, as the finding will say: a Markdown file, or a project in another tool. */
  from: string;
  /** Which of the `projects` it was in. */
  project: number;
  /** Only of templates. "" and null when the file doesn't say. */
  category: string;
  language: Language | null;
  /** What its pictures and evidence files point at, by the path as written. Without what isn't there. */
  files: Map<string, File>;
  /** The names of the files that aren't there. */
  missing: string[];
}

/** A project or report in the files. All Markdown is one. */
export interface FoundProject {
  /** What it was recognised as. */
  label: string;
  name: string;
  count: number;
  /** About this one: what isn't imported, and how its severities were read. */
  notes: string[];
}

export interface Found {
  findings: FoundFinding[];
  projects: FoundProject[];
  /** About the files. */
  notes: string[];
  /** Where pictures that are missing are likely to be. */
  hint: string;
}

const TEXT_MAX = 5 * 1024 * 1024;
/** The JSON of a whole project, with everything ever written in it. */
const EXPORT_MAX = 50 * 1024 * 1024;
/** More than this can't be looked through, and would only fill the page. */
const SHOWN_MAX = 2000;
/** What the upload takes, for evidence and for pictures in the text. */
const EVIDENCE_MAX = 25 * 1024 * 1024;
const PICTURE_MAX = 15 * 1024 * 1024;
/** Evidence that Ghostwriter keeps as text. */
const TEXT_FILE = /\.(?:txt|log|md)$/i;
const NOTHING = "There is nothing in there that Flawtrail can read. It takes Markdown files (.md) and exports from SysReptor and Ghostwriter.";

// ── From a drop or a choice ──

/** Files and folders that were dropped. Call it in the event itself: afterwards the browser no longer gives them. */
export function droppedFiles(data: DataTransfer): Promise<FoundFile[]> {
  const entries = [...data.items].flatMap((i) => (i.kind === "file" ? [i.webkitGetAsEntry?.() ?? i.getAsFile()] : []));
  const out: FoundFile[] = [];
  const read = async (entry: FileSystemEntry | File | null, base: string): Promise<void> => {
    if (!entry) return;
    if (entry instanceof File) return void out.push({ path: entry.name, file: entry });
    const path = base + entry.name;
    if (JUNK.test(path)) return;
    if (out.length >= FILES_MAX) throw new Error(`That is more than ${FILES_MAX} files. Choose the folder with the findings.`);
    if (entry.isFile) return void out.push({ path, file: await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)) });
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // It gives them a hundred at a time.
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!some.length) return;
      for (const e of some) await read(e, `${path}/`);
    }
  };
  return entries.reduce((before, e) => before.then(() => read(e, "")), Promise.resolve()).then(() => out);
}

export const chosenFiles = (list: FileList | null): FoundFile[] => [...(list ?? [])].map((file) => ({ path: file.webkitRelativePath || file.name, file })).filter((f) => !JUNK.test(f.path));

// ── Findings ──

/** "a/b/../c.png" → "a/c.png" */
function resolvePath(folder: string, path: string): string {
  const out: string[] = [];
  for (const part of `${path.startsWith("/") ? "" : folder}/${path}`.split("/")) {
    if (part === "..") out.pop();
    else if (part && part !== ".") out.push(part);
  }
  return out.join("/");
}

function decoded(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

/** A picture that is in the text itself: data:image/png;base64,… */
function embedded(address: string): File | null {
  const m = /^data:([\w/+.-]+);base64,([\w+/=\s]+)$/.exec(address);
  const type = Object.entries(TYPES).find(([, t]) => t === m?.[1]);
  if (!m || !type) return null;
  try {
    return new File([Uint8Array.from(atob(m[2]!), (c) => c.charCodeAt(0))], `picture.${type[0]}`, { type: type[1] });
  } catch {
    return null;
  }
}

/** Reads what was chosen, for an engagement or for the library. */
export async function findFindings(chosen: FoundFile[], into: "engagement" | "library", languages: readonly Language[]): Promise<Found> {
  const notes = new Set<string>();
  const all: FoundFile[] = [];
  const exports: FoundFile[] = [];
  const budget = newBudget();
  const open = async (files: FoundFile[], depth: number) => {
    for (const f of files) {
      if (MARKDOWN.test(f.path) || endingOf(f.path) in TYPES) {
        all.push(f);
        continue;
      }
      const kind = await kindOf(f);
      if (kind === "json" || kind === "csv") exports.push(f);
      if (kind === "text" || isOtherFile(f.path)) all.push(f);
      if (kind !== "zip" && kind !== "gzip" && kind !== "tar") continue;
      // Notion puts a ZIP in a ZIP. Deeper than that isn't somebody's notes.
      if (depth < 2) {
        const inside = kind === "zip" ? await unzip(f.file, f.path, budget) : await untar(f.file, f.path, kind === "gzip", budget);
        await open(files.length > 1 ? inside.map((x) => ({ ...x, path: `${f.path.replace(/(?:\.(?:zip|tar|gz|tgz))+$/i, "")}/${x.path}` })) : inside, depth + 1);
      }
    }
  };
  await open(chosen, 0);
  if (budget.tooLarge.length) notes.add(`Larger than 100 MB, so not read: ${some(budget.tooLarge)}.`);

  const { tools, unknown } = await readExports(exports, all, notes, languages);
  const wanted = tools.filter(({ read }) => read.kind === (into === "library" ? "templates" : "findings"));
  if (tools.length && !wanted.length) {
    const { read } = tools[0]!;
    throw new Error(into === "library" ? `This is a ${read.label}. Its findings belong to one customer or system, so open the engagement they are for and import them there.` : `These are templates (${read.label}). Import them under Library → Finding templates.`);
  }
  if (wanted.length < tools.length) notes.add(into === "library" ? "Only templates are read here. Findings of projects are imported in an engagement." : "Only findings are read here. Templates are imported under Library → Finding templates.");

  const findings: FoundFinding[] = [];
  const projects: FoundProject[] = [];
  const add = async (project: number, list: Omit<FoundFinding, "id" | "files" | "missing" | "project">[], find: (address: string) => File | null) => {
    for (const f of list) {
      if (findings.length === SHOWN_MAX) return void notes.add(`There are more than ${SHOWN_MAX.toLocaleString("en")} in there. The rest isn't shown: import a part at a time.`);
      findings.push(await withFiles({ ...f, id: findings.length, project, files: new Map(), missing: [] }, find));
      projects[project]!.count++;
    }
  };

  // With several projects, one must never get a picture of another because it has the same name.
  const find = finder(all.map((f) => [f.path, f.file]), tools.length > 1);
  for (const { read, folder } of wanted) {
    // Every template is a file of its own.
    let project = read.name ? -1 : projects.findIndex((p) => p.label === read.label && !p.name);
    if (project < 0) project = projects.push({ label: read.label, name: read.name, count: 0, notes: [] }) - 1;
    projects[project]!.notes = [...new Set([...projects[project]!.notes, ...read.notes])];
    await add(project, read.findings.map((f) => ({ ...f, from: read.name ? `${read.tool}, ${read.name}` : read.tool })), (address) => find(address, folder));
  }

  let pages = all.filter((f) => MARKDOWN.test(f.path));
  if (wanted.length) {
    // Next to an export they are its evidence, or about it.
    const others = pages.filter((f) => !/(?:^|\/)evidence\//i.test(f.path));
    if (others.length) notes.add(`Markdown files next to an export aren't read. Left out: ${names(others)}.`);
    pages = [];
  }
  // An export of ours has the engagement and the report next to its findings.
  const inFolder = pages.filter((f) => /(?:^|\/)findings\/[^/]+$/i.test(f.path));
  if (inFolder.length && inFolder.length < pages.length) {
    notes.add(`Only the files in the findings folder were read. Left out: ${names(pages.filter((f) => !inFolder.includes(f)))}.`);
    pages = inFolder;
  }
  pages.sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  if (pages.length) projects.push({ label: "Markdown", name: "", count: 0, notes: [] });
  const empty: FoundFile[] = [];
  const partly: FoundFile[] = [];
  for (const page of pages) {
    if (page.file.size > TEXT_MAX) {
      notes.add(`${page.path} is larger than 5 MB, so it wasn't read. Keep pictures in files of their own.`);
      continue;
    }
    const read = readFindings(decodeText(await page.file.arrayBuffer()), page.path);
    if (!read.findings.length) empty.push(page);
    if (read.leftover) partly.push(page);
    const folder = page.path.split("/").slice(0, -1).join("/");
    await add(projects.length - 1, read.findings.map((f) => ({ ...f, from: page.path, category: "", language: null })), (address) => find(address, folder));
  }
  if (empty.length) notes.add(`${names(empty)} ${empty.length === 1 ? "is" : "are"} empty.`);
  if (partly.length) notes.add(`Text outside the findings, such as an introduction, isn't imported (${names(partly)}).`);
  // One that a finding points at is its evidence.
  const used = new Set(findings.flatMap((f) => [...f.files.values()]));
  const other = unknown.filter((f) => !used.has(f.file));
  if (other.length) notes.add(`${names(other)} ${other.length === 1 ? "isn't" : "aren't"} from SysReptor or Ghostwriter, so ${other.length === 1 ? "it wasn't" : "they weren't"} read.`);
  const max = into === "library" ? TEMPLATE_FILES_MAX : FINDING_FILES_MAX;
  for (const p of projects) if (p.count > max) p.notes.push(`There are ${p.count} ${into === "library" ? "templates" : "findings"}. At most ${max} can be imported at a time, so only the first are chosen.`);
  if (!findings.length) throw new Error(wanted.length ? `This is a ${wanted[0]!.read.label}, but there are no ${into === "library" ? "templates" : "findings"} in it.` : ([...notes][0] ?? NOTHING));
  return {
    findings: into === "library" ? findings.map(asTemplate) : findings,
    projects,
    notes: [...notes],
    hint: hintFor(wanted[0]?.read.tool, all),
  };
}

/** Where files are likely to be that a finding points at. */
function hintFor(tool: ToolFile["tool"] | undefined, all: FoundFile[]): string {
  if (!tool) return "The browser only gets the files you choose. Choose the whole folder or a ZIP to bring pictures along.";
  // With some of them there, the others are gone.
  if (all.some((f) => /(?:^|\/)(?:evidence|[\da-f-]{36}-images)\//i.test(f.path))) return "";
  return tool === "Ghostwriter" ? "The JSON of a Ghostwriter report has no pictures in it. The report's archive (ZIP) does." : "They are in the export as SysReptor makes it (.tar.gz).";
}

/** The JSON and CSV files that one of the tools made. */
async function readExports(files: FoundFile[], all: FoundFile[], notes: Set<string>, languages: readonly Language[]): Promise<{ tools: { read: ToolFile; folder: string }[]; /** JSON and CSV of something else. */ unknown: FoundFile[] }> {
  const out: { read: ToolFile; folder: string }[] = [];
  if (!files.length) return { tools: out, unknown: [] };
  // Evidence can be the output of a tool. The reader wants it at once.
  const texts: [string, string][] = [];
  for (const f of all.filter((x) => TEXT_FILE.test(x.path) && x.file.size <= 1024 * 1024).slice(0, 1000)) texts.push([f.path, decodeText(await f.file.arrayBuffer())]);
  const findText = finder(texts, files.length > 1);
  const unknown: FoundFile[] = [];
  let failed = "";
  for (const { path, file } of files) {
    const folder = path.split("/").slice(0, -1).join("/");
    // Output that only looks like an export is still evidence.
    const isText = TEXT_FILE.test(path);
    try {
      if (file.size > EXPORT_MAX) throw new Error("The file is larger than 50 MB. Export fewer findings at a time.");
      const text = decodeText(await file.arrayBuffer());
      const read = /^\s*[{[]/.test(text) ? readToolJson(text, languages, (address) => findText(address, folder) ?? undefined) : readToolCsv(text);
      if (read) out.push({ read, folder });
      else if (!isText) unknown.push({ path, file });
    } catch (e) {
      if (!isText) failed ||= `${path}: ${(e as Error).message}`;
    }
  }
  if (failed && !out.length) throw new Error(failed);
  if (failed) notes.add(failed);
  return { tools: out, unknown };
}

/** Looks up what came along by the address in a text. With `strict`, only a file that lies on its own is found by its name alone. */
function finder<T>(all: [path: string, T][], strict: boolean) {
  const byPath = new Map(all.map(([path, x]) => [path.toLowerCase(), x]));
  const byName = new Map<string, T | null>();
  for (const [path, x] of all) {
    if (strict && path.includes("/")) continue;
    // Two with one name: which one is meant is a guess.
    byName.set(baseName(path), byName.has(baseName(path)) ? null : x);
  }
  return (address: string, folder: string): T | null => {
    for (const path of new Set([address, decoded(address)].map((p) => p.replace(/\\/g, "/").toLowerCase()))) {
      // Ghostwriter says evidence/<report>/<file>, and its archive has evidence/<file>.
      const flat = /^evidence\/\d+\/([^/]+)$/.exec(path)?.[1];
      const found = byPath.get(resolvePath(folder.toLowerCase(), path)) ?? (flat && byPath.get(resolvePath(folder.toLowerCase(), `evidence/${flat}`))) ?? byName.get(baseName(path));
      if (found) return found;
    }
    return null;
  };
}

/** A template has no targets, system or evidence. */
function asTemplate(f: FoundFinding): FoundFinding {
  const left = [f.affected.length && plural(f.affected.length, "target"), f.evidence.length && plural(f.evidence.length, "piece of evidence", "pieces of evidence"), f.system && `the system ${f.system}`].filter(Boolean);
  return { ...f, affected: [], evidence: [], system: "", warnings: left.length ? [...f.warnings, `A template can't have ${left.join(" or ")}, so that is left out.`] : f.warnings };
}

const baseName = (path: string) => path.split("/").pop()!.toLowerCase();
const some = (list: string[]) => `${list.slice(0, 3).map((s) => (s.length > 100 ? `${s.slice(0, 99)}…` : s)).join(", ")}${list.length > 3 ? ` and ${list.length - 3} more` : ""}`;
const names = (files: FoundFile[]) => some(files.map((f) => f.path));

/** Windows tools also write UTF-16, and Excel saves a CSV the way Windows did before Unicode. */
function decodeText(data: ArrayBuffer): string {
  const [a, b] = new Uint8Array(data.slice(0, 2));
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(data);
  if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(data);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data);
  }
}

/** What a file really is, whatever its name says: the same signs the upload looks for. */
async function typeOf(file: File): Promise<string> {
  const start = String.fromCharCode(...new Uint8Array(await file.slice(0, 12).arrayBuffer()));
  const [, type] = [["\x89PNG", "image/png"], ["\xff\xd8\xff", "image/jpeg"], ["GIF8", "image/gif"], ["%PDF", "application/pdf"]].find(([sign]) => start.startsWith(sign!)) ?? [];
  return type ?? (/^RIFF[^]{4}WEBP/.test(start) ? "image/webp" : "");
}

/** Text and network captures, by the same rules as the upload. */
const isEvidence = async (file: File) => isOtherFile(file.name) && file.size <= OTHER_FILE_MAX && "mime" in otherFile(file.name, new Uint8Array(await file.arrayBuffer()));

/** Looks up what a finding points at, and says what it can't have. */
async function withFiles(f: FoundFinding, find: (address: string) => File | null): Promise<FoundFinding> {
  const missing = new Set<string>();
  const unusable = new Set<string>();
  const onWeb = new Set<string>();
  // The folders in an export have numbers that say nothing to people.
  const shown = (address: string) => (address.startsWith("data:") ? "a picture in the text" : decoded(address).replace(/^(?:[\da-f-]{36}-(?:images|files|assets)|evidence\/\d+)\//i, ""));
  const look = async (address: string, picture: boolean, max: number) => {
    if (/^[a-z][a-z\d+.-]+:/i.test(address) && !address.startsWith("data:")) onWeb.add(address);
    else {
      const file = address.startsWith("data:") ? embedded(address) : find(address);
      const type = file && file.size <= max ? await typeOf(file) : "";
      if (file && (type ? !picture || type.startsWith("image/") : !picture && (await isEvidence(file)))) return !!f.files.set(address, file);
      const known = endingOf(decoded(address)) in TYPES || isOtherFile(decoded(address));
      (file || address.startsWith("data:") || !known ? unusable : missing).add(shown(address));
    }
    return false;
  };
  for (const address of new Set(pictureFiles(f))) await look(address, true, PICTURE_MAX);
  const evidence: FoundFinding["evidence"] = [];
  for (const e of f.evidence) if (!e.file || (await look(e.file, e.kind === "image", EVIDENCE_MAX))) evidence.push(e);
  const warnings = [...f.warnings];
  if (missing.size) warnings.push(`Not found, so left out: ${some([...missing])}.`);
  if (unusable.size) warnings.push(`Left out: ${some([...unusable])}. Evidence can be ${EVIDENCE_FILES}. Pictures in the text can be 15 MB.`);
  if (onWeb.size) warnings.push(onWeb.size === 1 ? "A picture is on another site, so it became a link." : `${onWeb.size} pictures are on other sites, so they became links.`);
  return { ...f, evidence, warnings, missing: [...missing] };
}

// ── The example ──

export const EXAMPLE_FINDING = `---
title: Any customer can read another customer's orders
severity: high
cvss: CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N
cwe: 639
owasp: API1:2023
affected:
  - GET /api/v2/orders/{id}
references:
  - https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/
tags: [api, idor]
---

## Description

The order API checks that you are signed in, but not that the order is yours.
Order numbers count up, so every order can be read by trying them one by one.

## Impact

Names, addresses and order history of all customers are open to every customer.

## Steps to reproduce

1. Sign in as customer A and open one of your orders.
2. Change the number in the address to an order of customer B:

\`\`\`http
GET /api/v2/orders/10442 HTTP/1.1
Host: shop.example
Authorization: Bearer <token of customer A>
\`\`\`

3. The order of customer B is shown. Screenshots go in like this, from a file
   next to this one: \`![What the picture shows](screenshots/order.png)\`

## Recommendation

Check on the server that the order belongs to the customer who asks for it.

## Evidence

### The order of customer B

\`\`\`http
HTTP/1.1 200 OK
Content-Type: application/json

{"id": 10442, "customer": "B", "total": 1299}
\`\`\`
`;
