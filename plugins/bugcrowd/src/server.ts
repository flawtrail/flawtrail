import { bounty } from "../../shared/src/bounty.ts";
import { connect } from "./bugcrowd.ts";

/** How old a message can be. The schedule brings what comes later than that. */
const OLDEST = 10 * 60_000;

export default bounty(connect, {
  // X-Bugcrowd-Digest: timestamp=…;sha256=…, over the body with the time after it.
  async isSigned({ headers, body }, flawtrail) {
    const [, time = "", signature = ""] = /^timestamp=([^;]{1,40});sha256=([0-9a-f]{64})$/i.exec(headers["x-bugcrowd-digest"] ?? "") ?? [];
    return !!signature && !isOld(time) && (await flawtrail.secrets.verify("hookSecret", body + time, signature));
  },
  idIn(message) {
    const about = (message as { data?: { relationships?: { resource?: { data?: { id?: unknown; type?: unknown } } } } } | null)?.data?.relationships?.resource?.data;
    return about?.type === "submission" && /^[0-9a-f-]{36}$/i.test(String(about.id)) ? String(about.id) : null;
  },
});

/** Bugcrowd doesn't say how it writes the time. One that can't be read isn't held against it: the signature covers it. */
function isOld(time: string): boolean {
  const at = /^\d+(\.\d+)?$/.test(time) ? Number(time) * (Number(time) < 1e11 ? 1000 : 1) : Date.parse(time);
  return Date.now() - at > OLDEST;
}
