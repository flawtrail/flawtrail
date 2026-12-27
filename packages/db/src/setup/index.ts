// `pnpm db:setup`: gets the database ready for this version of Flawtrail. Run it
// once on a new installation and again after every update. It adds what is
// missing and never changes what people have made.
import { getPrisma } from "../client";
import { commandLine } from "../command";
import { endDemo, setUpDemo } from "../demo";
import { demoOn } from "../demo/state";
import { filesToMove } from "../files/move";
import { loadEnv, run } from "./cli";
import { install } from "./install";
import { migrate } from "./migrate";
import { boxed } from "./password";
import { markShippedThemes } from "./themes";

loadEnv();
const prisma = getPrisma();

await run(prisma, async () => {
  await migrate();
  if (demoOn()) return setUpDemo(prisma);
  if (process.env.DEMO?.trim() && process.env.DEMO.trim() !== "false") console.warn("\nDEMO is set, but only DEMO=true makes a demo. This is an ordinary installation.");
  if (await endDemo(prisma)) {
    console.log(`\nThis was a demo and no longer is: visitors can't come in any more. The example data is still there. To sign in, make somebody a password: ${commandLine("admin:password name@example.com --turn-on-passwords")}`);
  }
  const admin = await install(prisma);
  const marked = await markShippedThemes(prisma);
  if (marked) console.log(`\n${marked === 1 ? "A report theme" : `${marked} report themes`} that came with Flawtrail can get new versions from now on. Nothing in them changed.`);
  // The app says itself what is wrong with its storage. It is no reason to stop here.
  if (await filesToMove().catch(() => false)) console.log(`\nThere are still files in the uploads folder that belong in the bucket. To move them: ${commandLine("files:move")}`);
  if (!admin) return;
  console.log(
    `\n${boxed([
      "Flawtrail is ready. Sign in as the first administrator:",
      "",
      `Email     ${admin.email}`,
      `Password  ${admin.password}`,
      "",
      "The password is shown only here and works until you choose your own,",
      "which is the first thing Flawtrail asks for. Lost it? Run:",
      commandLine("admin:password"),
    ])}\n`,
  );
});
