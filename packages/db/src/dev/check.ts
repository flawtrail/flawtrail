// `pnpm db:check`: whether the database in .env is what prisma/schema.prisma says.
import { directUrl } from "../client";
import { loadEnv, run } from "../setup/cli";
import { SetupError } from "../setup/error";
import { differences } from "./schema";

loadEnv();

await run(async () => {
  const found = await differences(directUrl());
  if (found.length) throw new SetupError(`The database isn't what the schema says:\n${found.map((f) => `  ${f}`).join("\n")}\n\nIf you changed the schema: pnpm db:migration --name what-it-does, then pnpm db:setup.`);
  console.log("The database is what the schema says.");
});
