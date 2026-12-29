import { CLEAN_UP_KEYS, askTitle, composeEmail, findingRef, formatDocDate, isEmailKind, isSeverity, type EmailItem, type EmailKind } from "@flawtrail/core";
import { SOURCE, localeOf, text } from "@flawtrail/i18n";
import { CheckError, EMAIL_PAUSES, MailError, access, asking, canGetEmail, emailLook, emailProblem, latestBackups, openMail, recordCheck, always, and, type CollectionRowOf, count, db as tables, type Db, or, type Row, type Where } from "@flawtrail/db";
import web from "../../web/package.json" with { type: "json" };
import { log } from "./log";
import type { Pause } from "./queue";

// Sends one person everything that waits for them in one email. Who hears about
// what is decided when it happens (packages/db/src/email.ts); here it is asked
// again, because minutes or hours later somebody may have left, lost a system, or
// done what the email was about.

export const emailPause: Pause = (attempt) => EMAIL_PAUSES[attempt - 1] ?? EMAIL_PAUSES.at(-1)!;

/** More than anybody reads in one email; the rest comes in the next. */
const ROWS_MAX = 500;
/** How often the status page's check signs in to the mail server. */
const PROBE_EVERY_MS = 10 * 60_000;

const withRights = tables.User.fragment((u) => u.include("role", (r) => always(r.select("permissions"))).include("worksFor", (w) => w.select("customerId")));
type Person = CollectionRowOf<ReturnType<typeof withRights>>;

export async function sendEmails(db: Db, job: Row<"Job">): Promise<object> {
  const { userId } = job.payload as { userId: string };
  const person = await db.User.where({ id: userId }).with(withRights).first();
  const rows = await db.Email.where({ userId, status: "queued" }).orderBy((e) => e.createdAt.asc()).limit(ROWS_MAX).all();
  if (!person || !rows.length) return { sent: 0 };

  const org = await db.OrgSettings.first({ id: "org" });
  if (!org?.emailEnabled) {
    // Without its key, a deadline that still counts is told about once email is on again.
    await db.Email.where(among(rows, "queued")).updateAndCount({ status: "skipped", key: null });
    return { sent: 0 };
  }

  let told: Row<"Email">[] = [];
  try {
    const problem = emailProblem(org);
    if (problem) throw new MailError(problem);
    const language = person.locale ?? org.appLanguage;
    const { items, rows: still, moot } = await whatWaits(db, person, rows, org.emailDetails, language);
    if (moot.length) await db.Email.where(among(moot, "queued")).updateAndCount({ status: "skipped", error: null });
    if (!items.length) return { sent: 0 };

    const look = emailLook(org);
    const connection = await openMail(org, look.app);
    try {
      await claim(db, still);
      told = still;
      await connection.send(person.email, composeEmail(items, look, language));
    } finally {
      connection.close();
    }
  } catch (e) {
    const error = e instanceof MailError ? e : new MailError("Something went wrong while preparing it. The worker's log has the details.");
    if (error !== e) log.error("email error", { job: job.id, error: (e as Error).message });
    await settle(db, job, rows, told, error);
    if (error.outcome !== "retry") return { sent: 0, failed: told.length };
    throw error;
  }
  await db.Email.where(among(told, "sending")).updateAndCount({ status: "sent", error: null });
  log.info("email sent", { job: job.id, about: told.length });
  return { sent: told.length };
}

const among =
  (rows: Row<"Email">[], status: string): Where<"Email"> =>
  (e) =>
    and(e.id.in(rows.map((r) => r.id)), e.status.eq(status));

/** From here on the rows are never sent again unless the mail server clearly said no. All or none, so two workers can't both send. */
async function claim(db: Db, rows: Row<"Email">[]): Promise<void> {
  await db.transaction(async (tx) => {
    const count = await tx.Email.where(among(rows, "queued")).updateAndCount({ status: "sending", sentAt: new Date() });
    if (count !== rows.length) throw new Error("Another worker took these.");
  });
}

