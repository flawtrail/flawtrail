import { EVIDENCE_FILES, LIGHT_WIDTH, isOtherFile, type DocNode, type FileShape, type FindingField, type NarrativeField } from "@flawtrail/core";
import type { Party } from "./parties";

// The finding as GET /api/findings/:id returns it (server/utils/findings.ts
// serializeFinding). The team sees everything; system owners and fixers get
// the released view, where the QA state, source and internal evidence are gone.

/** What the form for new evidence asks for: a file becomes a picture or a document when it is uploaded. */
export type EvidenceForm = "http" | "text" | "note" | "file";

export interface FindingEvidence {
  id: string;
  kind: "image" | "http" | "text" | "note" | "file";
  caption: string;
  assetId: string | null;
  /** Of a picture, so that the page keeps room for it. */
  width: number | null;
  height: number | null;
  /** What was uploaded for it. */
  file: { name: string; size: number; shape: FileShape } | null;
  request: string;
  response: string;
  body: string;
  internal: boolean;
  /** The agent that added it to a finding of somebody else. */
  from: string | null;
  retestId: string | null;
  createdAt: string | null;
}

export interface FindingRetest {
  id: string;
  result: "pending" | "passed" | "failed" | "cancelled";
  requestNote: string;
  requestedAt: string | null;
  requestedBy: { id: string; name: string } | null;
  resultNote: string;
  tester: { id: string; name: string } | null;
  performedAt: string | null;
}

export interface FindingAccessFlags {
  view: "full" | "released";
  canEdit: boolean;
  canReview: boolean;
  canRemediate: boolean;
  canAcceptRisk: boolean;
  canRetest: boolean;
  canSeeInternal: boolean;
  canComment: boolean;
  transitions: { to: string; label: string }[];
}

/** The last change by an agent, app or API key, while nobody has released the finding. */
export interface AgentChange {
  version: number;
  /** The version to compare with, to see what changed. */
  since: number;
  by: string;
  /** The app or API key, when it was done in somebody's name. */
  via: string;
  at: string;
}

export interface FindingNeighbour {
  id: string;
  ref: string | null;
  title: string;
}

export interface FindingDetail {
  id: string;
  number: number | null;
  ref: string | null;
  fullRef: string | null;
  engagement: { id: string; code: string; title: string; status: string; label: string; language: string; /** Who it is for; null: the organisation itself. Only the team is told. */ customerId: string | null };
  /** False when the engagement is kept away from plugins. */
  plugins: boolean;
  system: { id: string; key: string; name: string; criticality: string; owners: Party[] } | null;
  title: string;
  severity: string;
  cvss: { vector: string; score: number; version: string } | null;
  cwe: string;
  cweName: string;
  owasp: string;
  owaspName: string;
  affected: string[];
  references: string[];
  tags: string[];
  fields: Record<string, unknown>;
  /** What can be filled in on it: the organisation's own fields, and what the theme of the report asks for. */
  fieldDefs: FindingField[];
  /** The name of that theme. Only the team is told. */
  theme: string;
  description: DocNode | null;
  impact: DocNode | null;
  steps: DocNode | null;
  recommendation: DocNode | null;
  releasedAt: string | null;
  status: string | null;
  dueAt: string | null;
  overdue: boolean;
  /** Who was asked to fix it, the first who was asked first. */
  fixers: Party[];
  ticket: string;
  riskReason: string;
  riskUntil: string | null;
  resolvedAt: string | null;
  statusChangedAt: string | null;
  lastEditedAt: string | null;
  createdAt: string | null;
  evidence: FindingEvidence[];
  retests: FindingRetest[];
  access: FindingAccessFlags;
  state: string | null;
  source: string | null;
  sourceDetail: string;
  assignee: { id: string; name: string } | null;
  createdBy: { id: string; name: string; kind: string } | null;
  duplicateOf: { id: string; ref: string | null; title: string } | null;
  /** The attack paths it is a step of. Empty for system owners. */
  attackPaths: { id: string; title: string; severity: string; step: number; of: number }[];
  templateId: string | null;
  prev: FindingNeighbour | null;
  next: FindingNeighbour | null;
  changedByAgent: AgentChange | null;
  presence: { id: string; name: string }[];
}

