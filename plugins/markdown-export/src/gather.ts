import type { EngagementDetail, EvidenceItem, FindingDetail, FindingSummary, Flawtrail, FlawtrailError } from "@flawtrail/plugin-kit";

// Reads everything for an export: one call for every finding and one for its
// evidence. A run may make 2,000 calls and give 60 million characters in 5,000
// files, so in a huge engagement the least severe findings go without evidence.

const MAX_CALLS = 1900;
const MAX_EVIDENCE = 25_000_000;
const MAX_PICTURES = 2500;
/** How many calls wait for an answer at the same time. */
const AT_ONCE = 10;

export interface Finding extends FindingDetail {
  /** Null when it was left out. */
  evidence: EvidenceItem[] | null;
}
export interface Gathered {
  engagement: EngagementDetail;
  /** The most severe first, then by number. */
  findings: Finding[];
  report: Awaited<ReturnType<Flawtrail["report"]["get"]>> | null;
}

const SEVERITIES = ["critical", "high", "medium", "low", "info"];
const numberOf = (f: FindingSummary) => Number(/(\d+)$/.exec(f.ref ?? "")?.[1] ?? Infinity);
const byImportance = (a: FindingSummary, b: FindingSummary) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || numberOf(a) - numberOf(b) || 0;

export async function gather(flawtrail: Flawtrail, engagementId: string, withReport: boolean): Promise<Gathered> {
  const engagement = await flawtrail.engagements.get(engagementId);
  const report = withReport ? await orNull(flawtrail.report.get(engagementId)) : null;

  const list: FindingSummary[] = [];
  for (let after: string | undefined; ; ) {
    const page = await flawtrail.findings.list({ engagementId, limit: 200, after });
    list.push(...page.items);
    if (!page.next) break;
    after = page.next;
  }
  if (list.length > MAX_CALLS) throw new Error(`This engagement has ${list.length} released findings. An export can hold ${MAX_CALLS}.`);
  list.sort(byImportance);

  const details = await inBatches(list, (f) => orNull(flawtrail.findings.get(f.id)));
  let calls = MAX_CALLS - list.length;
  let size = 0;
  let pictures = 0;
  const evidence = await inBatches(list, async (f) => {
    if (!flawtrail.settings.evidence || size > MAX_EVIDENCE || pictures > MAX_PICTURES || calls-- <= 0) return null;
    const items = await orNull(flawtrail.evidence.list(f.id));
    for (const e of items ?? []) {
      size += e.request.length + e.response.length + e.text.length;
      if (e.fileName) pictures++;
    }
    return items;
  });
  return { engagement, report, findings: details.flatMap((f, i) => (f ? [{ ...f, evidence: evidence[i]! }] : [])) };
}

async function inBatches<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += AT_ONCE) out.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(work))));
  return out;
}

/** Null for what isn't there: a report that isn't delivered, a finding that was deleted a moment ago. */
async function orNull<T>(call: Promise<T>): Promise<T | null> {
  try {
    return await call;
  } catch (e) {
    if ((e as FlawtrailError).code === "not_found") return null;
    throw e;
  }
}