/** After a failure: given up, or back to waiting. The last attempt gives up on what was there when the attempts began; what came later gets its own. */
async function settle(db: Db, job: Row<"Job">, rows: Row<"Email">[], told: Row<"Email">[], error: MailError): Promise<void> {
  if (error.outcome !== "retry") {
    await db.Email.where(among(told, "sending")).updateAndCount({ status: "failed", error: error.message });
    return;
  }
  const last = job.attempts >= job.maxAttempts;
  const over = last ? rows.filter((r) => r.createdAt <= job.createdAt) : [];
  // Only what this worker claimed goes back: what another one is sending right now would be sent twice.
  await db.Email.where((e) => or(among(rows, "queued")(e), among(told, "sending")(e))).updateAndCount({ status: "queued", sentAt: null, error: error.message });
  if (over.length) await db.Email.where(among(over, "queued")).updateAndCount({ status: "failed" });
}

// ── What still waits, and what may be said about it ──

const withPlace = tables.Finding.fragment((f) => f.include("engagement", (e) => always(e.select("id", "code"))).include("system", (s) => s.select("id", "name")));
interface Seen {
  finding: CollectionRowOf<ReturnType<typeof withPlace>>;
  may: access.FindingAccess;
}

const BEING_FIXED = ["open", "in_progress"];

export async function whatWaits(db: Db, person: Person, rows: Row<"Email">[], details: boolean, language = SOURCE): Promise<{ items: EmailItem[]; rows: Row<"Email">[]; moot: Row<"Email">[] }> {
  const viewer = access.viewerOf(person);
  const seen = new Map<string, Seen | null>();
  async function see(id: string): Promise<Seen | null> {
    if (!seen.has(id)) {
      const finding = await db.Finding.where({ id }).with(withPlace).first();
      const may = finding && (await access.findingAccessFor(db, viewer, finding));
      seen.set(id, may ? { finding, may } : null);
    }
    return seen.get(id)!;
  }

  // Five comments on one finding are one thing to look at.
  const items = new Map<string, EmailItem>();
  const still: Row<"Email">[] = [];
  const moot: Row<"Email">[] = [];
  for (const row of rows) {
    const { kind } = row;
    let item: EmailItem | null = null;
    if (isEmailKind(kind) && canGetEmail(person, kind) && !person.emailOff.includes(kind)) {
      const data = row.data as { item?: string; thread?: string; due?: string; link?: string; ask?: string; state?: string; system?: string; from?: string; to?: string };
      if (kind === "inbox") item = await reportItem(db, viewer, data.item, details);
      else if (kind === "security_update") item = updateItem(data, language);
      else if (kind === "backup") item = await backupItem(db);
      else if (kind === "link_opened") item = await linkItem(db, viewer, data.link);
      else if (kind === "test_asked" || kind === "test_answer") item = await askItem(db, viewer, kind, data);
      else if (kind === "test_due") item = await dueItem(db, viewer, data.system, row.engagementId);
      else if (kind === "clean_up") item = await cleanUpItem(db, viewer, row.engagementId, language);
      else {
        const s = row.findingId ? await see(row.findingId) : null;
        if (s && stillWaits(kind, s, person.id, data.due) && (kind !== "comment" || (await mayReadThread(db, data.thread, s)))) item = findingItem(kind, s, details, language);
      }
    }
    if (item) {
      items.set(`${kind} ${item.late ?? false} ${item.path}`, item);
      still.push(row);
    } else moot.push(row);
  }
  return { items: [...items.values()], rows: still, moot };
}

function stillWaits(kind: EmailKind, { finding: f, may }: Seen, userId: string, due?: string): boolean {
  const beingFixed = may.canRemediate && BEING_FIXED.includes(f.status ?? "");
  switch (kind) {
    case "released":
      return beingFixed;
    case "assigned":
      return beingFixed && may.isFixer;
    case "deadline":
      return beingFixed && !!f.dueAt && f.dueAt.toISOString() === due;
    case "retest_result":
      return may.canRemediate;
    case "retest_request":
      return may.canRetest && f.status === "ready_for_retest";
    case "changes":
      return may.canEdit && f.state === "changes_requested" && (f.assigneeId ?? f.createdById) === userId;
    case "review":
      return may.canReview && f.state === "in_review";
    case "comment":
      return may.canComment;
    case "inbox":
    case "security_update":
    case "backup":
    case "link_opened":
    case "test_asked":
    case "test_answer":
    case "test_due":
    case "clean_up":
      return false;
  }
}

