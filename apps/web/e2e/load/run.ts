// Puts heavy engagements into a throwaway copy and measures how it holds up. The copy runs
// in Docker from finished images: numbers from the development server mean nothing.
//
//   1. Start a copy with an address, a database and volumes of its own (docker-compose.yml with -p).
//   2. pnpm db:seed, then packages/db/src/setup/load-data.ts, with DATABASE_URL pointing at it.
//   3. pnpm --filter @flawtrail/db exec tsx ../../apps/web/e2e/load/run.ts <what> …
//        pictures 30 100 300     engagements with so many screenshots, sent through the app
//        uploads                 one and fifty pictures at once
//        pages                   the lists and the first page, on a computer and a phone
//        preview 30 100 300      the report on screen
//        finding                 a finding with 40 pictures, on a computer and a phone
//        reports 30 100 300      the report as PDF and as Word
//        password 300 | lock 300 | backup
//
// It needs DATABASE_URL, LOAD_TEST=throwaway, LOAD_URL (http://localhost:3280), LOAD_PROJECT
// (the -p of docker compose), SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD and E2E_CHANNEL=chrome.
// LOAD_ONLY=phone, pdf or docx does only that part, and LOAD_OUT is a folder for the files and
// the pages as they looked.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, devices } from "@playwright/test";
import { prisma } from "@flawtrail/db";
import { openMaker, sizeOf } from "./pictures";

const URL_ = process.env.LOAD_URL ?? "";
const PROJECT = process.env.LOAD_PROJECT ?? "flawtrail-load";
const OUT = process.env.LOAD_OUT;
if (process.env.LOAD_TEST !== "throwaway" || !/^http:\/\/localhost:\d+$/.test(URL_)) throw new Error("This is only for a copy to throw away: set LOAD_TEST=throwaway and LOAD_URL=http://localhost:<port>.");

