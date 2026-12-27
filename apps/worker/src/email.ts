import { CLEAN_UP_KEYS, askTitle, composeEmail, findingRef, formatDocDate, isEmailKind, isSeverity, type EmailItem, type EmailKind } from "@flawtrail/core";
import { SOURCE, localeOf, text } from "@flawtrail/i18n";
import { CheckError, EMAIL_PAUSES, MailError, access, asking, canGetEmail, emailLook, emailProblem, latestBackups, openMail, recordCheck, type Email, type Job, type Prisma, type PrismaClient } from "@flawtrail/db";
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

const personInclude = { role: access.VIEWER.role, worksFor: access.VIEWER.worksFor } satisfies Prisma.UserInclude;
type Person = Prisma.UserGetPayload<{ include: typeof personInclude }>;

export async function sendEmails(prisma: PrismaClient, job: Job): Promise<object> {
  const { userId } = job.payload as { userId: string };
  const person = await prisma.user.findUnique({ where: { id: userId }, include: personInclude });
  const rows = await prisma.email.findMany({ where: { userId, status: "queued" }, orderBy: { createdAt: "asc" }, take: ROWS_MAX });
  if (!person || !rows.length) return { sent: 0 };

  const org = await prisma.orgSettings.findUnique({ where: { id: "org" } });
  if (!org?.emailEnabled) {
    // Without its key, a deadline that still counts is told about once email is on again.
    await prisma.email.updateMany({ where: among(rows, "queued"), data: { status: "skipped", key: null } });
    return { sent: 0 };
  }

  let told: Email[] = [];
  try {
    const problem = emailProblem(org);
    if (problem) throw new MailError(problem);
    const language = person.locale ?? org.appLanguage;
    const { items, rows: still, moot } = await whatWaits(prisma, person, rows, org.emailDetails, language);
    if (moot.length) await prisma.email.updateMany({ where: among(moot, "queued"), data: { status: "skipped", error: null } });
    if (!items.length) return { sent: 0 };

    const look = emailLook(org);
    const connection = await openMail(org, look.app);
    try {
      await claim(prisma, still);
      told = still;
      await connection.send(person.email, composeEmail(items, look, language));
    } finally {
      connection.close();
    }
  } catch (e) {
    const error = e instanceof MailError ? e : new MailError("Something went wrong while preparing it. The worker's log has the details.");
    if (error !== e) log.error("email error", { job: job.id, error: (e as Error).message });
    await settle(prisma, job, rows, told, error);
    if (error.outcome !== "retry") return { sent: 0, failed: told.length };
    throw error;
  }
  await prisma.email.updateMany({ where: among(told, "sending"), data: { status: "sent", error: null } });
  log.info("email sent", { job: job.id, about: told.length });
  return { sent: told.length };
}

const among = (rows: Email[], status: string): Prisma.EmailWhereInput => ({ id: { in: rows.map((r) => r.id) }, status });

/** From here on the rows are never sent again unless the mail server clearly said no. All or none, so two workers can't both send. */
async function claim(prisma: PrismaClient, rows: Email[]): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const { count } = await tx.email.updateMany({ where: among(rows, "queued"), data: { status: "sending", sentAt: new Date() } });
    if (count !== rows.length) throw new Error("Another worker took these.");
  });
}

/** After a failure: given up, or back to waiting. The last attempt gives up on what was there when the attempts began; what came later gets its own. */
async function settle(prisma: PrismaClient, job: Job, rows: Email[], told: Email[], error: MailError): Promise<void> {
  if (error.outcome !== "retry") {
    await prisma.email.updateMany({ where: among(told, "sending"), data: { status: "failed", error: error.message } });
    return;
  }
  const last = job.attempts >= job.maxAttempts;
  const over = last ? rows.filter((r) => r.createdAt <= job.createdAt) : [];
  // Only what this worker claimed goes back: what another one is sending right now would be sent twice.
  await prisma.email.updateMany({ where: { OR: [among(rows, "queued"), among(told, "sending")] }, data: { status: "queued", sentAt: null, error: error.message } });
  if (over.length) await prisma.email.updateMany({ where: among(over, "queued"), data: { status: "failed" } });
}

