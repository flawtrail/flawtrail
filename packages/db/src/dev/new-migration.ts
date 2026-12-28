// `pnpm db:migration --name what-it-does`: writes the SQL for what changed in
// prisma/schema.prisma since the last migration. Read it before anybody runs it.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseArgs } from "node:util";
import { loadEnv, run } from "../setup/cli";
import { SetupError } from "../setup/error";
import { folder, migrations } from "../setup/migration-files";
import { makeContract } from "./prisma";

loadEnv();

await run(async () => {
  const { values } = parseArgs({ options: { name: { type: "string" } } });
  const name = values.name?.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (!name) throw new SetupError("Say what it does: pnpm db:migration --name what-it-does");
  const made = makeContract();
  if (made.code) throw new SetupError(made.output);
  // Only now: it reads what was just made.
  const { planFor, withFreshDatabase } = await import("./schema");
  const plan = await withFreshDatabase("_migration", planFor);
  if (!plan.statements.length) return console.log("The migrations already make what the schema says. Nothing was written.");

  // They run in the order of their names, so it has to come after the last one, whatever the clock says.
  const now = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const last = migrations().at(-1)?.slice(0, 14) ?? "";
  const dir = join(folder(), `${now > last ? now : BigInt(last) + 1n}_${name}`);
  mkdirSync(dir);
  writeFileSync(join(dir, "migration.sql"), `BEGIN;\n\n${plan.statements.map((s) => `${s};\n`).join("\n")}\nCOMMIT;\n`);

  console.log(`Wrote ${relative(process.cwd(), join(dir, "migration.sql"))}. Read it, then run pnpm db:setup.`);
  if (plan.lost.length) console.log(`\nIt loses what is in these. If one only got another name, write ALTER TABLE … RENAME instead:\n${plan.lost.map((l) => `  ${l}`).join("\n")}`);
  if (plan.filled.length) console.log(`\nRows that are there already get something made up in these. Is it right?\n${plan.filled.map((f) => `  ${f.field}: ${f.value}`).join("\n")}`);
});
