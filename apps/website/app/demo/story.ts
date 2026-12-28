import { markdownToDoc } from "@flawtrail/core";
import type { FindingAccessFlags, FindingDetail, FindingEvidence, FindingRetest } from "~/utils/finding-types";

// The one finding the website follows, from the agent that found it to the fix that
// was tested. The company, the people and the vulnerability are made up.

const DAY = 86_400_000;
/** Tuesday 10 November 2026, half past nine in Oslo. */
const START = Date.parse("2026-11-10T08:30:00Z");
const at = (days: number, hours = 0) => new Date(START + days * DAY + hours * 3_600_000).toISOString();

export type Who = "agent" | "pentester" | "owner" | "consultant" | "ciso";
interface Person {
  who: Who;
  id: string;
  name: string;
  first: string;
  title: string;
  kind: "human" | "agent";
  /** What they do with it, in a word or two. */
  does: string;
  /** What happened before it reached them, and what they see. */
  says: string;
}
const PEOPLE: Person[] = [
  { who: "agent", id: "u-agent", name: "API fuzzing agent", first: "Agent", title: "AI agent", kind: "agent", does: "finds it", says: "Agents and scanners send what they find over an API or MCP. They can only propose: an agent can't release a finding, or read an engagement it isn't on." },
  { who: "pentester", id: "u-aisha", name: "Aisha Rahman", first: "Aisha", title: "pentester", kind: "human", does: "checks it", says: "It waits in triage until a person has looked at it. Accept it, and it gets a number and becomes a draft." },
  { who: "owner", id: "u-erik", name: "Erik Dahl", first: "Erik", title: "owner of the payments API", kind: "human", does: "gets it fixed", says: "Aisha wrote it up, a colleague reviewed it, and it was released with the report. Erik sees the finding and the deadline, not the team's internal notes. Say it's fixed by asking for a retest." },
  { who: "consultant", id: "u-lars", name: "Lars Eriksen", first: "Lars", title: "hired consultant", kind: "human", does: "tests the fix", says: "Lars sees this engagement and no other. The retest is recorded on the finding itself, with proof if there is any." },
  { who: "ciso", id: "u-ole", name: "Ole Strand", first: "Ole", title: "CISO", kind: "human", does: "sees it closed", says: "Nobody had to update a spreadsheet for this. The numbers come from the findings." },
];
export const person = (who: Who) => PEOPLE.find((p) => p.who === who)!;

const PAYMENT = "4f1c2b7e-9d0a-4c55-8f0e-2b8a1c3d9e11";
const REQUEST = `POST /v2/payments/${PAYMENT}/refunds HTTP/1.1
Host: pay-api-test.nordlys.example
Authorization: Bearer mk_test_A_7Qh…
Content-Type: application/json

{"amount":100,"currency":"NOK"}`;
const evidence = (e: Partial<FindingEvidence> & { id: string }): FindingEvidence => ({ kind: "http", caption: "", assetId: null, width: null, height: null, file: null, request: "", response: "", body: "", internal: false, retestId: null, createdAt: at(0), from: null, ...e });

const TITLE = "Any merchant can refund another merchant's payments";
const WORDS = {
  description: "The refund endpoint checks that the API key is valid, but not that the payment belongs to the merchant the key was issued to. Payment ids are UUIDs, but they are in the receipt link every customer gets by email.",
  impact: "A merchant, or anyone who has stolen a merchant's API key, can refund other merchants' payments to a card of their choosing. Refunds are settled within two days and are hard to reverse.",
  recommendation: "- Load the payment through the merchant the API key belongs to, and reject the request when it isn't theirs.\n- Apply the same check to captures and cancellations, which share the code.",
};
const TEXT = { description: markdownToDoc(WORDS.description), impact: markdownToDoc(WORDS.impact), recommendation: markdownToDoc(WORDS.recommendation) };
const FACTS = {
  title: TITLE,
  severity: "critical",
  cvss: { vector: "CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:C/C:H/I:H/A:N", score: 9.6, version: "3.1" },
  cwe: "639",
  cweName: "Authorization Bypass Through User-Controlled Key",
  owasp: "API1:2023",
  owaspName: "Broken Object Level Authorization",
  affected: ["POST /v2/payments/{paymentId}/refunds"],
  references: [] as string[],
  system: { id: "s-pay", key: "PAY", name: "Payments API" },
};
const PROOF = evidence({
  id: "e-1",
  caption: "Merchant A refunds merchant B's payment",
  request: REQUEST,
  response: `HTTP/1.1 201 Created
Content-Type: application/json

{
  "refundId": "rf_01JF4K2C8M",
  "merchantId": "m_B_test",
  "amount": 100,
  "status": "accepted"
}`,
});