const MB = 1024 * 1024;
const mb = (bytes: number) => `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)} MB`;
const s = (ms: number) => (ms === Infinity ? "not done after 90 s" : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const median = (list: number[]) => list.toSorted((a, b) => a - b)[Math.floor(list.length / 2)]!;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const say = (what: string, ...parts: string[]) => console.log(`${what.padEnd(46)} ${parts.join(" | ")}`);

// Memory ---------------------------------------------------------------------

/** What the processes of a container hold, four times a second: not what Linux keeps of files it read. */
function watchMemory(service: string): { stop: () => string } {
  const seen: number[] = [];
  const p: ChildProcess = spawn("docker", ["exec", `${PROJECT}-${service}-1`, "sh", "-c", 'while :; do awk \'$1=="anon"||$1=="shmem"{n+=$2} END{print n}\' /sys/fs/cgroup/memory.stat; sleep 0.25; done']);
  p.stdout!.on("data", (d: Buffer) => seen.push(...d.toString().trim().split("\n").map(Number)));
  return {
    stop() {
      p.kill();
      return `${service} ${mb(seen[0] ?? 0)} -> ${mb(Math.max(0, ...seen))}`;
    },
  };
}
async function during<T>(services: string[], work: () => Promise<T>): Promise<{ value: T; ms: number; memory: string }> {
  const watched = services.map(watchMemory);
  await wait(700);
  const t = performance.now();
  try {
    const value = await work();
    return { value, ms: performance.now() - t, memory: watched.map((w) => w.stop()).join(", ") };
  } catch (e) {
    console.log("memory until it failed:", watched.map((w) => w.stop()).join(", "));
    throw e;
  }
}

// The app --------------------------------------------------------------------

let cookie = "";
async function call<T = Record<string, unknown>>(path: string, body?: object | FormData, method = body ? "POST" : "GET"): Promise<T> {
  for (;;) {
    const r = await fetch(URL_ + path, { method, headers: { origin: URL_, cookie, ...(body && !(body instanceof FormData) && { "content-type": "application/json" }) }, body: body instanceof FormData ? body : body && JSON.stringify(body) });
    if (path === "/api/auth/login") cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    if (r.status === 429) {
      await wait(5000);
      continue;
    }
    if (!r.ok) throw new Error(`${path}: ${r.status} ${(await r.text()).slice(0, 300)}`);
    return (await r.json()) as T;
  }
}
async function upload(file: Buffer, name: string) {
  const form = new FormData();
  form.append("kind", "evidence");
  form.append("file", new Blob([new Uint8Array(file)]), name);
  const t = performance.now();
  return { ...(await call<{ id: string }>("/api/assets", form)), ms: performance.now() - t };
}
const codeOf = async (pictures: number) => (await prisma.engagement.findFirstOrThrow({ where: { title: { startsWith: `Heavy ${pictures} ` } }, orderBy: { createdAt: "desc" } }));
/** Waits for the worker, which looks for work once a second. */
async function job(id: string) {
  for (;;) {
    const j = await call<{ status: string; result: { assetId: string; bytes: number; pages?: number }; error: string; attempts: number }>(`/api/jobs/${id}`);
    if (j.status === "done") return j.result;
    if (j.status === "failed") throw new Error(`${j.error} (tried ${j.attempts} times)`);
    await wait(250);
  }
}

// What is measured -----------------------------------------------------------

const WHAT: Record<string, (args: number[]) => Promise<void>> = {
  async pictures(sizes) {
    const maker = await openMaker();
    let made = Date.now() % 1_000_000;
    for (const count of sizes) {
      const e = await call<{ id: string }>("/api/engagements", { title: `Heavy ${count} screenshots`, type: "web_app", systemIds: [] });
      const lists = count === 100 ? [40, 10, 10, 10, 10, 10, 10] : Array.from({ length: Math.ceil(count / (count > 100 ? 30 : 10)) }, () => (count > 100 ? 30 : 10));
      const from = await prisma.finding.findMany({ where: { description: { not: { equals: null as never } }, number: { not: null } }, take: lists.length });
      let bytes = 0;
      const took: number[] = [];
      for (const [i, many] of lists.entries()) {
        const f = await call<{ id: string }>(`/api/engagements/${e.id}/findings`, { title: `${from[i]!.title}, part ${i + 1}`, severity: from[i]!.severity });
        await prisma.finding.update({ where: { id: f.id }, data: { description: from[i]!.description as object, steps: (from[i]!.steps ?? undefined) as object | undefined, recommendation: (from[i]!.recommendation ?? undefined) as object | undefined, plainText: from[i]!.plainText } });
        for (let k = 0; k < many; k += 5) {
          const files = await Promise.all(Array.from({ length: Math.min(5, many - k) }, () => maker.make(++made, sizeOf(made))));
          // In order, as somebody does it.
          for (const [j, file] of files.entries()) {
            const a = await upload(file, `screen-${i + 1}-${k + j + 1}.png`);
            took.push(a.ms);
            bytes += file.length;
            await call(`/api/findings/${f.id}/evidence`, { kind: "image", caption: `Step ${k + j + 1}: the order of another account`, assetId: a.id });
          }
        }
        if (i < 3) {
          const a = await upload(await maker.pdf(++made), `scan-${i + 1}.pdf`);
          await call(`/api/findings/${f.id}/evidence`, { kind: "file", caption: "The whole scan", assetId: a.id });
        }
      }
      await prisma.finding.updateMany({ where: { engagementId: e.id }, data: { state: "ready" } });
      await prisma.engagement.update({ where: { id: e.id }, data: { status: "reporting" } });
      say(`${count} pictures in one engagement`, mb(bytes), `one upload: median ${s(median(took))}, worst ${s(Math.max(...took))}`);
    }
    await maker.close();
  },

  async uploads() {
    const maker = await openMaker();
    let made = Date.now() % 1_000_000;
    const files = await Promise.all(Array.from({ length: 10 }, () => maker.make(++made, "desktop")));
    const fifty: Buffer[] = [];
    for (let i = 0; i < 10; i++) fifty.push(...(await Promise.all(Array.from({ length: 5 }, () => maker.make(++made)))));
    await maker.close();
    const one: number[] = [];
    for (const f of files) one.push((await upload(f, "one.png")).ms);
    say("one 4K screenshot", mb(median(files.map((f) => f.length))), `median ${s(median(one))}, worst ${s(Math.max(...one))}`);
    const r = await during(["web"], () => Promise.all(fifty.map((f) => upload(f, "many.png"))));
    say("fifty at once", mb(fifty.reduce((n, f) => n + f.length, 0)), `all of them ${s(r.ms)}`, `worst ${s(Math.max(...r.value.map((v) => v.ms)))}`, r.memory);
    for (const a of r.value) await call(`/api/assets/${a.id}`, undefined, "DELETE").catch(() => undefined);
  },

  async pages() {
    const heavy = await codeOf(300);
    const busy = await prisma.engagement.findFirstOrThrow({ where: { code: "LOAD-0290" } });
    const apis = ["/api/home", "/api/engagements", "/api/engagements?status=all", "/api/findings", "/api/findings?q=token", "/api/search?q=refund", "/api/insights", "/api/inbox", "/api/activity", "/api/filters", "/api/systems", "/api/workspace", `/api/engagements/${busy.id}`, `/api/engagements/${heavy.id}`];
    for (const path of apis) {
      const took: number[] = [];
      let size = 0;
      for (let i = 0; i < 8; i++) {
        const t = performance.now();
        const r = await fetch(URL_ + path, { headers: { cookie } });
        size = (await r.arrayBuffer()).byteLength;
        if (!r.ok) throw new Error(`${path}: ${r.status}`);
        took.push(performance.now() - t);
      }
      say(path.replace(heavy.id, "(300 pictures)").replace(busy.id, "(20 findings)"), `median ${s(median(took))}`, `worst ${s(Math.max(...took))}`, mb(size));
    }
    const paths: [string, string][] = [["home", "/"], ["engagements", "/engagements?status=all"], ["findings", "/findings"], ["insights", "/insights"], ["inbox", "/inbox"], ["activity", "/activity"], ["engagement with 20 findings", `/engagements/${busy.id}`], ["engagement with 300 pictures", `/engagements/${heavy.id}`], ["its findings", `/engagements/${heavy.id}/findings`]];
    for (const phone of process.env.LOAD_ONLY === "phone" ? [true] : [false, true]) for (const [name, path] of paths) await visit(`${phone ? "phone" : "computer"}: ${name}`, path, phone, 5);
  },

  /** The report on the screen of a computer, as somebody writes in it. */
  async preview(sizes) {
    for (const count of sizes) await visit(`computer: report with ${count} pictures`, `/engagements/${(await codeOf(count)).id}/report`, false, 1);
  },

  async finding() {
    const e = await codeOf(100);
    const f = await prisma.finding.findFirstOrThrow({ where: { engagementId: e.id, number: 1 } });
    for (const phone of process.env.LOAD_ONLY === "phone" ? [true] : [false, true]) {
      await visit(`${phone ? "phone" : "computer"}: finding with 40 pictures`, `/engagements/${e.id}/findings/${f.id}`, phone, 5);
      await visit(`${phone ? "phone" : "computer"}: the same, read to the end`, `/engagements/${e.id}/findings/${f.id}`, phone, 3, true);
    }
  },

  async reports(sizes) {
    for (const count of sizes) {
      const e = await codeOf(count);
      for (const format of (["docx", "pdf"] as const).filter((f) => !/^(pdf|docx)$/.test(process.env.LOAD_ONLY ?? "") || f === process.env.LOAD_ONLY)) {
        const took: number[] = [];
        let last = "";
        for (let i = 0; i < (count > 100 ? 2 : 3); i++) {
          const r = await during(["worker", "chromium", "web"], async () => job((await call<{ jobId: string }>(`/api/engagements/${e.id}/report/file`, { format, drafts: true })).jobId)).catch((x: Error) => x);
          if (r instanceof Error) {
            last = `FAILED: ${r.message}`;
            break;
          }
          took.push(r.ms);
          last = `${mb(r.value.bytes)}${r.value.pages ? `, ${r.value.pages} pages` : ""} | ${r.memory}`;
          if (OUT && !i) {
            mkdirSync(OUT, { recursive: true });
            writeFileSync(`${OUT}/heavy-${count}.${format}`, Buffer.from(await (await fetch(`${URL_}/api/assets/${r.value.assetId}`, { headers: { cookie } })).arrayBuffer()));
          }
        }
        say(`${format} with ${count} pictures`, took.length ? `median ${s(median(took))}, worst ${s(Math.max(...took))}` : "-", last);
      }
    }
  },

  async password([count = 300]) {
    const e = await codeOf(count);
    await prisma.orgSettings.updateMany({ data: { pdfPasswords: "choose" } });
    const { assetId } = await job((await call<{ jobId: string }>(`/api/engagements/${e.id}/report/file`, { format: "pdf", drafts: true })).jobId);
    await call(`/api/engagements/${e.id}/pdf-password`, { on: true }, "PUT");
    for (let i = 0; i < 3; i++) {
      const r = await during(["web"], async () => (await (await fetch(`${URL_}/api/assets/${assetId}?download=1`, { headers: { cookie } })).arrayBuffer()).byteLength);
      say(`PDF with a password, ${count} pictures`, s(r.ms), mb(r.value), r.memory);
    }
    await call(`/api/engagements/${e.id}/pdf-password`, { on: false }, "PUT");
  },

  async lock([count = 300]) {
    const e = await codeOf(count);
    await prisma.engagement.update({ where: { id: e.id }, data: { status: "delivered", deliveredAt: new Date() } });
    const { passphrase } = await call<{ passphrase: string }>(`/api/engagements/${e.id}/lock`, { reason: "Measuring", evenOpen: 100 });
    const until = async (state: string) => {
      for (;;) {
        const { lock } = await prisma.engagement.findUniqueOrThrow({ where: { id: e.id }, select: { lock: true } });
        if (lock === state) return;
        const failed = await prisma.job.findFirst({ where: { type: { in: ["lock", "unlock"] }, error: { not: null } }, orderBy: { createdAt: "desc" } });
        if (failed?.error) throw new Error(failed.error);
        await wait(250);
      }
    };
    const away = await during(["worker"], async () => {
      await call(`/api/engagements/${e.id}/lock/confirm`, { passphrase });
      await until("locked");
    });
    say(`locking ${count} pictures away`, s(away.ms), away.memory);
    const back = await during(["worker"], async () => {
      await call(`/api/engagements/${e.id}/lock/unlock`, { passphrase, reading: false });
      await until("");
    });
    say(`unlocking them`, s(back.ms), back.memory);
  },

  async backup() {
    const r = await during(["worker"], async () => {
      const { id } = await call<{ id: string }>("/api/settings/backups", {});
      for (;;) {
        const b = await prisma.backup.findUniqueOrThrow({ where: { id } });
        if (b.finishedAt) return b;
        await wait(250);
      }
    });
    say("a backup of everything", s(r.ms), JSON.stringify(r.value, (_k, v) => (typeof v === "bigint" ? Number(v) : v)).slice(0, 400), r.memory);
  },
};

/** Opens a page several times, each with an empty cache, until nothing more is coming. */
async function visit(name: string, path: string, phone: boolean, times: number, toTheEnd = false) {
  const browser = await chromium.launch({ channel: process.env.E2E_CHANNEL || undefined });
  const usable: number[] = [];
  const whole: number[] = [];
  let bytes = 0;
  let pictures = 0;
  let pictureBytes = 0;
  let longest = 0;
  try {
    for (let i = 0; i < times; i++) {
      const context = await browser.newContext({ baseURL: URL_, ...(phone ? devices["Pixel 7"] : { viewport: { width: 1440, height: 900 } }) });
      await context.addCookies(cookie.split("; ").map((c) => ({ name: c.slice(0, c.indexOf("=")), value: c.slice(c.indexOf("=") + 1), url: URL_ })));
      const page = await context.newPage();
      // Home internet for a computer, 4G for a phone: on this computer alone everything is instant.
      const cdp = await context.newCDPSession(page);
      await cdp.send("Network.enable");
      await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: phone ? 60 : 15, downloadThroughput: (phone ? 20 : 100) * 125_000, uploadThroughput: (phone ? 10 : 50) * 125_000 });
      if (phone) await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      bytes = pictures = pictureBytes = 0;
      const kinds = new Map<string, string>();
      cdp.on("Network.responseReceived", (e) => kinds.set(e.requestId, e.response.mimeType));
      cdp.on("Network.loadingFinished", (e) => {
        bytes += e.encodedDataLength;
        if (kinds.get(e.requestId)?.startsWith("image/") && e.encodedDataLength > 20_000) {
          pictures++;
          pictureBytes += e.encodedDataLength;
        }
      });
      await page.addInitScript(() => {
        (window as unknown as { longest: number }).longest = 0;
        new PerformanceObserver((l) => l.getEntries().forEach((e) => ((window as unknown as { longest: number }).longest = Math.max((window as unknown as { longest: number }).longest, e.duration)))).observe({ type: "longtask", buffered: true });
      });
      const t = performance.now();
      await page.goto(path, { waitUntil: "commit" });
      await page.locator("main :is(h1, h2), h1").filter({ visible: true }).first().waitFor();
      await page.waitForFunction(() => (document.querySelector("#__nuxt") as unknown as { __vue_app__?: { $nuxt?: { isHydrating?: boolean } } })?.__vue_app__?.$nuxt?.isHydrating === false, undefined, { polling: 50 });
      usable.push(performance.now() - t);
      if (toTheEnd) {
        await page.evaluate(async () => {
          const box = [...document.querySelectorAll("*")].filter((x) => x.scrollHeight > x.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(x).overflowY)).toSorted((a, b) => b.scrollHeight - a.scrollHeight)[0] ?? document.scrollingElement!;
          for (let y = 0; y < box.scrollHeight; y += box.clientHeight / 2) {
            box.scrollTop = y;
            await new Promise((r) => setTimeout(r, 120));
          }
        });
      }
      let slow = false;
      await page.waitForLoadState("networkidle", { timeout: 90_000 }).catch(() => (slow = true));
      whole.push(slow ? Infinity : performance.now() - t);
      longest = Math.max(longest, await page.evaluate(() => (window as unknown as { longest: number }).longest));
      if (OUT && !i) {
        mkdirSync(OUT, { recursive: true });
        await page.screenshot({ path: `${OUT}/${name.replaceAll(/[^a-z0-9]+/gi, "-")}.png` });
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
  say(name, `usable: median ${s(median(usable))}, worst ${s(Math.max(...usable))}`, `everything: ${s(median(whole))}, worst ${s(Math.max(...whole))}`, mb(bytes), `${pictures} pictures of ${mb(pictureBytes)}`, `longest pause ${s(longest)}`);
}

const [what, ...args] = process.argv.slice(2);
if (!what || !WHAT[what]) throw new Error(`Say what to measure: ${Object.keys(WHAT).join(", ")}.`);
await call("/api/auth/login", { email: process.env.SEED_ADMIN_EMAIL, password: process.env.SEED_ADMIN_PASSWORD });
try {
  await WHAT[what](args.map(Number));
} finally {
  await prisma.$disconnect();
}
