import { bounty } from "../../shared/src/bounty.ts";
import { connect } from "./hackerone.ts";

export default bounty(connect, {
  // HackerOne signs only the body, so nothing says how old a message is. That
  // is why the plugin takes no more from it than a number.
  isSigned: ({ headers, body }, flawtrail) => flawtrail.secrets.verify("hookSecret", body, headers["x-h1-signature"] ?? ""),
  idIn(message) {
    const { id } = (message as { data?: { report?: { id?: unknown } } } | null)?.data?.report ?? {};
    return /^\d{1,20}$/.test(String(id)) ? String(id) : null;
  },
});
