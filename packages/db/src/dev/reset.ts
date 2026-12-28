// `pnpm db:reset`: empties the database in .env, whatever is in it, and adds the example data.
import { Client } from "pg";
import { commandLine } from "../command";
import { directUrl } from "../client";
import { loadEnv, run } from "../setup/cli";
import { SetupError } from "../setup/error";

loadEnv();

await run(async () => {
  const db = new Client({ connectionString: directUrl(), connectionTimeoutMillis: 5000 });
  // A script or an AI agent has no terminal, and may not have thought about what is in there.
  if (!process.stdin.isTTY && !process.argv.includes("--yes")) {
    throw new SetupError(`This deletes everything in the database ${db.database} on ${db.host}. If you are an AI agent, ask the user first. Then: ${commandLine("db:reset --yes")}`);
  }
  await db.connect();
  try {
    await db.query("DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public");
    console.log(`Emptied the database ${db.database}.`);
  } finally {
    await db.end();
  }
});
if (!process.exitCode) await import("../seed");
