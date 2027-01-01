import { definePlugin, type Flawtrail, type InventorySource } from "@flawtrail/plugin-kit";
import { changes, differences, prepare, type Baseline, type Counts, type Difference } from "./compare.ts";
import { id, instance, label, page, parentOfService, read, type Entry, type Kind, type Mapping, type Tenant } from "./netbox.ts";

type Config = { site: string; mappings: Mapping[]; version: string };
type PageSet = { key: string; parts: number };
const perPage = 40;
type Summary = Mapping & { counts: Counts; links: number; review: number; rejected: number; problems: number; assets: number; drift: number; changes: number; samples: PageSet; snapshot: PageSet };
type State = {
  enabled: boolean; version: string; job?: string; queued?: boolean; batch?: number; began?: number; ended?: number; problem?: string;
  done: Summary[]; previous: Summary[]; at: number; offset: number; total?: number; staged: PageSet[]; read: number;
};
const kinds: Kind[] = ["devices", "machines", "prefixes", "addresses", "services"];
const idle = (version: string): State => ({ version, enabled: false, previous: [], done: [], at: 0, offset: 0, staged: [], read: 0 });
const problem = (e: unknown) => e instanceof Error ? e.message.slice(0, 300) : "Could not sync with NetBox.";

async function context(f: Flawtrail) {
  const source = await f.inventory.source();
  const site = instance(f);
  const config = await f.storage.get<Config>("config");
  const saved = config?.site === site ? config : { site, version: "", mappings: [] };
  const missing = saved.mappings.some(m => !source.customers.some(c => c.id === m.customer));
  const blocked = source.state !== "active" ? "This source is paused or disconnected." :
    source.hidden ? "Managing this sync requires access to all of its customers." :
    !source.customers.length ? "Grant NetBox access to customers under Assets in the plugin settings." : "";
  const state = await f.storage.get<State>("sync");
  return { site, source, saved, missing, blocked, state: state?.version === saved.version ? state : idle(saved.version) };
}

async function tenants(f: Flawtrail): Promise<Tenant[]> {
  const result: Tenant[] = [];
  for (;;) {
    const p = await page(f, "tenants", result.length);
    for (const r of p.rows) result.push({ id: id(r), name: label(r) });
    if (!p.more) break;
  }
  result.push({ id: 0, name: "No tenant assigned" });
  return result;
}

// Keep each stored value below the plugin store's size limit. A staged read is
// disposable. The last complete baseline remains in use until the new one commits.
async function store(f: Flawtrail, key: string, rows: unknown[], ttl: number) {
  const ref = { key, parts: 0 };
  async function put(items: unknown[]): Promise<void> {
    if (JSON.stringify(items).length > 54000) {
      if (items.length < 2) throw Error("One NetBox record is too large to sync.");
      const mid = Math.floor(items.length / 2);
      await put(items.slice(0, mid));
      await put(items.slice(mid));
    } else await f.storage.set(key + "." + ref.parts++, items, { ttl });
  }
  await put(rows);
  return ref;
}
async function restore<T>(f: Flawtrail, ref: PageSet) {
  const out: T[] = [];
  for (let i = 0; i < ref.parts; i++) {
    const data = await f.storage.get<T[]>(ref.key + "." + i);
    if (!data) return undefined;
    out.push(...data);
  }
  return out;
}
async function release(f: Flawtrail, ref: PageSet) {
  for (let i = 0; i < ref.parts; i++) await f.storage.delete(ref.key + "." + i);
}
const current = async (f: Flawtrail, state: State) => (await f.storage.get<State>("sync"))?.job === state.job;
// A service belongs to a device or VM, not directly to a tenant. Query one
// type at a time and verify the parent even if an older API ignores a filter.
async function serviceBatches(f: Flawtrail, state: State) {
  const batches: string[][] = [];
  for (const ref of state.staged) {
    if (!/\.(devices|machines)\./.test(ref.key)) continue;
    const rows = await restore<Entry>(f, ref);
    if (!rows) throw Error("The partial read expired. Start a new sync.");
    for (let i = 0; i < rows.length; i += 50) batches.push(rows.slice(i, i + 50).map(row => row.key));
  }
  return batches;
}

