// `pnpm db:seed`: example data for an empty installation (seed/examples.ts).
// It sets up the database first, so it is all that trying Flawtrail out needs. An
// installation that is in use is left as it is.
import { db } from "./client";
import { hashPassword } from "./password";
import { count } from "./query";
import { addExamples } from "./seed/examples";
import { loadEnv, run } from "./setup/cli";
import { SetupError } from "./setup/error";
import { migrate } from "./setup/migrate";
import { boxed, oneTimePassword } from "./setup/password";

loadEnv();

await run(async () => {
  await migrate();
  if ((await count(db.Engagement)) > 0) {
    console.log("Engagements exist: skipped the example organisation.");
    return;
  }
  // One administrator is what `pnpm db:setup` makes. Anyone else is real.
  if ((await count(db.User.where({ kind: "human" }))) > 1 || (await count(db.System)) || (await count(db.Vendor))) {
    throw new SetupError("This installation is in use, so the example data was not added. It belongs in an empty one.");
  }
  const chosen = process.env.SEED_ADMIN_PASSWORD;
  if (chosen && chosen.length < 10) throw new SetupError("SEED_ADMIN_PASSWORD needs 10 characters or more.");
  const password = chosen || oneTimePassword();
  const made = await addExamples(db, {
    passwordHash: await hashPassword(password),
    // To see how it works with thousands of assets.
    hosts: Number(process.env.SEED_INVENTORY_HOSTS) || undefined,
  });
  console.log(`Seeded ${made.engagements} engagements, ${made.systems} systems, ${made.people} people and ${made.events} activity events.`);
  console.log(
    `\n${boxed([
      `Everyone in the example organisation signs in with ${chosen ? "SEED_ADMIN_PASSWORD from .env." : "this password:"}`,
      ...(chosen ? [] : ["", password, "", "It is shown only here."]),
      ...(made.existing ? [`${made.admin} keeps the password it has.`] : [`The administrator is ${made.admin}. The others are listed in docs/DEMO.md.`]),
      "Many people share it, so don't do real work in this installation.",
    ])}\n`,
  );
});
