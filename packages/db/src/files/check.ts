import { randomBytes, randomUUID } from "node:crypto";
import { CheckError } from "../health";
import { AssetError } from "./error";
import { places } from "./places";
import { HEAD_BYTES, seal, unseal } from "./seal";

// The same name every time, so a server that is stopped halfway leaves one tiny
// file at most. Not in a folder of its own: whoever made that would own it.
const PROBE = `check-${randomUUID()}`;
const WRITE_EVERY_MS = 10 * 60_000;
let wroteAt = 0;

/**
 * Whether files can be kept: writes a tiny one, reads it back and deletes it.
 * With a bucket, where every request may cost something, that happens every ten
 * minutes and after a failure; in between it only asks for a file that isn't there.
 */
export async function checkFiles(): Promise<void> {
  try {
    const { main, before } = places();
    const last = wroteAt;
    const write = !before || Date.now() - last >= WRITE_EVERY_MS;
    wroteAt = 0;
    if (write) {
      const data = randomBytes(32);
      await main.write(PROBE, seal(PROBE, data));
      const back = await main.read(PROBE);
      if (!back || !unseal(PROBE, back).equals(data)) throw new CheckError("A file didn't come back as it was saved.");
      await main.remove(PROBE);
    }
    if (await main.head(PROBE, HEAD_BYTES)) throw new CheckError("A file was still there after it was deleted.");
    wroteAt = write ? Date.now() : last;
  } catch (e) {
    throw e instanceof AssetError ? new CheckError(e.message) : e;
  }
}