/** The same finding from two lines and the proof, as the assistant writes it. */
export const DRAFTED = {
  said: "Refund endpoint never checks whose payment it is. With merchant A's key I refunded merchant B's payment.",
  proof: [
    { kind: "http" as const, label: `POST /v2/payments/${PAYMENT}/refunds` },
    { kind: "image" as const, label: "receipt-with-payment-id.png" },
  ],
  title: TITLE,
  severity: "critical" as const,
  cvss: FACTS.cvss,
  weakness: `CWE-${FACTS.cwe} ${FACTS.cweName}`,
  affected: FACTS.affected[0]!,
  parts: [
    { title: "Description", text: [WORDS.description] },
    { title: "Impact", text: [WORDS.impact] },
    { title: "Recommendation", text: WORDS.recommendation.split("\n").map((l) => l.slice(2)), list: true },
  ],
  check: "The proof is from the test environment. Does it work the same way in production?",
};

/** What the agent sends to the MCP tool submit_finding, shortened. */
export const SUBMITTED_SHORT = { title: TITLE, severity: "critical", affected: FACTS.affected[0]!, evidence: "request and response" };

const NOTHING: FindingAccessFlags = { view: "released", canEdit: false, canReview: false, canRemediate: false, canAcceptRisk: false, canRetest: false, canSeeInternal: false, canComment: false, transitions: [] };
const ACCESS: Partial<Record<Who, FindingAccessFlags>> = {
  owner: { ...NOTHING, canRemediate: true, canAcceptRisk: true },
  consultant: { ...NOTHING, view: "full", canRetest: true, canSeeInternal: true },
};

const PASSED = "Tried it again with both test merchants. The other merchant's payment now gives 404, for refunds, captures and cancellations.";
const retest = (note: string): FindingRetest => ({ id: "r-1", result: "pending", requestNote: note, requestedAt: at(8), requestedBy: { id: "u-erik", name: "Erik Dahl" }, resultNote: "", tester: null, performedAt: null });
const NOTE = "Refunds now look up the payment through the merchant of the API key. Captures and cancellations too. Release 4.12, in the test environment.";

/** The finding as it is when it reaches them. */
export function findingFor(who: Who): FindingDetail {
  const closed = who === "ciso";
  const later = who === "consultant" || closed;
  const { id, name } = person("consultant");
  return {
    id: "f-1",
    number: 1,
    ref: "F-01",
    fullRef: "PT-26-014-F01",
    engagement: { id: "e-1", code: "PT-26-014", title: "Payments API", status: "delivered", label: "confidential", language: "en", customerId: null },
    plugins: false,
    ...FACTS,
    system: { ...FACTS.system, criticality: "critical", owners: [] },
    ...TEXT,
    steps: null,
    tags: [],
    fields: {},
    fieldDefs: [],
    theme: "",
    releasedAt: at(3),
    status: closed ? "resolved" : later ? "ready_for_retest" : "in_progress",
    dueAt: at(10),
    overdue: false,
    fixers: [{ kind: "person", id: "u-tor", name: "Tor Bakken" }],
    ticket: "PAY-2291",
    riskReason: "",
    riskUntil: null,
    resolvedAt: closed ? at(8, 3) : null,
    statusChangedAt: closed ? at(8, 3) : later ? at(8) : at(6),
    lastEditedAt: at(2),
    createdAt: at(0),
    evidence: [PROOF],
    retests: closed ? [{ ...retest(NOTE), result: "passed", resultNote: PASSED, tester: { id, name }, performedAt: at(8, 3) }] : later ? [retest(NOTE)] : [],
    access: ACCESS[who] ?? NOTHING,
    state: "ready",
    source: "agent",
    sourceDetail: "API fuzzing agent",
    assignee: null,
    createdBy: { id: "u-agent", name: "API fuzzing agent", kind: "agent" },
    duplicateOf: null,
    attackPaths: [],
    templateId: null,
    prev: null,
    next: null,
    changedByAgent: null,
    presence: [],
  };
}
