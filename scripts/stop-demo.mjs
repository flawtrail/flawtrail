// Stops everything the demo runs from this checkout: the web app, the PDF
// worker and the Chrome it drives, the plugin host, Storybook, a dev server Playwright
// started, and the PostgreSQL container. Data stays in the Docker volume and
// in .data/uploads.
//
//   pnpm demo:stop             # stop the apps and the database
//   pnpm demo:stop --keep-db   # leave PostgreSQL running
//
// Closing a terminal or stopping a background shell often leaves the Node
// processes running (on Windows, always), so this finds them by their command
// line: node, turbo and esbuild processes that run from this checkout, and
// everything they started. Editor tooling (TypeScript and Vue language
// servers) is left alone.

import { execFileSync } from "node:child_process";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const keepDb = process.argv.includes("--keep-db");
const windows = process.platform === "win32";

const norm = (s) => s.replaceAll("\\", "/").toLowerCase();
const inCheckout = norm(root) + "/";
const RUNTIMES = /^(node|turbo|esbuild)(\.exe)?$/i;
const EDITOR_TOOLING = /tsserver|typingsInstaller|language-?server|eslintServer/i;

/** @returns {{ pid: number, ppid: number, name: string, cmd: string }[]} */
function listProcesses() {
  if (windows) {
    const out = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress"],
      { encoding: "utf8", maxBuffer: 64 << 20 },
    );
    return JSON.parse(out).map((p) => ({ pid: p.ProcessId, ppid: p.ParentProcessId, name: p.Name ?? "", cmd: p.CommandLine ?? "" }));
  }
  const out = execFileSync("ps", ["-axo", "pid=,ppid=,comm=,args="], { encoding: "utf8", maxBuffer: 64 << 20 });
  return out
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line))
    .filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), name: basename(m[3]), cmd: m[4] }));
}

function describe(cmd) {
  const c = norm(cmd);
  if (c.includes("/apps/worker/")) return "PDF worker";
  if (c.includes("/apps/plugin-host/")) return "plugin host";
  if (c.includes("storybook")) return "Storybook";
  if (c.includes("playwright")) return "Playwright";
  if (c.includes("nuxt") || c.includes(".output/server")) return "web app";
  if (c.includes("turbo")) return "turbo";
  return "node";
}

function stopProcesses() {
  const all = listProcesses();
  const byPid = new Map(all.map((p) => [p.pid, p]));

  // Never this script, nor the pnpm or shell that started it.
  const mine = new Set();
  for (let p = byPid.get(process.pid); p && !mine.has(p.pid); p = byPid.get(p.ppid)) mine.add(p.pid);

  const roots = all.filter(
    (p) => !mine.has(p.pid) && RUNTIMES.test(p.name) && norm(p.cmd).includes(inCheckout) && !EDITOR_TOOLING.test(p.cmd),
  );
  if (!roots.length) {
    console.log("No demo processes were running.");
    return;
  }

  // Each root and everything below it (the worker's Chrome has no path of ours
  // in its command line).
  const doomed = new Set(roots.map((p) => p.pid));
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of all) {
      if (!doomed.has(p.pid) && doomed.has(p.ppid) && !mine.has(p.pid)) {
        doomed.add(p.pid);
        grew = true;
      }
    }
  }

  const topmost = roots.filter((p) => !doomed.has(p.ppid));
  for (const p of topmost) console.log(`Stopping ${describe(p.cmd)} (pid ${p.pid})`);

  if (windows) {
    for (const p of topmost) {
      try {
        execFileSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" });
      } catch {
        // Already gone.
      }
    }
  } else {
    for (const pid of doomed) {
      try {
        process.kill(pid, "SIGTERM");
      } catch {
        // Already gone.
      }
    }
    // Give them a moment to shut down cleanly, then force the rest.
    execFileSync("sleep", ["3"]);
    for (const pid of doomed) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        // Stopped.
      }
    }
  }
  console.log(`Stopped ${doomed.size} process${doomed.size === 1 ? "" : "es"}.`);
}

function stopDatabase() {
  if (keepDb) {
    console.log("PostgreSQL left running (--keep-db).");
    return;
  }
  try {
    execFileSync("docker", ["compose", "stop", "postgres"], { cwd: root, stdio: "inherit" });
    console.log("PostgreSQL stopped. Its data stays in the Docker volume; `pnpm db:up` starts it again.");
  } catch {
    console.log("Couldn't stop PostgreSQL with docker compose. Is Docker running? `docker compose stop postgres` stops it by hand.");
  }
}

stopProcesses();
stopDatabase();
