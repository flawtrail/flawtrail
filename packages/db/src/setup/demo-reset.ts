// `pnpm demo:reset`: a demo starts over now, not only when it is due. For when somebody
// wrote something there that shouldn't stay.
import { db } from "../client";
import { startOver } from "../demo";
import { demoOn, demoState } from "../demo/state";
import { loadEnv, run } from "./cli";
import { SetupError } from "./error";

loadEnv();

await run(async () => {
  if (!demoOn() || (await demoState(db)) === "none") throw new SetupError("This isn't a demo, so nothing was changed.");
  console.log((await startOver(db, new Date())) ? "The demo has started over." : "The demo is starting over already.");
});
