// `pnpm backup`, `backup:list`, `backup:check` and `backup:restore`: for whoever
// runs the server. The nightly ones are made by the worker, in the same way.
import { getPrisma } from "../client";
import { commandLine } from "../command";
import { backupSettings, listBackups, madeAt, pathOf, type BackupSettings, type Found, type Shelf } from "../backup/place";
import { backupWords } from "../backup/error";
import { makeBackup } from "../backup/make";
import { readContents, readRows, type Contents } from "../backup/read";
import { badUploads, inUse, mustBeAlone, mustBeEmptyOrOurs, mustBeKnown, restoreDatabase, restoreUploads } from "../backup/restore";
import { loadEnv, run } from "./cli";
import { SetupError } from "./error";
import { migrate } from "./migrate";

const SHOW = 20;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : bytes < 1e9 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e9).toFixed(1)} GB`);
const when = (d: Date) => `${d.toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
const listed = (lines: string[]) => [...lines.slice(0, SHOW), ...(lines.length > SHOW ? [`and ${lines.length - SHOW} more`] : [])].map((l) => `  ${l}`).join("\n");
const KIND: Record<Shelf, string> = { daily: "kept for days", weekly: "kept for weeks", "before-restore": "made before a restore" };

/** Says how far it is now and then, for whoever waits. */
function progress(what: string) {
  let shown = Date.now();
  return (done: number, all: number) => {
    if (Date.now() - shown < 5000) return;
    shown = Date.now();
    console.log(`${done} of ${count(all, what)}`);
  };
}

function settings(): BackupSettings {
  const s = backupSettings();
  if (!s) throw new SetupError('Backups aren\'t set up. Set BACKUP_DIR or the BACKUP_S3_ settings in .env: docs/OPERATIONS.md, "Back up".');
  return s;
}

function find(all: Found[], wanted: string | undefined, command: string): Found {
  const finished = all.filter((b) => b.finished);
  if (!finished.length) throw new SetupError("There are no backups in that place.");
  if (!wanted) throw new SetupError(`Which one? The newest are:\n\n${listed(finished.map(line))}\n\n${commandLine(`${command} ${finished[0]!.name}`)}`);
  const found = wanted === "latest" ? finished.find((b) => b.shelf !== "before-restore") : finished.find((b) => b.name === wanted || pathOf(b) === wanted);
  if (!found) throw new SetupError(`There is no backup called ${wanted}. To see them all: ${commandLine("backup:list")}`);
  return found;
}
const line = (b: Found) => `${b.name}  ${when(madeAt(b.name))}, ${b.finished ? KIND[b.shelf] : "never finished"}`;

const rowsIn = (c: Contents, table: string) => c.tables.find((t) => t.name === table)?.rows ?? 0;
function describe(c: Contents): string {
  const parts = [count(rowsIn(c, "Finding"), "finding"), count(rowsIn(c, "Engagement"), "engagement"), count(rowsIn(c, "User"), "account"), count(c.uploads.length, "uploaded file")];
  return `The backup of ${when(new Date(c.madeAt))} has ${parts.join(", ")}.${c.elsewhere ? " Uploads that were in your bucket aren't in it." : ""}${c.missing ? ` ${count(c.missing, "upload")} couldn't be read when it was made.` : ""}`;
}

async function make() {
  const s = settings();
  const made = await makeBackup(s);
  await getPrisma().backup.create({ data: { status: "done", path: made.path, bytes: made.bytes, files: made.files, newFiles: made.newFiles, missing: made.missing, error: made.error, finishedAt: new Date() } });
  console.log(`Made ${made.path} in ${s.place.label}: ${size(made.bytes)}, and ${count(made.newFiles, "new uploaded file")}.`);
  if (made.missing) console.log(`${count(made.missing, "upload")} couldn't be read, so ${made.missing === 1 ? "it isn't" : "they aren't"} in it.`);
  if (made.error) console.log(made.error);
}

async function list() {
  const s = settings();
  await s.place.ready();
  const all = await listBackups(s.place);
  console.log(all.length ? `In ${s.place.label}, the newest first:\n\n${all.map((b) => `  ${line(b)}`).join("\n")}` : `There are no backups in ${s.place.label} yet.`);
}

async function check(wanted: string | undefined) {
  const { place } = settings();
  await place.ready();
  const path = pathOf(find(await listBackups(place), wanted, "backup:check"));
  const contents = await readContents(place, path);
  console.log(describe(contents));
  await readRows(place, path, contents);
  const bad = await badUploads(place, contents, progress("uploaded file"));
  if (bad.length) throw new SetupError(`The database in it is complete, but ${count(bad.length, "uploaded file")} can't be read:\n${listed(bad)}`);
  console.log("All of it is there and can be read with this SECRETS_KEY.");
}

async function restore(wanted: string | undefined, options: Set<string>) {
  const s = settings();
  await s.place.ready();
  const found = find(await listBackups(s.place), wanted, "backup:restore");
  const path = pathOf(found);
  const contents = await readContents(s.place, path);
  mustBeKnown(contents);
  console.log(describe(contents));
  await readRows(s.place, path, contents);
  console.log("It is complete, and SECRETS_KEY is the right one.");

  await mustBeEmptyOrOurs();
  const used = await inUse();
  if (used && !options.has("--replace")) {
    throw new SetupError(
      `Nothing was changed yet. This installation has ${count(used.findings, "finding")}, ${count(used.engagements, "engagement")} and ${count(used.accounts, "account")} now. The backup would replace all of it.\n\nIf that is what you want: ${commandLine(`backup:restore ${found.name} --replace`)}\n\nOn a machine where you only try this, add --trial.`,
    );
  }
  await mustBeAlone();
  if (used && !options.has("--without-copy")) {
    const copy = await makeBackup(s, { shelf: "before-restore" }).catch((e) => {
      throw new SetupError(`Nothing was changed. What is there now couldn't be backed up first: ${backupWords(e) ?? (e as Error).message}\n\nTo restore without that copy, add --without-copy. What is there now is gone then.`);
    });
    console.log(`What is there now was saved as ${copy.path}.`);
  }
  await restoreDatabase(s.place, path, contents);
  console.log("The database is back.");
  await migrate();
  const prisma = getPrisma();
  // Before anything else can go wrong. These were sent then, or are about something that is long over.
  await prisma.email.updateMany({ where: { status: { in: ["queued", "sending"] } }, data: { status: "skipped" } });
  await prisma.activityEvent.create({ data: { action: "restored_backup", entityType: "backup", entityId: found.name, metadata: { name: found.name, madeAt: contents.madeAt } } });
  if (options.has("--trial")) {
    await prisma.orgSettings.updateMany({ data: { emailEnabled: false } });
    await prisma.webhook.updateMany({ data: { enabled: false } });
    await prisma.plugin.updateMany({ data: { enabled: false } });
    console.log("Email, webhooks and plugins are turned off, so this copy doesn't write to people or other systems.");
  }
  const files = await restoreUploads(s.place, contents, undefined, progress("uploaded file")).catch((e) => {
    throw new SetupError(`${backupWords(e) ?? (e as Error).message}\n\nThe database is replaced already, but not every uploaded file is back. Solve this, then go on with: ${commandLine(`backup:restore ${found.name} --replace --without-copy${options.has("--trial") ? " --trial" : ""}`)}`);
  });
  console.log(`${count(files.copied, "uploaded file")} put back, ${files.there} ${files.there === 1 ? "was" : "were"} there already.`);

  if (files.missing.length) console.log(`\n${count(files.missing.length, "uploaded file")} couldn't be read from the backup:\n${listed(files.missing)}`);
  console.log(`
Before you let people in: accounts, roles, passwords and API tokens are as they
were then. Somebody who has left since can sign in again, and a token that was
revoked since works again. Everybody has to sign in again.`);
}

loadEnv();
const [command, ...args] = process.argv.slice(2);
const options = new Set(args.filter((a) => a.startsWith("--")));
const name = args.find((a) => !a.startsWith("--"));

await run(getPrisma(), async () => {
  const known = command === "restore" ? ["--replace", "--without-copy", "--trial"] : [];
  const unknown = [...options].find((o) => !known.includes(o));
  if (unknown) throw new SetupError(`There is no option ${unknown}.${known.length ? ` There are: ${known.join(", ")}.` : ""}`);
  try {
    if (command === "make") await make();
    else if (command === "list") await list();
    else if (command === "check") await check(name);
    else if (command === "restore") await restore(name, options);
    else throw new SetupError("Use make, list, check or restore.");
  } catch (e) {
    const words = backupWords(e);
    throw words === null ? e : new SetupError(words);
  }
});
