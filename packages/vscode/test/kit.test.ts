import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, it, vi } from "vitest";
import { Kit, KitError, Stopped } from "../src/kit";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const starter = at("../src/start-kit.mjs");
const kit = new Kit(starter, at("fake-kit.mjs"), () => ({ CHROME_PATH: "/opt/chrome" }));
afterEach(() => kit.dispose());

const isThere = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
const pidsIn = (text: string) => /(\d+)-(\d+)$/.exec(text)!.slice(1).map(Number);
const gone = (pids: number[]) => vi.waitFor(() => expect(pids.filter(isThere)).toEqual([]), { timeout: 8000, interval: 50 });

it("gives each argument as it is, and the browser somebody chose", async () => {
  const folder = 'C:/Mine og dine/blåbær & "sau" $(whoami)';
  expect(await kit.run(["echo", folder])).toEqual({ args: [folder, "--json"], chrome: "/opt/chrome" });
});

it("says what the kit says is wrong", async () => {
  await expect(kit.run(["fail"])).rejects.toEqual(new KitError("This isn't a theme."));
  await expect(kit.run(["crash"])).rejects.toThrow(/Out of luck/);
});

it("tells how far it is", async () => {
  const lines: string[] = [];
  expect(await kit.run(["progress"], { told: (line) => lines.push(line) })).toEqual({ done: true });
  expect(lines).toEqual(["1 of 2: 1-en, 9 pages", "2 of 2: 2-en, 9 pages"]);
});

it("stops one that somebody has had enough of, with its browser", async () => {
  const stop = new AbortController();
  let pids: number[] = [];
  const running = kit.run(["long"], { signal: stop.signal, told: (line) => ((pids = pidsIn(line)), stop.abort()) });
  await expect(running).rejects.toBeInstanceOf(Stopped);
  await gone(pids);
});

it("shows a theme until it is stopped, and leaves nothing", async () => {
  const one = await kit.dev("a theme");
  const pids = pidsIn(one.url);
  expect(pids.every(isThere)).toBe(true);
  await one.stop();
  expect(await one.ended).toBeUndefined();
  await gone(pids);
});

it("leaves nothing when it is stopped before it has started, or when everything ends", async () => {
  const stop = new AbortController();
  const early = kit.dev("a theme", stop.signal);
  stop.abort();
  await expect(early).rejects.toBeInstanceOf(Stopped);

  const two = await Promise.all([kit.dev("one"), kit.dev("two")]);
  await kit.dispose();
  await gone(two.flatMap(({ url }) => pidsIn(url)));
});

it("ends with the program that started it, also when that is killed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "flawtrail-vscode-"));
  try {
    const parent = join(dir, "parent.mjs");
    writeFileSync(parent, `import { spawn } from "node:child_process";
spawn(process.execPath, ${JSON.stringify([starter, at("fake-kit.mjs"), "dev"])}, { stdio: ["ignore", "inherit", "ignore", "ipc"] });
setInterval(() => {}, 1000);`);
    const child = spawn(process.execPath, [parent], { stdio: ["ignore", "pipe", "ignore"] });
    const { url } = JSON.parse(await new Promise<string>((done) => child.stdout.once("data", (d) => done(String(d))))) as { url: string };
    child.kill("SIGKILL");
    await gone(pidsIn(url));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
