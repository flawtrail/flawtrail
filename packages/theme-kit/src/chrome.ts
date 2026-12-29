import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { BROWSER_ARGS } from "@flawtrail/print";
import puppeteer, { type Browser } from "puppeteer-core";
import { Problem } from "./say";

/** Where Chrome, Edge and Chromium are when somebody has installed them the usual way. */
function places(platform: NodeJS.Platform, env: NodeJS.ProcessEnv): string[] {
  if (platform === "win32") {
    const roots = [env.PROGRAMFILES, env["PROGRAMFILES(X86)"], env.LOCALAPPDATA].filter((r) => r !== undefined);
    return ["Google\\Chrome\\Application\\chrome.exe", "Microsoft\\Edge\\Application\\msedge.exe", "Chromium\\Application\\chrome.exe"].flatMap((p) => roots.map((r) => join(r, p)));
  }
  if (platform === "darwin") return ["Google Chrome", "Microsoft Edge", "Chromium"].flatMap((n) => ["/Applications", join(homedir(), "Applications")].map((r) => `${r}/${n}.app/Contents/MacOS/${n}`));
  const names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "microsoft-edge-stable"];
  const folders = [...(env.PATH ?? "").split(delimiter), "/usr/bin", "/snap/bin"].filter(Boolean);
  return names.flatMap((n) => folders.map((f) => join(f, n)));
}

/** The Chrome to draw with. This never downloads one. */
export function findChrome(env: NodeJS.ProcessEnv = process.env, platform = process.platform, exists = existsSync): string {
  const said = env.CHROME_PATH?.trim();
  if (said) {
    if (!exists(said)) throw new Problem(`CHROME_PATH says ${said}, and there is nothing there.`);
    return said;
  }
  const found = places(platform, env).find((p) => exists(p));
  if (!found) throw new Problem("This needs Chrome, Edge or Chromium, and none was found. Install one of them, or set CHROME_PATH to the program if it is somewhere else.");
  return found;
}

let running: Promise<Browser> | undefined;

/** One browser for everything that is made, started when it is first needed. */
export function chrome(): Promise<Browser> {
  running ??= start().then((b) => (b.on("disconnected", () => (running = undefined)), b), (e: unknown) => {
    running = undefined;
    throw e;
  });
  return running;
}

async function start(): Promise<Browser> {
  const executablePath = findChrome();
  // Nothing but this computer can be reached, also when a page finds a way around the rest.
  const args = [...BROWSER_ARGS, "--disable-gpu", "--disable-dev-shm-usage", "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"];
  // Over a pipe, so that it goes when the kit does, also when somebody ends that the hard way.
  const how = { headless: true, executablePath, pipe: true };
  try {
    return await puppeteer.launch({ ...how, args });
  } catch (e) {
    if (!/sandbox/i.test(String(e))) throw new Problem(`${executablePath} didn't start: ${(e as Error).message.split("\n")[0]}`);
    // As root, and on some Linux systems, Chrome can't shut its pages in. A theme has no code that runs, and nothing it loads.
    return puppeteer.launch({ ...how, args: [...args, "--no-sandbox"] });
  }
}

export async function closeChrome(): Promise<void> {
  const b = await running?.catch(() => undefined);
  running = undefined;
  await b?.close().catch(() => undefined);
}
