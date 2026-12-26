/** Receiver code for checking a signature. Keep docs/WEBHOOKS.md the same (test/webhooks.test.ts checks). */
export const WEBHOOK_EXAMPLES = {
  node: `import { createHmac, timingSafeEqual } from "node:crypto";

// headers: lower-case names; body: the raw request body, unparsed
export function fromFlawtrail(headers, body, secret) {
  const timestamp = headers["x-flawtrail-timestamp"] ?? "";
  if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) < 300)) return false;
  const expected = "v1=" + createHmac("sha256", secret)
    .update(timestamp + ".").update(body).digest("hex");
  const given = headers["x-flawtrail-signature"] ?? "";
  return given.length === expected.length
    && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}`,
  python: `import hashlib, hmac, time

# headers: lower-case names; body: the raw request body, as bytes
def from_flawtrail(headers, body, secret):
    timestamp = headers.get("x-flawtrail-timestamp", "")
    if not timestamp.isdigit() or abs(time.time() - int(timestamp)) > 300:
        return False
    signed = timestamp.encode() + b"." + body
    expected = "v1=" + hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    given = headers.get("x-flawtrail-signature", "")
    return hmac.compare_digest(given.encode(), expected.encode())`,
};
