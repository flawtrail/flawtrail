// `pnpm demo:reset`: a demo starts over now, not only at night. For when somebody
// wrote something there that shouldn't stay.
import { getPrisma } from "../client";
import { startOver } from "../demo";
import { demoOn, demoState } from "../demo/state";
import { loadEnv, run } from "./cli";
import { SetupError } from "./error";

loadEnv();
const prisma = getPrisma();

await run(prisma, async () => {
  if (!demoOn() || (await demoState(prisma)) === "none") throw new SetupError("This isn't a demo, so nothing was changed.");
  console.log((await startOver(prisma, new Date())) ? "The demo has started over." : "The demo is starting over already.");
});