async function mayReadThread(db: Db, id: string | undefined, { finding, may }: Seen): Promise<boolean> {
  const thread = id ? await db.CommentThread.where({ id }).select("findingId", "visibility").first() : null;
  return !!thread && thread.findingId === finding.id && (thread.visibility === "shared" || may.canSeeInternal);
}

function findingItem(kind: EmailKind, { finding: f, may }: Seen, details: boolean, language: string): EmailItem {
  // People who fix think in systems, people who test in engagements.
  const testing = kind === "retest_request" || kind === "changes" || kind === "review" || (kind === "comment" && may.view === "full");
  const inSystem = !testing && !!f.system;
  const late = kind === "deadline" && f.dueAt! < new Date();
  const list = new URLSearchParams(inSystem ? { system: f.system!.id } : { engagement: f.engagement.id });
  if (kind === "changes" || kind === "review") list.set("state", f.state);
  else if (kind === "comment" || kind === "retest_result") list.set("status", "any");
  if (kind === "assigned") list.set("scope", "mine");
  if (late) list.set("overdue", "1");

  let note = "";
  if (kind === "retest_result") note = text(language, f.status === "resolved" ? "emails.fixed" : "emails.notFixed");
  else if (f.dueAt && !testing && kind !== "comment") note = text(language, late ? "emails.wasDue" : "emails.fixBy", { date: formatDocDate(f.dueAt, language) });
  return {
    kind,
    late,
    place: inSystem ? f.system!.name : f.engagement.code,
    path: `/findings/${f.id}`,
    allPath: kind === "retest_request" ? "/retests" : `/findings?${list}`,
    ...(details && isSeverity(f.severity) ? { finding: { ref: f.number ? findingRef(f.number, f.engagement.code) : "", title: f.title, severity: f.severity, note } } : {}),
  };
}

async function reportItem(db: Db, viewer: access.Viewer, id: string | undefined, details: boolean): Promise<EmailItem | null> {
  const r = id ? await db.InboxItem.where({ id }).where(access.inboxScope(viewer)).select("id", "title", "severity", "state").first() : null;
  if (r?.state !== "waiting") return null;
  return {
    kind: "inbox",
    place: "",
    path: `/inbox?item=${r.id}`,
    allPath: "/inbox",
    ...(details && isSeverity(r.severity) ? { finding: { ref: "", title: r.title, severity: r.severity, note: "" } } : {}),
  };
}

/** A link of theirs to a report, while they can still open the engagement. */
async function linkItem(db: Db, viewer: access.Viewer, id: string | undefined): Promise<EmailItem | null> {
  const link = id ? await db.ReportLink.where({ id }).select("id").include("version", (v) => always(v.select("id").include("engagement"))).first() : null;
  const engagement = link?.version.engagement;
  if (!engagement || !(await access.engagementAccessFor(db, viewer, engagement))?.canSendLetter) return null;
  const path = `/engagements/${engagement.id}/report`;
  return { kind: "link_opened", place: engagement.code, path, allPath: path };
}

/** A test somebody asks for, while it stands where it stood. What they wrote stays in Flawtrail: here is only the name of a system. */
async function askItem(db: Db, viewer: access.Viewer, kind: "test_asked" | "test_answer", data: { ask?: string; state?: string }): Promise<EmailItem | null> {
  const mine = kind === "test_answer";
  const r = data.ask && data.state ? await db.TestRequest.where({ id: data.ask, state: data.state }).where(mine ? asking.asksFollowed(viewer) : asking.asksToDecide(viewer)).select("id", "customerId", "systemIds").first() : null;
  if (!r) return null;
  const systems = (await asking.askedSystems(db, [r])).get(r.id)!;
  return { kind, place: askTitle(systems.map((s) => s.name)), path: mine ? `/ask/${r.id}` : `/engagements?status=asked&ask=${r.id}`, allPath: "/engagements?status=asked" };
}

