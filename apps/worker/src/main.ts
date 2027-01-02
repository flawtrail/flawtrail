import { hostname } from "node:os";
import { randomUUID } from "node:crypto";
import { CHECK_EVERY_MS, reportText } from "@flawtrail/core";
import { loadTexts } from "@flawtrail/i18n/files";
import {
  and,
  asking,
  backupPlan,
  closeDb,
  countTodos,
  db,
  demoOn,
  demoResetEvery,
  json,
  latestBackups,
  printSubject,
  pruneChecks,
  queueDeadlines,
  queueEmailJobs,
  queueLightCopies,
  queuePluginEvents,
  queuePluginSchedules,
  queueWebhooks,
  recordCheck,
  s3Settings,
  signToken,
  sql,
  storeAsset,
  themePrintSubject,
  tidyAway,
  tidyEmails,
  tidyPlugins,
  tidyWordFiles,
  type Row,
} from "@flawtrail/db";
import { startOverWhenDue } from "@flawtrail/db/demo";
import { BULK_JOB, IMPORT_JOB, followEngagement, followFinding, queueInventoryTidy, tidyInventory, tidyScanFiles, type FollowJob } from "@flawtrail/db/inventory";
import { lookAfterCleanUps, lookAfterLocks } from "@flawtrail/db/lock";
import { startTelemetry, stopTelemetry, telemetryWanted, timed, watch } from "@flawtrail/telemetry";
// A release has one version, and the web app holds it (docs/RELEASING.md).
import web from "../../web/package.json" with { type: "json" };
import { backupPause, lookAfterBackups, runBackup } from "./backup";
import { renderDocx } from "./docx";
import { checkBrowser, closeBrowser, remoteBrowser, renderPdf, renderSheet } from "./pdf";
import { checkEmail, emailPause, sendEmails } from "./email";
import { makeLightCopies } from "./light";
import { lockPause, runLock, runUnlock, tell } from "./locks";
import { log } from "./log";
import { claimJob, completeJob, failJob, heartbeat, reclaimStaleJobs, releaseJob, type Pause } from "./queue";
import { runInventoryBulk } from "./inventory-bulk";
import { runInventoryImport } from "./inventory-import";
import { pluginPause, startPlugin } from "./plugins";
import { runThemeFile, tidyThemeFiles } from "./theme-files";
import { deliverWebhook, tidyWebhooks, webhookPause } from "./webhooks";

// The Flawtrail worker: takes jobs from the Postgres queue (see queue.ts) and
// renders report PDFs with headless Chrome from the same Vue engine as the
// live preview, and writes reports as Word files. It also sends webhooks and
// email, starts plugins, draws light copies of large pictures, makes the nightly
// backup, ends expired risk acceptances, and lets a demo start over.

const WORKER_ID = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
const POLL_MS = Number(process.env.WORKER_POLL_MS ?? 1000);
// A running job's lock is refreshed every HEARTBEAT_MS; a lock older than
// STALE_MS belongs to a worker that died, and the job goes back in the queue.
const HEARTBEAT_MS = 15_000;
const STALE_MS = 75_000;
const ORIGIN = (process.env.RENDER_ORIGIN || "http://localhost:3000").replace(/\/+$/, "");

loadTexts();
let stopping = false;
const running = new Set<Row<"Job">>();

interface ReportPayload {
  engagementId: string;
  /** A delivered report version; none = the live report as it stands. */
  version?: number | null;
  /** Keep the PDF with the report version (delivery). */
  attach?: boolean;
  /** Live report with findings still in QA. */
  drafts?: boolean;
  /** Not the report, but the letter the customer can show to others. */
  letter?: boolean;
}

async function runReport(job: Row<"Job">, kind: "pdf" | "docx") {
  const p = job.payload as unknown as ReportPayload;
  const e = await db.Engagement.where({ id: p.engagementId }).select("id", "code", "title", "language").first();
  if (!e) throw new Error("The engagement no longer exists.");
  const token = signToken(printSubject(e.id, p), 10 * 60_000);
  const q = new URLSearchParams({ pt: token });
  if (p.version) q.set("v", String(p.version));
  if (p.drafts) q.set("drafts", "1");
  if (p.letter) q.set("letter", "1");
  const t0 = Date.now();
  const { file, ...made } = kind === "pdf" ? await renderPdf(`${ORIGIN}/print/${encodeURIComponent(e.id)}?${q}`, ORIGIN) : await renderDocx(ORIGIN, e.id, q);
  const name = `${[e.code, e.title].filter(Boolean).join(" ").replace(/[\\/:*?"<>|]+/g, "-").slice(0, 120) || "report"}${p.letter ? ` ${reportText(e.language, "letter.fileName")}` : p.version ? ` v${p.version}` : ""}.${kind}`;
  const asset = await storeAsset(file, { kind, originalName: name, userId: job.createdById, engagementId: e.id });
  if (p.attach && p.version) {
    await db.ReportVersion.where({ engagementId: e.id, number: p.version }).updateAndCount({ pdfAssetId: asset.id });
  }
  log.info(`${kind} rendered`, { job: job.id, engagement: e.id, version: p.version ?? null, letter: !!p.letter, ...made, bytes: file.length, ms: Date.now() - t0 });
  return { assetId: asset.id, ...made, bytes: file.length };
}

