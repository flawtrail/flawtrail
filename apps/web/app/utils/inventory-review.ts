// What waits for an answer, in words, and which answers go with it.

/** What somebody chose for a suggestion, as the server takes it. */
export type Answer =
  | { do: "accept" | "keep" | "dismiss" }
  | { do: "correct"; value: unknown }
  | { do: "match"; people: { name: string; user?: string; group?: string }[]; remember: boolean }
  | { do: "network"; spaceId: string }
  | { do: "asset"; assetId: string };
export type Outcome = { id: string; state: "accepted" | "kept" | "corrected" | "dismissed" | "outdated" } | { id: string; error: string; message: string };

export function questionName(q: Question): string {
  switch (q.kind) {
    case "new": return $t("inventory.review.newOne", { type: $t(`inventory.types.${q.report!.type}`).toLocaleLowerCase(appLocale()).replace(/^ip\b/, "IP") });
    case "value": return factName(q.what === "asset_owner" ? "owner" : q.what, q.what === "asset_owner" ? "" : q.label);
    case "service": return $t("inventory.review.port", { port: q.what });
    case "exposure": return $t("inventory.list.exposure");
    case "retire": return $t("inventory.review.gone");
    case "merge": return $t("inventory.review.sameAs", { name: q.other?.key ?? q.what });
    default: return $t("inventory.review.linkedTo", { name: (q.suggested as { to?: { value?: string } } | null)?.to?.value ?? q.what });
  }
}
export function questionWhy(q: Question): string {
  const source = q.source?.name ?? "";
  if (q.reason === "person_unknown") return $t("inventory.review.whys.person_unknown", { count: q.unknown.length || 1, names: new Intl.ListFormat(appLocale()).format(q.unknown) });
  if (q.reason === "incomplete" && q.report) return $t("inventory.review.whys.incomplete", { seen: q.report.seenAs, on: q.report.on });
  return $t(`inventory.review.whys.${q.reason as "conflict"}`, { source });
}
/** Whether there is something here now that a suggestion would change. */
export const hasNow = (q: Question): boolean =>
  q.kind === "value" ? (q.who ? q.who.now.length > 0 : fieldText(q.now) !== "") : q.kind === "service" ? !!q.now : q.kind === "exposure" ? (q.now as { level?: string } | null)?.level !== "unknown" : q.kind === "retire" || q.kind === "merge";

/** The answer to go on with, and the one to leave it. One of each: both to a value that is here, and to one that isn't. */
export const yesTo = (q: Pick<Question, "kind" | "reason">): boolean => q.reason !== "ambiguous" && q.reason !== "person_unknown";
export const noTo = (q: Pick<Question, "kind" | "answers">, now = true): "keep" | "dismiss" => (q.answers.includes("keep") && (now || !q.answers.includes("dismiss")) ? "keep" : "dismiss");

/** Sends answers in parts, so that somebody sees how far it is, and one that takes long doesn't stop them all. */
export async function answerAll(customer: string, items: { id: string; mark: string }[], decision: Answer, progress?: (done: number) => void): Promise<Outcome[]> {
  const PART = 50;
  const out: Outcome[] = [];
  for (let i = 0; i < items.length; i += PART) {
    const { outcomes } = await api<{ outcomes: Outcome[] }>("/api/inventory/review/decide", { method: "POST", quiet: true, body: { customer, items: items.slice(i, i + PART).map(({ id, mark }) => ({ id, mark })), decision } });
    out.push(...outcomes);
    progress?.(Math.min(items.length, i + PART));
  }
  return out;
}
export const refusedText = (o: { error: string; message: string }): string => (o.error === "failed" && o.message ? o.message : o.error === "gone" || o.error === "decided" || o.error === "changed" ? $t(`inventory.review.refused.${o.error}`) : $t("inventory.review.refused.notThis"));
