import { build, type DocNode } from "@flawtrail/core";
import type { EvidenceSpec, Who } from "./engagements";

// The shared inbox: what people and agents found without knowing where it
// belongs. One can be placed from its address, one has a system but no open
// engagement, and one nobody knows. Days are relative to the seed run.

const { code, doc, p } = build;

export interface InboxSpec {
  title: string;
  severity: string;
  cvss?: string;
  cwe?: string;
  affected: string[];
  hint?: string;
  description: DocNode;
  steps?: DocNode;
  recommendation?: DocNode;
  evidence?: EvidenceSpec[];
  by: Who;
  /** Sent by an agent, through the API. */
  agent?: boolean;
  created: number;
  decided?: { state: "accepted" | "dismissed"; by: Who; at: number; reason?: string; /** Title of the finding it became. */ finding?: string };
}

export const INBOX: InboxSpec[] = [
  {
    title: "Message broker answers without a password",
    severity: "high",
    cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:L/A:N",
    cwe: "306",
    affected: ["mqtt.meter-api.nordlys.example:1883"],
    hint: "Found in public certificate logs. The topics are named after meters.",
    description: doc(p("The MQTT broker accepts connections without a user name or password. Anyone on the internet can subscribe to every topic and read live messages from the meters.")),
    steps: doc(p("Subscribe to everything for ten seconds:"), code("shell", "mosquitto_sub -h mqtt.meter-api.nordlys.example -t '#' -v -W 10")),
    recommendation: doc(p("Require client certificates, and close port 1883 to the internet.")),
    evidence: [{ kind: "text", caption: "The first messages after connecting", body: "meters/707057500012345679/state {\"online\":true,\"rssi\":-71}\nmeters/707057500012348821/state {\"online\":true,\"rssi\":-64}\nmeters/707057500012350044/state {\"online\":false}" }],
    by: "recon",
    agent: true,
    created: -0.3,
  },
  {
    title: "Invoice PDFs open for anyone with the link",
    severity: "medium",
    cwe: "639",
    affected: ["https://minside.nordlys.example/invoices/2026-118204.pdf"],
    hint: "Noticed it on my own invoice, not during a test.",
    description: doc(p("The link to an invoice works without signing in, and the invoice numbers follow each other. I changed the last digit and got a 200 back. I closed it without reading it.")),
    evidence: [
      {
        kind: "http",
        caption: "No session, still a PDF",
        request: "HEAD /invoices/2026-118204.pdf HTTP/1.1\nHost: minside.nordlys.example",
        response: "HTTP/1.1 200 OK\nContent-Type: application/pdf\nContent-Length: 84211",
      },
    ],
    by: "jonas",
    created: -1.2,
  },
  {
    title: "Unknown server with an outdated file transfer service",
    severity: "critical",
    cvss: "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H",
    cwe: "1104",
    affected: ["203.0.113.44:443", "203.0.113.44:22"],
    hint: "In the address range, but not in DNS. The certificate only says \"localhost\".",
    description: doc(p("The sign-in page names a version of the file transfer service that went out of support three years ago. I did not try to exploit it. I found no name or owner for the server.")),
    recommendation: doc(p("Find out who runs the server. Take it offline until it is updated.")),
    by: "recon",
    agent: true,
    created: -2.1,
  },
  {
    title: "Refresh token readable in the Android app",
    severity: "medium",
    cwe: "922",
    affected: ["no.nordlys.app 5.8.0 (Android)"],
    hint: "Seen on my own phone. Is the app part of a test now?",
    description: doc(p("The app keeps the refresh token in plain text in its shared preferences.")),
    by: "jonas",
    created: -7,
    decided: { state: "accepted", by: "ingrid", at: -6, finding: "Refresh token stored unencrypted on Android" },
  },
  {
    title: "Directory listing on docs-old.nordlys.example",
    severity: "low",
    affected: ["https://docs-old.nordlys.example/files/"],
    description: doc(p("The web server lists the files in /files/. They look like public user guides.")),
    by: "fuzzer",
    agent: true,
    created: -9,
    decided: { state: "dismissed", by: "ingrid", at: -8, reason: "These guides are public on purpose, and the server is switched off at the end of the month." },
  },
];
