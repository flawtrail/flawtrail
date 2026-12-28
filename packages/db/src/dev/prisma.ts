// Prisma's command line tool, without what it sends home: `node src/dev/prisma.ts contract emit`.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const root = join(import.meta.dirname, "../..");
const require = createRequire(import.meta.url);
const cli = join(dirname(require.resolve("prisma/package.json")), (require("prisma/package.json") as { bin: { prisma: string } }).bin.prisma);

/** `quiet` keeps what it says, for when something is wrong. */
export function prisma(args: string[], quiet: boolean): { code: number; output: string } {
  const run = spawnSync(process.execPath, [cli, ...args], { cwd: root, stdio: quiet ? "pipe" : "inherit", encoding: "utf8", env: { ...process.env, PRISMA_DISABLE_TELEMETRY: "1", DO_NOT_TRACK: "1" } });
  return { code: run.status ?? 1, output: `${run.stdout ?? ""}${run.stderr ?? ""}${run.error?.message ?? ""}` };
}
/** Makes src/generated from prisma/schema.prisma. Needs no database. */
export const makeContract = () => prisma(["contract", "emit"], true);

if (process.argv[1] === import.meta.filename) {
  const args = process.argv.slice(2);
  const { code, output } = args.length ? prisma(args, false) : makeContract();
  if (code) console.error(output);
  process.exitCode = code;
}
