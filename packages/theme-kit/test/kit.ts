import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll } from "vitest";
import { findChrome } from "../src/chrome";

export const inPackage = (path: string): string => fileURLToPath(new URL(`../${path}`, import.meta.url));
export const inRoot = (path: string): string => inPackage(`../../${path}`);
const tsx = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
const start = ["--import", tsx, inPackage("src/cli.ts")];

/** The command, the way it is used. */
export function kit(args: string[], cwd = inPackage("")): { code: number | null; out: string; error: string } {
  const r = spawnSync(process.execPath, [...start, ...args], { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: r.stdout, error: r.stderr };
}
export const kitRunning = (args: string[], input: "ignore" | "pipe" = "ignore"): ChildProcess => spawn(process.execPath, [...start, ...args], { stdio: [input, "pipe", "pipe"] });

/** The page of `dev`, and the program to end. */
export async function devPage(args: string[]): Promise<{ url: string; running: ChildProcess }> {
  const running = kitRunning(["dev", ...args, "--port", "0", "--json"]);
  const url = await new Promise<string>((done, failed) => {
    running.stdout!.once("data", (d) => done((JSON.parse(String(d)) as { url: string }).url));
    running.once("exit", (code) => failed(new Error(`It ended with ${code}`)));
  });
  return { url, running };
}

/** An empty folder that is gone when the tests are done. */
export function emptyFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), "theme-kit-"));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Without a browser on somebody's computer the rest is still tested. In CI there has to be one. */
export const hasChrome = ((): boolean => {
  if (process.env.CI) return true;
  try {
    return !!findChrome();
  } catch {
    return false;
  }
})();
