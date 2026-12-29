import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The pages have to be those of this source, or the tests say something about older ones. */
export default (): void => {
  execFileSync(process.execPath, [fileURLToPath(new URL("../build.mjs", import.meta.url)), "--pages"], { stdio: ["ignore", "ignore", "inherit"] });
};