async function apply(f: Flawtrail, state: State, m: Mapping, source: InventorySource): Promise<Summary> {
  const entries: Entry[] = [];
  for (const ref of state.staged) {
    const rows = await restore<Entry>(f, ref);
    if (!rows) throw Error("The partial read expired. Start a new sync.");
    entries.push(...rows);
  }
  const site = instance(f);
  const prefix = f.sha256(site).slice(0, 20) + "/" + m.id + "/";
  const plan = prepare(entries, site, prefix, source.fields);
  const before = state.previous.find(p => p.id === m.id && p.customer === m.customer);
  const delta = changes(before && await restore<Baseline>(f, before.snapshot), plan.snapshot);
  let review = 0, rejected = 0, problems = 0, links = 0;
  // Targets precede dependents, so crossing delivery boundaries is safe.
  for (let start = 0; start < plan.assets.length; start += 200) {
    if (!(await current(f, state))) throw Error("The sync was stopped.");
    const assets = plan.assets.slice(start, start + 200);
    const r = await f.inventory.report({ customer: m.customer, run: `${state.job}/${m.id}/${start}`, assets });
    links += r.linked ?? 0;
    review += r.review;
    rejected += r.rejected;
    problems += r.problems.length;
  }
  const { drift, comparisons } = await differences(f, m.customer, prefix, plan);
  // A source change is informational. Only a subsequent comparison can
  // resolve a port discrepancy. Never infer resolution from a missing row.
  const short = (value: string) => value.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 350) || "—";
  for (const change of delta) {
    comparisons.push({
      externalId: prefix + change.kind + "/" + change.id, key: "record", status: "recorded",
      kind: "source_" + change.issue.toLowerCase(), title: "Source record " + change.issue.toLowerCase(),
      expected: short(change.before), observed: short(change.after),
    });
  }
  for (let start = 0; start < comparisons.length; start += 200) {
    if (!(await current(f, state))) throw Error("The sync was stopped.");
    await f.inventory.observe({ customer: m.customer, items: comparisons.slice(start, start + 200) });
  }
  const snapshot = await store(f, "base." + state.job + "." + m.id, plan.snapshot, 90 * 86400);
  const samples = { key: "diff." + state.job + "." + m.id, parts: 0 };
  const all = [...drift, ...delta];
  for (let i = 0; i < all.length; i += perPage) {
    const rows = all.slice(i, i + perPage).map(d => ({
      ...d, label: d.label.slice(0, 200), before: d.before.slice(0, 180), after: d.after.slice(0, 180),
    }));
    await f.storage.set(samples.key + "." + samples.parts++, rows, { ttl: 90 * 86400 });
  }
  return { ...m, counts: plan.counts, assets: plan.assets.length, links, drift: drift.length, changes: delta.length,
    review, rejected, problems, snapshot, samples };
}

async function begin(f: Flawtrail, state: State) {
  const next: State = { ...idle(state.version), enabled: true, job: f.uuid(), began: Date.now(), previous: state.previous, ended: state.ended };
  await f.storage.set("sync", next);
  return next;
}

async function turn(f: Flawtrail) {
  const { saved, source, blocked, missing, state: last } = await context(f);
  if (blocked || missing || !last.enabled || !saved.mappings.length) return;
  if (!last.job && (!source.everyMinutes || Date.now() < (last.ended ?? 0) + source.everyMinutes * 60000)) return;
  const s = last.job ? last : await begin(f, last);
  s.queued = false;
  let parents: string[][] | undefined;
  const until = Date.now() + 65000;
  try {
    for (let n = 0; s.done.length < saved.mappings.length; n++) {
      if (!(await current(f, s))) return;
      if (n >= 40 || Date.now() >= until) {
        s.queued = true;
        await f.storage.set("sync", s);
        await f.schedules.start("sync");
        return;
      }
      const mapping = saved.mappings[s.done.length]!;
      const kind = kinds[s.at]!;
      if (kind === "services") parents ??= await serviceBatches(f, s);
      const batch = parents?.[s.batch ?? 0];
      const p = kind !== "services" ? await page(f, kind, s.offset, mapping.id) :
        batch ? await page(f, kind, s.offset, undefined, batch) : { count: 0, rows: [], more: false };
      if (s.total !== undefined && s.total !== p.count) throw Error("NetBox changed during pagination. Retry the sync.");
      s.total = p.count;
      const rows = p.rows.flatMap(r => {
        if (batch && !batch.includes(parentOfService(r) ?? "")) return [];
        return read(kind, r, mapping.id, source.fields) ?? [];
      });
      s.read += rows.length;
      if (rows.length) s.staged.push(await store(f, `page.${s.job}.${mapping.id}.${kind}.${s.batch ?? 0}.${s.offset}`, rows, 86400));
      s.offset += p.rows.length;
      if (p.more) continue;
      s.total = undefined;
      s.offset = 0;
      if (parents && (s.batch ?? 0) + 1 < parents.length) {
        s.batch = (s.batch ?? 0) + 1;
        continue;
      }
      s.batch = 0;
      parents = undefined;
      if (++s.at < kinds.length) continue;
      s.done.push(await apply(f, s, mapping, source));
      s.at = 0;
      const cleanup = s.staged;
      s.staged = [];
      if (!(await current(f, s))) return;
      await f.storage.set("sync", s);
      for (const ref of cleanup) await release(f, ref);
    }
    if (!(await current(f, s))) return;
    const finished: State = { ...idle(s.version), enabled: true, previous: s.done, ended: Date.now() };
    await f.storage.set("sync", finished);
    for (const item of s.previous) {
      await release(f, item.snapshot);
      await release(f, item.samples);
    }
  } catch (e) {
    if (await current(f, s)) await f.storage.set("sync", { ...idle(s.version), enabled: true, previous: s.previous, ended: s.ended, problem: problem(e) });
    throw e;
  }
}

