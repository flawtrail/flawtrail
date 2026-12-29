// Stands in for the theme kit: what it does is in its first argument.
import { spawn } from "node:child_process";

const [what, ...args] = process.argv.slice(2);
const say = (json) => process.stdout.write(`${JSON.stringify(json)}\n`);

if (what === "echo") say({ args, chrome: process.env.CHROME_PATH ?? null });
if (what === "fail") say({ error: "This isn't a theme." }), (process.exitCode = 2);
if (what === "crash") throw new Error("Out of luck");
if (what === "progress") {
  for (const n of [1, 2]) process.stderr.write(`${n} of 2: ${n}-en, 9 pages\n`);
  say({ done: true });
}
if (what === "dev" || what === "long") {
  // The browser that the kit would have started.
  const browser = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  const url = `http://127.0.0.1:1/?key=${process.pid}-${browser.pid}`;
  if (what === "dev") say({ url });
  else process.stderr.write(`1 of 9: ${process.pid}-${browser.pid}\n`);
  const alive = setInterval(() => {}, 1000);
  process.once("SIGTERM", () => {
    browser.kill();
    clearInterval(alive);
  });
}
