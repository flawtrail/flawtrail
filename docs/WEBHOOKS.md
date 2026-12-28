# Webhooks

A webhook sends a short signed request to an address you choose whenever
something happens in Flawtrail: a chat channel hears that a report was
delivered, a ticket system that a finding was released, a SIEM about every
change. Set them up under **Settings → Webhooks** (needs the permission to
manage organisation settings). The worker sends them, so it has to be running.

## The request

`POST` with a JSON body and these headers:

| Header | Value |
|---|---|
| `X-Flawtrail-Event` | The event, such as `released_finding` |
| `X-Flawtrail-Delivery` | The delivery's id. The same on every attempt and when someone sends it again. |
| `X-Flawtrail-Timestamp` | When this attempt was made, in Unix seconds |
| `X-Flawtrail-Signature` | `v1=` and the signature in hex |

```json
{
  "version": 1,
  "id": "5f0c6c1e-2f0b-4a55-9a0e-5a5f0e5b8f0d",
  "event": "changed_remediation",
  "time": "2026-12-01T10:00:00.000Z",
  "organisation": "Nordlys Energi",
  "actor": { "id": "cm…", "name": "Maria Haugen", "kind": "human" },
  "subject": { "type": "finding", "id": "cm…" },
  "engagement": { "id": "cm…", "code": "PT-26-011", "title": "Customer portal", "url": "https://flawtrail.example.com/engagements/cm…" },
  "finding": { "id": "cm…", "ref": "PT-26-011-F07", "url": "https://flawtrail.example.com/findings/cm…" },
  "system": { "id": "cm…", "key": "PORTAL", "name": "Customer portal", "url": "https://flawtrail.example.com/systems/cm…" },
  "details": { "from": "open", "to": "in_progress" }
}
```

- `actor` is `null` for what Flawtrail does by itself, such as a risk acceptance
  running out, and when somebody without an account uses a link to a report
  (`opened_report_link`, `report_link_refused`). `kind` is `human` or `agent`.
- `subject` is what the event is about. After a deletion it is all that is
  left, because the record is gone.
- `engagement`, `finding` and `system` are `null` when they don't apply. A
  finding in triage has no `ref` yet.
- A report in the shared inbox (`subject.type` is `inbox`) belongs to no
  engagement, so only `subject` and `actor` are filled in. When it is accepted,
  `created_finding` follows, or `merged_finding` if it was added to another.
- When somebody asks for a test (`asked_for_test`, `planned_test_request`,
  `declined_test_request` and a few more), `subject.type` is `test_request`. `system` is
  filled in when it is about one system, and `engagement` once it is planned. What they
  wrote is never sent.
- `url` is built from `NUXT_PUBLIC_ORIGIN`, and `null` without it. Opening it
  still takes signing in.
- `details` is empty except for `changed_engagement_status`,
  `changed_severity`, `changed_remediation` (`from`, `to`) and
  `delivered_report` (`version`).
- The order of fields isn't fixed, and new fields can appear. `version` goes
  up when a field changes meaning or disappears.

**What is never sent**: a finding's title (it often describes the
vulnerability), its text or evidence, comments, notes, email addresses, IP
addresses, browser details. The engagement's title and the system's name are
sent.

## Events

*Every event* means everything that happens to engagements, tests people ask for, the inbox,
findings, reports, remediation, discussion, systems, customers, themes and the
library, and what agents, plugins and the AI assistant do. Sign-ins and administration (people, roles,
API keys, settings, webhooks) say who has access and when they were here, so
they are sent only by a webhook that names them. So are `logged_activity` and
`changed_log`, because an agent can write in the activity log many times an hour.
Events added in later versions follow the same rule.

The names are the keys in `packages/core/src/activity.ts`; Settings lists
them all. Two are special: `ping` is the test event, and `sent_webhook`
(someone sent a test or sent an event again) can't be chosen, so a webhook
never reports on itself.

## Checking the signature

The signature is HMAC-SHA256 over the timestamp, a full stop and the raw
body, with the whole signing secret (`whsec_…`) as the key. Check it before
parsing the body, and refuse timestamps more than five minutes off, so a
copied request can't be used again later.

Node:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

// headers: lower-case names; body: the raw request body, unparsed
export function fromFlawtrail(headers, body, secret) {
  const timestamp = headers["x-flawtrail-timestamp"] ?? "";
  if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) < 300)) return false;
  const expected = "v1=" + createHmac("sha256", secret)
    .update(timestamp + ".").update(body).digest("hex");
  const given = headers["x-flawtrail-signature"] ?? "";
  return given.length === expected.length
    && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}
```

Python:

```python
import hashlib, hmac, time

# headers: lower-case names; body: the raw request body, as bytes
def from_flawtrail(headers, body, secret):
    timestamp = headers.get("x-flawtrail-timestamp", "")
    if not timestamp.isdigit() or abs(time.time() - int(timestamp)) > 300:
        return False
    signed = timestamp.encode() + b"." + body
    expected = "v1=" + hmac.new(secret.encode(), signed, hashlib.sha256).hexdigest()
    given = headers.get("x-flawtrail-signature", "")
    return hmac.compare_digest(given.encode(), expected.encode())
```

The secret is shown once, when the webhook is created. **New secret**
replaces it at once; what the receiver refuses in the meantime is tried again.

## Answers and retries

Answer with any 2xx status within 10 seconds, and do slow work afterwards.
Flawtrail reads only the status code, never the body, and closes the connection.
Anything else counts as failed: another status, a redirect (never followed),
no answer.

A failed delivery is tried eight times in all, after pauses of 30 seconds, 2,
10 and 30 minutes, then 2, 6 and 12 hours. Then it is marked failed, and
someone can send it again from Settings. A test is tried once. An
address that Flawtrail [refuses](#where-webhooks-may-go) isn't tried again.

- A delivery can arrive twice, when the answer got lost. Skip ids you have
  already handled.
- Deliveries can arrive out of order. Use `time`.
- A webhook that is turned off or deleted sends nothing more, also not what
  was waiting.
- Deliveries are kept for 30 days.

## Where webhooks may go

Only to `https://` addresses on the public internet. Flawtrail refuses private,
loopback, link-local and other internal addresses, also behind a public name:
it looks the host up once per attempt, checks every address, and connects to
exactly those.

An operator can allow internal receivers, such as a chat server or SIEM, with
an environment variable that both the web app and the worker read:

```sh
WEBHOOK_ALLOWED_HOSTS=chat.internal,siem.internal:8443,[fd00::5]:9000
```

Each entry is an exact host, or `host:port` to allow only that port. There
are no wildcards or ranges. A listed host may use `http://`, but then anyone
on the network between can read the events. For a certificate from a private
authority, point `NODE_EXTRA_CA_CERTS` at it for the worker. Proxy variables
such as `HTTPS_PROXY` aren't used.
