import { PROOF_TEXT_MAX, isTextFile, maskSecrets, readProof, type Proof } from "@flawtrail/core";

/** Proof in a dialog. Files stay in the browser until it is saved. */
export interface ProofItem extends Omit<Proof, "image"> {
  id: number;
  file: File | null;
  /** image: an object URL. */
  preview: string;
  /** The upload, once it is made, so that saving again after an error reuses it. */
  assetId?: string;
}

let nextId = 0;
/** Output and settings are read into the finding when they are short. Pages and scripts stay files, for whoever wants to run them. */
const READ_IN = /\.(txt|log|json|jsonl|xml|http|req|res|md|csv|ya?ml|nmap|sql|conf|ini)$/i;

/** Pasted or typed text as proof. Throws when it is too long to keep. */
export function proofFromText(text: string, name = ""): ProofItem {
  const p = readProof(text, name);
  if (Math.max(p.request.length, p.response.length, p.body.length) > PROOF_TEXT_MAX) throw new Error(`${name || "That text"} is too long. Use the part that shows the problem, up to ${Math.round(PROOF_TEXT_MAX / 1024)} KB, or add it as a file.`);
  return { ...p, id: nextId++, file: null, preview: "" };
}

/** A dropped, chosen or pasted file as proof. Throws when it can't be evidence. */
export async function proofFromFile(file: File): Promise<ProofItem> {
  const base = { id: nextId++, name: file.name, request: "", response: "", body: "", file, preview: "" };
  const kind = evidenceKind(file);
  if (kind === "image") return { ...base, kind, preview: URL.createObjectURL(file) };
  if (file.type === "application/pdf") return { ...base, kind: "file" };
  const readIn = READ_IN.test(file.name) || (!kind && /^text\/|json|xml/.test(file.type));
  if (readIn && file.size <= PROOF_TEXT_MAX) return proofFromText(await file.text(), file.name);
  if (!kind) throw new Error(notEvidence(file.name));
  // The assistant reads the start of it. The file is kept as it is.
  return { ...base, kind, body: isTextFile(file.name) ? (await file.slice(0, PROOF_TEXT_MAX).text()).slice(0, PROOF_TEXT_MAX) : "" };
}

/** The same proof with its picture marked up. An upload of the picture before is taken back. */
export function withPicture(p: ProofItem, file: File): ProofItem {
  forgetProof([p]);
  if (p.assetId) discardUpload(p.assetId);
  return { ...p, file, name: file.name, preview: URL.createObjectURL(file), assetId: undefined };
}

/** Let go of the previews. */
export function forgetProof(items: ProofItem[]) {
  for (const p of items) if (p.preview) URL.revokeObjectURL(p.preview);
}

/** Proof as evidence to save, with its file uploaded. */
export async function proofToEvidence(p: ProofItem, o: { caption?: string; shortenSecrets: boolean; internal?: boolean }) {
  if (p.file && (p.kind === "image" || p.kind === "file")) p.assetId ??= (await uploadEvidence(p.file)).id;
  const text = (s: string) => (o.shortenSecrets ? maskSecrets(s) : s);
  return { kind: p.kind, caption: (o.caption || p.name).slice(0, 500), request: text(p.request), response: text(p.response), body: p.kind === "file" ? "" : text(p.body), assetId: p.assetId ?? null, internal: !!o.internal };
}

/** One line that tells the item from the others. */
export function proofLabel(p: ProofItem): string {
  if (p.kind === "http") {
    const request = p.request.split("\n")[0]!.replace(/ HTTP\/[\d.]+\s*$/, "");
    const status = /^HTTP\/[\d.]+ (\d{3}.*)$/.exec(p.response.split("\n")[0]!)?.[1];
    return [request, status].filter(Boolean).join(" → ");
  }
  return p.name || p.body.trim().split("\n")[0]!.slice(0, 120) || "Tool output";
}