/** A system to test again, while nobody has done anything about it since. */
async function dueItem(db: Db, viewer: access.Viewer, id: string | undefined, last: string | null): Promise<EmailItem | null> {
  const s = id ? await db.System.where({ id, archived: false }).where(access.systemScope(viewer)).select("id", "name", "retestMonths").first() : null;
  const org = s && (await db.OrgSettings.first({ id: "org" }));
  if (!s || !org) return null;
  const rhythm = (await asking.rhythmOf(db, [s], org)).get(s.id);
  if (!asking.isTimeAgain(rhythm) || rhythm!.last!.id !== last) return null;
  const may = (await count(db.System.where({ id: s.id }).where(asking.askScope(viewer, org)))) > 0;
  return { kind: "test_due", place: s.name, path: may ? `/ask?again=${last}&system=${s.id}` : `/systems/${s.id}`, allPath: "/systems" };
}

/** Only while it is still going to happen, and where it can be stopped. */
async function cleanUpItem(db: Db, viewer: access.Viewer, id: string | null, language: string): Promise<EmailItem | null> {
  const engagement = id ? await db.Engagement.where({ id }).include("cleanUp").first() : null;
  if (!engagement?.cleanUp) return null;
  const { cleanUp, ...e } = engagement;
  const lead = (await access.engagementAccessFor(db, viewer, e))?.role === "lead";
  if (!lead && !viewer.permissions.includes("settings.manage")) return null;
  const goes = CLEAN_UP_KEYS.flatMap((k) => (k !== "remind" && cleanUp.what.includes(k) ? [text(language, `emails.cleanUp.${k}`)] : []));
  const what = new Intl.ListFormat(localeOf(language)).format(goes);
  const note = cleanUp.dueAt && goes.length ? text(language, "emails.cleanUp.willGo", { what: what.charAt(0).toUpperCase() + what.slice(1), date: formatDocDate(cleanUp.dueAt, language) }) : cleanUp.done.includes("remind") && !e.lock ? text(language, "emails.cleanUp.canLock") : null;
  if (!note) return null;
  const all = "/settings/old-engagements";
  return { kind: "clean_up", place: e.code, note, path: lead ? `/engagements/${e.id}` : `${all}#${e.id}`, allPath: all };
}

/** Only while the old version still runs. Home says how to update, and what the new one fixes. */
function updateItem({ from, to }: { from?: string; to?: string }, language: string): EmailItem | null {
  return from === web.version && to ? { kind: "security_update", place: "", note: text(language, "emails.updateNow", { from, to }), path: "/", allPath: "/" } : null;
}

/** Only while it is so: the next one may have worked. */
async function backupItem(db: Db): Promise<EmailItem | null> {
  const { last } = await latestBackups(db);
  return last && (last.status === "failed" || last.missing) ? { kind: "backup", place: "", path: "/settings/backups", allPath: "/settings/backups" } : null;
}

// ── For the status page ──

let probe = { settings: "", at: 0, error: "" };

/** Whether the mail server lets us in. It is asked now and then, and at once after the settings changed. No reading while email is off. */
export async function checkEmail(db: Db): Promise<void> {
  const org = await db.OrgSettings.first({ id: "org" });
  if (!org?.emailEnabled) return;
  await recordCheck(db, "email", async () => {
    const problem = emailProblem(org);
    if (problem) throw new CheckError(problem);
    const settings = JSON.stringify([org.smtpHost, org.smtpPort, org.smtpSecurity, org.smtpUser, org.smtpPassword]);
    if (probe.settings !== settings || Date.now() - probe.at > PROBE_EVERY_MS) {
      const error = await openMail(org, "").then(
        (c) => (c.close(), ""),
        (e) => (e instanceof MailError ? e.message : "It didn't answer."),
      );
      probe = { settings, at: Date.now(), error };
    }
    if (probe.error) throw new CheckError(probe.error);
  });
}