/** The pages of a theme's draft for an agent that writes it (agentPreviewTheme in the web app, which takes the picture out again). */
async function runThemeSheet(job: Row<"Job">) {
  const p = job.payload as { themeId: string; revision: string; findings: number; from: number; page?: number };
  const q = new URLSearchParams({ theme: "1", findings: String(p.findings), pt: signToken(themePrintSubject(p.themeId, p.revision), 10 * 60_000) });
  const { picture, ...made } = await renderSheet(`${ORIGIN}/print/${encodeURIComponent(p.themeId)}?${q}`, ORIGIN, p);
  return { ...made, data: picture.toString("base64") };
}

type Handler = (job: Row<"Job">) => Promise<object>;

// Each lane works through its own job types, one at a time: a slow job in one
// never holds up the other. Webhooks and email get several, so one receiver that
// hangs doesn't keep the others waiting.
const webhooks: Record<string, Handler> = { webhook: (job) => deliverWebhook(db, job) };
const plugins: Record<string, Handler> = { plugin: (job) => startPlugin(ORIGIN, job) };
const email: Record<string, Handler> = { email: (job) => sendEmails(db, job) };
const LANES: Record<string, Handler>[] = [{ pdf: (job) => runReport(job, "pdf") }, { docx: (job) => runReport(job, "docx") }, { "theme-sheet": runThemeSheet, "theme-pdf": (job) => runThemeFile(ORIGIN, job), "theme-docx": (job) => runThemeFile(ORIGIN, job) }, { backup: (job) => runBackup(db, job) }, { lock: (job) => runLock(db, job, { version: web.version }), unlock: (job) => runUnlock(db, job) }, { pictures: () => makeLightCopies(db) }, { "inventory-tidy": (job) => tidyInventory(db, job.payload as FollowJob), "inventory-finding": (job) => followFinding(db, (job.payload as { findingId: string }).findingId).then(() => ({})), "inventory-engagement": (job) => followEngagement(db, (job.payload as { engagementId: string }).engagementId).then(() => ({})) }, { [IMPORT_JOB]: (job) => runInventoryImport(db, ORIGIN, job) }, { [BULK_JOB]: (job) => runInventoryBulk(ORIGIN, job) }, webhooks, webhooks, webhooks, plugins, plugins, email, email];

// Job types that wait longer between attempts than the queue's own seconds.
const PAUSES: Record<string, Pause> = { webhook: webhookPause, plugin: pluginPause, email: emailPause, backup: backupPause, lock: lockPause, unlock: lockPause };

// Risk acceptances end on their date: the finding opens again and the owner
// sees it in their list. Safe to run from several workers at once.
async function expireRiskAcceptances() {
  const now = new Date();
  const due = await db.Finding.where((f) => and(f.status.eq("risk_accepted"), f.riskUntil.lt(now))).select("id", "number", "title", "engagementId", "systemId", "riskUntil").all();
  for (const f of due) {
    const ended = await db.Finding.where({ id: f.id, status: "risk_accepted" }).updateAndCount({ status: "open", statusChangedAt: now, riskAcceptedById: null });
    if (!ended) continue;
    const event = await db.ActivityEvent.create({ actorId: null, action: "risk_acceptance_expired", entityType: "finding", entityId: f.id, engagementId: f.engagementId, findingId: f.id, systemId: f.systemId, metadata: json({ number: f.number, title: f.title, until: f.riskUntil?.toISOString() }) });
    await Promise.all([queueWebhooks(db, event), queuePluginEvents(db, event)]);
  }
  if (due.length) log.info("risk acceptances expired", { count: due.length });
}

/** The work is done. A database that is away for a moment is no reason to do it again. */
async function insist<T>(save: () => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      return await save();
    } catch (e) {
      if (tries === 5) throw e;
      await new Promise((r) => setTimeout(r, 1000 * tries));
    }
  }
}

async function work(job: Row<"Job">, handler: Handler) {
  running.add(job);
  const beat = setInterval(() => void heartbeat(db, job, WORKER_ID).catch(() => undefined), HEARTBEAT_MS);
  try {
    const result = await timed("app.job.duration", `job ${job.type}`, { "job.type": job.type }, (span) => {
      span.setAttribute("job.id", job.id);
      return handler(job);
    }).then(
      (value) => ({ value }),
      (e: unknown) => ({ message: (e as Error)?.message ?? String(e) }),
    );
    if ("value" in result) return await insist(() => completeJob(db, job, result.value));
    const retry = await insist(() => failJob(db, job, result.message, PAUSES[job.type]));
    log.error("job failed", { job: job.id, type: job.type, attempt: job.attempts, retry, error: result.message });
  } finally {
    clearInterval(beat);
    running.delete(job);
  }
}