// ── What still waits, and what may be said about it ──

const findingInclude = { engagement: { select: { id: true, code: true } }, system: { select: { id: true, name: true } } } satisfies Prisma.FindingInclude;
type FindingRow = Prisma.FindingGetPayload<{ include: typeof findingInclude }>;
interface Seen {
  finding: FindingRow;
  may: access.FindingAccess;
}

const BEING_FIXED = ["open", "in_progress"];

export async function whatWaits(prisma: PrismaClient, person: Person, rows: Email[], details: boolean, language = SOURCE): Promise<{ items: EmailItem[]; rows: Email[]; moot: Email[] }> {
  const viewer = access.viewerOf(person);
  const seen = new Map<string, Seen | null>();
  async function see(id: string): Promise<Seen | null> {
    if (!seen.has(id)) {
      const finding = await prisma.finding.findUnique({ where: { id }, include: findingInclude });
      const may = finding && (await access.findingAccessFor(prisma, viewer, finding));
      seen.set(id, may ? { finding, may } : null);
    }
    return seen.get(id)!;
  }

  // Five comments on one finding are one thing to look at.
  const items = new Map<string, EmailItem>();
  const still: Email[] = [];
  const moot: Email[] = [];
  for (const row of rows) {
    const { kind } = row;
    let item: EmailItem | null = null;
    if (isEmailKind(kind) && canGetEmail(person, kind) && !person.emailOff.includes(kind)) {
      const data = row.data as { item?: string; thread?: string; due?: string; link?: string; ask?: string; state?: string; system?: string };
      if (kind === "inbox") item = await reportItem(prisma, viewer, data.item, details);
      else if (kind === "backup") item = await backupItem(prisma);
      else if (kind === "link_opened") item = await linkItem(prisma, viewer, data.link);
      else if (kind === "test_asked" || kind === "test_answer") item = await askItem(prisma, viewer, kind, data);
      else if (kind === "test_due") item = await dueItem(prisma, viewer, data.system, row.engagementId);
      else if (kind === "clean_up") item = await cleanUpItem(prisma, viewer, row.engagementId, language);
      else {
        const s = row.findingId ? await see(row.findingId) : null;
        if (s && stillWaits(kind, s, person.id, data.due) && (kind !== "comment" || (await mayReadThread(prisma, data.thread, s)))) item = findingItem(kind, s, details, language);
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
    case "backup":
    case "link_opened":
    case "test_asked":
    case "test_answer":
    case "test_due":
    case "clean_up":
      return false;
  }
}

async function mayReadThread(prisma: PrismaClient, id: string | undefined, { finding, may }: Seen): Promise<boolean> {
  const thread = id ? await prisma.commentThread.findUnique({ where: { id }, select: { findingId: true, visibility: true } }) : null;
  return thread?.findingId === finding.id && (thread.visibility === "shared" || may.canSeeInternal);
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

async function reportItem(prisma: PrismaClient, viewer: access.Viewer, id: string | undefined, details: boolean): Promise<EmailItem | null> {
  const r = id ? await prisma.inboxItem.findFirst({ where: { AND: [{ id }, access.inboxScope(viewer)] }, select: { id: true, title: true, severity: true, state: true } }) : null;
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
async function linkItem(prisma: PrismaClient, viewer: access.Viewer, id: string | undefined): Promise<EmailItem | null> {
  const link = id ? await prisma.reportLink.findUnique({ where: { id }, select: { version: { select: { engagement: true } } } }) : null;
  const engagement = link?.version.engagement;
  if (!engagement || !(await access.engagementAccessFor(prisma, viewer, engagement))?.canSendLetter) return null;
  const path = `/engagements/${engagement.id}/report`;
  return { kind: "link_opened", place: engagement.code, path, allPath: path };
}

/** A test somebody asks for, while it stands where it stood. What they wrote stays in Flawtrail: here is only the name of a system. */
async function askItem(prisma: PrismaClient, viewer: access.Viewer, kind: "test_asked" | "test_answer", data: { ask?: string; state?: string }): Promise<EmailItem | null> {
  const mine = kind === "test_answer";
  const r = data.ask ? await prisma.testRequest.findFirst({ where: { AND: [{ id: data.ask, state: data.state }, mine ? asking.asksFollowed(viewer) : asking.asksToDecide(viewer)] }, select: { id: true, customerId: true, systemIds: true } }) : null;
  if (!r) return null;
  const systems = (await asking.askedSystems(prisma, [r])).get(r.id)!;
  return { kind, place: askTitle(systems.map((s) => s.name)), path: mine ? `/ask/${r.id}` : `/engagements?status=asked&ask=${r.id}`, allPath: "/engagements?status=asked" };
}

/** A system to test again, while nobody has done anything about it since. */
async function dueItem(prisma: PrismaClient, viewer: access.Viewer, id: string | undefined, last: string | null): Promise<EmailItem | null> {
  const s = id ? await prisma.system.findFirst({ where: { AND: [{ id, archived: false }, access.systemScope(viewer)] }, select: { id: true, name: true, retestMonths: true } }) : null;
  const org = s && (await prisma.orgSettings.findUnique({ where: { id: "org" } }));
  if (!s || !org) return null;
  const rhythm = (await asking.rhythmOf(prisma, [s], org)).get(s.id);
  if (!asking.isTimeAgain(rhythm) || rhythm!.last!.id !== last) return null;
  const may = (await prisma.system.count({ where: { AND: [{ id: s.id }, asking.askScope(viewer, org)] } })) > 0;
  return { kind: "test_due", place: s.name, path: may ? `/ask?again=${last}&system=${s.id}` : `/systems/${s.id}`, allPath: "/systems" };
}

/** Only while it is still going to happen, and where it can be stopped. */
async function cleanUpItem(prisma: PrismaClient, viewer: access.Viewer, id: string | null, language: string): Promise<EmailItem | null> {
  const engagement = id ? await prisma.engagement.findUnique({ where: { id }, include: { cleanUp: true } }) : null;
  if (!engagement?.cleanUp) return null;
  const { cleanUp, ...e } = engagement;
  const lead = (await access.engagementAccessFor(prisma, viewer, e))?.role === "lead";
  if (!lead && !viewer.permissions.includes("settings.manage")) return null;
  const goes = CLEAN_UP_KEYS.flatMap((k) => (k !== "remind" && cleanUp.what.includes(k) ? [text(language, `emails.cleanUp.${k}`)] : []));
  const what = new Intl.ListFormat(localeOf(language)).format(goes);
  const note = cleanUp.dueAt && goes.length ? text(language, "emails.cleanUp.willGo", { what: what.charAt(0).toUpperCase() + what.slice(1), date: formatDocDate(cleanUp.dueAt, language) }) : cleanUp.done.includes("remind") && !e.lock ? text(language, "emails.cleanUp.canLock") : null;
  if (!note) return null;
  const all = "/settings/old-engagements";
  return { kind: "clean_up", place: e.code, note, path: lead ? `/engagements/${e.id}` : `${all}#${e.id}`, allPath: all };
}

/** Only while it is so: the next one may have worked. */
async function backupItem(prisma: PrismaClient): Promise<EmailItem | null> {
  const { last } = await latestBackups(prisma);
  return last && (last.status === "failed" || last.missing) ? { kind: "backup", place: "", path: "/settings/backups", allPath: "/settings/backups" } : null;
}

// ── For the status page ──

let probe = { settings: "", at: 0, error: "" };

/** Whether the mail server lets us in. It is asked now and then, and at once after the settings changed. No reading while email is off. */
export async function checkEmail(prisma: PrismaClient): Promise<void> {
  const org = await prisma.orgSettings.findUnique({ where: { id: "org" } });
  if (!org?.emailEnabled) return;
  await recordCheck(prisma, "email", async () => {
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