async function overview(f: Flawtrail, input: unknown) {
  const { site, source, saved, state, blocked, missing } = await context(f);
  const allowed = !blocked && !missing;
  // Page across tenants without re-reading the whole comparison on every poll.
  const q = input as { customer?: string; section?: string; page?: number } | null;
  const section = q?.section;
  const results = [];
  let skip = q?.page && Number.isSafeInteger(q.page) && q.page > 0 ? q.page * perPage : 0;
  let remaining = section === "summary" ? 0 : perPage;
  if (allowed) for (const { snapshot: _, samples, ...info } of state.previous) {
    const rows: Difference[] = [];
    if (!q?.customer || q.customer === info.customer) {
      const start = section === "changes" ? info.drift : 0;
      const end = info.drift + (section === "services" ? 0 : info.changes);
      let at = start + skip;
      skip = Math.max(0, at - end);
      while (remaining && at < end) {
        const part = Math.floor(at / perPage);
        const chunk = await f.storage.get<Difference[]>(samples.key + "." + part);
        if (!chunk) break;
        const take = Math.min(remaining, end - at, perPage - at % perPage);
        rows.push(...chunk.slice(at % perPage, at % perPage + take));
        remaining -= take;
        at += take;
      }
    }
    results.push({ ...info, samples: rows });
  }
  return { perPage, site, customers: source.customers, everyMinutes: source.everyMinutes, blocked, missing,
    mappings: blocked ? [] : saved.mappings.filter(m => source.customers.some(c => c.id === m.customer)),
    results, queued: allowed && !!state.queued,
    enabled: allowed && state.enabled, running: !blocked && !!state.job, read: allowed ? state.read : 0,
    ended: allowed ? state.ended : undefined, problem: allowed ? state.problem : undefined };
}
export type Overview = Awaited<ReturnType<typeof overview>>;

export default definePlugin({
  schedules: { sync: (_, f) => turn(f) },
  calls: {
    overview: ({ input }, f) => overview(f, input),
    async tenants(_, f) {
      const { blocked } = await context(f);
      if (blocked) throw Error(blocked);
      return tenants(f);
    },
    async configure({ input }, f) {
      const { site, source, blocked, state } = await context(f);
      if (blocked || state.job) throw Error(blocked || "Stop the current sync before changing mappings.");
      if (!Array.isArray(input)) throw Error("Choose tenants and customers.");
      const available = await tenants(f);
      const mappings: Mapping[] = [];
      for (const pair of input) {
        const tenant = available.find(t => t.id === pair?.id);
        if (!tenant || !source.customers.some(c => c.id === pair.customer) || mappings.some(m => m.id === pair.id))
          throw Error("Choose one authorized customer per tenant.");
        mappings.push({ ...tenant, customer: pair.customer });
      }
      const version = f.uuid();
      const keep = state.previous.filter(r => mappings.some(m => m.id === r.id && m.customer === r.customer));
      await f.storage.set("config", { site, mappings, version } satisfies Config);
      await f.storage.set("sync", { ...idle(version), previous: keep, ended: keep.length ? state.ended : undefined });
    },
    async start(_, f) {
      const { saved, blocked, missing, state } = await context(f);
      if (blocked || missing || !saved.mappings.length) throw Error(blocked || "Check the tenant mappings first.");
      if (state.job) return;
      const next = await begin(f, state);
      try {
        const { started } = await f.schedules.start("sync");
        if (!started && await current(f, next)) await f.storage.set("sync", { ...next, queued: true });
      } catch (e) {
        if (await current(f, next)) await f.storage.set("sync", state);
        throw e;
      }
    },
    async stop(_, f) {
      const { state, blocked } = await context(f);
      if (blocked) throw Error(blocked);
      await f.storage.set("sync", { ...idle(state.version), previous: state.previous, ended: state.ended });
    },
  },
});