const pause = () => new Promise((r) => setTimeout(r, POLL_MS));

async function lane(handlers: Record<string, Handler>) {
  const types = Object.keys(handlers);
  while (!stopping) {
    try {
      const job = await claimJob(db, WORKER_ID, types);
      if (job) {
        await work(job, handlers[job.type]!);
        continue;
      }
    } catch (e) {
      log.error("queue error", { error: (e as Error).message });
    }
    await pause();
  }
}

/** For the monitoring: what waits, and how old the last good backup is. */
function watchQueue() {
  const types = [...new Set(LANES.flatMap((lane) => Object.keys(lane)))];
  watch(["app.queue.waiting", "app.queue.oldest", "app.backup.age"], async () => {
    const [waiting, { good }, backups] = await Promise.all([
      db.rows(
        sql`
        SELECT type, count(*)::int AS count, extract(epoch FROM now() AT TIME ZONE 'UTC' - min("runAfter"))::float AS seconds
        FROM "Job" WHERE status = 'queued' AND "runAfter" <= now() AT TIME ZONE 'UTC' GROUP BY type`,
        { type: "text", count: "int", seconds: "float" },
      ),
      latestBackups(db),
      backupPlan(db),
    ]);
    return {
      "app.queue.waiting": types.map((type) => ({ value: waiting.find((w) => w.type === type)?.count ?? 0, of: { "job.type": type } })),
      "app.queue.oldest": [{ value: Math.max(0, ...waiting.map((w) => w.seconds)) }],
      "app.backup.age": backups?.plan.place && good?.finishedAt ? [{ value: (Date.now() - good.finishedAt.getTime()) / 1000 }] : [],
    };
  });
}

async function start() {
  // Fail at start, not at the first report.
  const remote = remoteBrowser();
  s3Settings(process.env);
  if (demoOn()) demoResetEvery();
  await startTelemetry({ service: "worker", version: web.version });
  watchQueue();
  log.info("worker started", { id: WORKER_ID, origin: ORIGIN, browser: remote ? new URL(remote).host : "local", telemetry: telemetryWanted() });
  let lastReclaim = 0;
  let lastSweep = 0;
  let lastCheck = 0;
  let lastSchedule = 0;
  let lastDemo = 0;
  await reclaimStaleJobs(db, STALE_MS).catch(() => undefined);
  for (const handlers of LANES) void lane(handlers);
  while (!stopping) {
    try {
      if (Date.now() - lastReclaim > 30_000) {
        await reclaimStaleJobs(db, STALE_MS);
        lastReclaim = Date.now();
      }
      if (Date.now() - lastSweep > 5 * 60_000) {
        lastSweep = Date.now();
        await expireRiskAcceptances();
        await queueDeadlines(db);
        await asking.queueTestReminders(db);
        await tidyWebhooks(db);
        await tidyEmails(db);
        await tidyPlugins(db);
        await tidyAway(db);
        await tidyWordFiles();
        await tidyThemeFiles(db);
        await pruneChecks(db);
        await queueInventoryTidy(db);
        await tidyScanFiles(db);
        // In a demo everything is made up and starts over anyway.
        if (!demoOn()) for (const event of await lookAfterCleanUps()) await tell(db, event);
      }
      if (Date.now() - lastSchedule > 15_000) {
        lastSchedule = Date.now();
        await queuePluginSchedules(db);
        await queueEmailJobs(db);
        await queueLightCopies(db);
        await countTodos(db);
      }
      if (Date.now() - lastCheck > CHECK_EVERY_MS) {
        lastCheck = Date.now();
        await recordCheck(db, "worker", async () => undefined);
        await recordCheck(db, "browser", checkBrowser);
        await checkEmail(db);
        await lookAfterBackups(db);
        await lookAfterLocks();
      }
      // Visitors read at the top when it resets, so it does so soon after.
      if (demoOn() && Date.now() - lastDemo > 5_000) {
        lastDemo = Date.now();
        if (await startOverWhenDue(db)) log.info("the demo has started over");
      }
    } catch (e) {
      log.error("upkeep error", { error: (e as Error).message });
    }
    await pause();
  }
}

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log.info("stopping", { signal, busy: running.size });
  const deadline = Date.now() + 20_000;
  while (running.size && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  // Still rendering: hand the job back without spending one of its attempts.
  for (const left of running) await releaseJob(db, left, WORKER_ID).catch(() => undefined);
  await closeBrowser();
  await stopTelemetry();
  // That waits for what is still in a transaction, and those jobs belong to another worker now. Without the connection PostgreSQL undoes it.
  if (!running.size) await closeDb();
  process.exit(0);
}
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

void start();