export type FindingPatch = Partial<{
  title: string;
  severity: string;
  cvssVector: string;
  cwe: string;
  owasp: string;
  affected: string[];
  references: string[];
  tags: string[];
  systemId: string | null;
  assigneeId: string | null;
  fields: Record<string, unknown>;
}>;

export interface ThreadComment {
  id: string;
  body: string;
  author: { id: string; name: string; kind: string };
  /** Who wrote it elsewhere, when a plugin brought it here. */
  from: string;
  /** What it answers, when that isn't the one before it in its thread. */
  answersId: string | null;
  /** It answers something this reader can't see. */
  answersInternal: boolean;
  createdAt: string;
  editedAt: string | null;
  /** It was internal until then. Only the team is told. */
  sharedAt: string | null;
  mine: boolean;
}

export interface FindingThread {
  id: string;
  findingId: string | null;
  field: string;
  quote: string;
  visibility: "internal" | "shared";
  resolved: boolean;
  resolvedAt: string | null;
  canResolve: boolean;
  outside: boolean;
  createdAt: string;
  createdBy: { id: string; name: string; kind: string };
  comments: ThreadComment[];
}

export interface ActivityItem {
  id: string;
  action: string;
  label: string;
  icon: string;
  group: string;
  createdAt: string;
  actor: { id: string; name: string; kind: string } | null;
  viaToken: boolean;
  /** The connected app that a person did it with. */
  app: string | null;
  finding: { id: string; ref: string | null; title: string } | null;
  metadata: Record<string, unknown> | null;
}

/** Where a new thread starts from: a passage of one narrative field, or nothing. */
export interface ThreadDraft {
  field: NarrativeField | "";
  quote: string;
}

export const findingAssetUrl = (id: string) => `/api/assets/${encodeURIComponent(id)}`;
/** A picture to look at: the light copy of a large one, or the original when there is none. Only for what stays on the screen. */
export const lightAssetUrl = (id: string) => `${findingAssetUrl(id)}?w=${LIGHT_WIDTH}`;

export const NO_UPLOADS = "Files can't be uploaded in the demo.";

/** What a file is about, from its name: customer-portal_sign-in.png. */
export const captionFrom = (fileName: string): string => fileName.replace(/\.[a-z0-9]+$/i, "").replace(/[-_]+/g, " ").slice(0, 120);
/** What a chosen file becomes as evidence, or null when it can't be any. Its content is looked at when it is uploaded. */
export const evidenceKind = (file: File): "image" | "file" | null => (/^image\/(png|jpeg|gif|webp)$/.test(file.type) ? "image" : file.type === "application/pdf" || isOtherFile(file.name) ? "file" : null);
export const notEvidence = (name: string) => `${name} can't be evidence. That can be ${EVIDENCE_FILES}.`;

/** Upload a file as finding evidence. Throws an Error with a readable message. */
export async function uploadEvidence(file: File): Promise<{ id: string; url: string; mime: string; width: number | null; height: number | null; name: string }> {
  const form = new FormData();
  form.append("file", file);
  form.append("kind", "evidence");
  return $fetch<{ id: string; url: string; mime: string; width: number | null; height: number | null; name: string }>("/api/assets", { method: "POST", body: form }).catch((e) => {
    throw new Error(errorMessage(e, "The upload failed."));
  });
}

/** Delete an upload that was never attached to anything. */
export function discardUpload(id: string) {
  void $fetch(`/api/assets/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => undefined);
}

/** A choice in FindingSearchPicker. */
export interface PickerItem {
  value: string;
  label: string;
  hint?: string;
  icon?: string;
  mono?: boolean;
}

/** A finding of another engagement about the same thing (server/utils/similar.ts). */
export interface SimilarFinding {
  id: string;
  ref: string;
  title: string;
  severity: string;
  status: string | null;
  engagement: { id: string; code: string; title: string };
  system: { id: string; name: string } | null;
  sameSystem: boolean;
  /** Whose it is, when that is another customer. */
  customer: string | null;
  /** What it is written in, when that is another language. */
  language: string | null;
  date: string;
  fixedAt: string | null;
  /** What of its text can be used again. */
  parts: NarrativeField[];
}
