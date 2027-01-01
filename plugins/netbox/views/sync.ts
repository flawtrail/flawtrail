import { flawtrail } from "@flawtrail/plugin-kit/view";
import type { Overview } from "../src/server.ts";
import type { Kind, Tenant } from "../src/netbox.ts";

const root = document.querySelector<HTMLElement>("#sync")!;
const types: Record<Kind, string> = {
  devices: "Devices", machines: "Virtual machines", addresses: "IP addresses", prefixes: "Prefixes", services: "Services",
};
const format = (n: number) => n.toLocaleString("en");
type Tab = "Overview" | "Drift" | "Tenant mapping";
let tab: Tab = "Overview";
let page = 0;
let filter = "", changes = false, busy = false, message = "", timer = 0;
let data: Overview;
let tenants: Tenant[] | undefined;
const picks = new Map<number, string>();

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style = "", ...children: (Node | string)[]) {
  const node = document.createElement(tag);
  node.className = style;
  node.append(...children);
  return node;
}
const box = (style: string, ...children: (Node | string)[]) => el("div", style, ...children);
const text = (s: string, style = "") => el("span", style, s);
function button(label: string, action: () => void, style = "") {
  const b = el("button", style, label);
  b.onclick = () => { if (!busy) action(); };
  b.disabled = busy;
  return b;
}
function select(label: string, options: [string, string][], value: string, change: (v: string) => void) {
  const control = el("select");
  control.setAttribute("aria-label", label);
  for (const [key, name] of options) control.add(new Option(name, key, false, key === value));
  control.onchange = () => change(control.value);
  control.disabled = busy || data.running;
  return box("select", control, text("", "chevron"));
}
const badge = (s: string, style = "") => text(s, "badge " + style);
const customer = (id: string) => data.customers.find(c => c.id === id)?.name ?? "Access removed";
const identity = (name: string, detail: string) => box("identity",
  text(name.split(/\s+/).slice(0, 2).map(p => p[0]).join("").toUpperCase(), "avatar"),
  box("stack", el("strong", "", name), text(detail, "muted small")));
const sum = (fn: (r: Overview["results"][number]) => number) => data.results.reduce((n, r) => n + fn(r), 0);
function empty(title: string, copy: string, ...actions: Node[]) {
  return box("panel empty", el("h3", "", title), el("p", "muted", copy), ...actions);
}
function overview() {
  if (!data.mappings.length) return empty("Connect your first tenant", "Choose which NetBox tenants belong to each Flawtrail customer.",
    button("Map tenants", () => navigate("Tenant mapping"), "primary"));
  if (!data.ended) return empty(data.running ? "Reading NetBox…" : "Ready for your first sync",
    "The first sync creates a baseline for tracking changes. NetBox stays read-only.");
  const metrics = box("metrics");
  for (const [label, n] of [
    ["Records", sum(r => r.assets)], ["Dependencies", sum(r => r.links)], ["Service drift", sum(r => r.drift)],
    ["Source changes", sum(r => r.changes)],
  ] as const) metrics.append(box("stat", text(label, "muted"), el("strong", n && label === "Service drift" ? "warn" : "", format(n))));
  const list = box("panel list", box("row header", text("NetBox tenant"), text("Customer"), text("Records"), text("Links"), text("Drift")));
  for (const r of data.results) list.append(box("row", identity(r.name, r.id ? "Tenant #" + r.id : "Unassigned"),
    text(customer(r.customer), "target"), text(format(r.assets), "records"), text(format(r.links), "links"),
    badge(format(r.drift), r.drift ? "alert" : "ok")));
  const bar = box("bar");
  const legend = box("legend");
  for (const kind of Object.keys(types) as Kind[]) {
    const count = sum(r => r.counts[kind]);
    if (count) bar.append(Object.assign(box(kind), { style: "flex:" + count }));
    legend.append(box("key", text("", "dot " + kind), text(types[kind], "muted"), el("strong", "", format(count))));
  }
  const result = box("section", metrics, box("panel distribution", el("h3", "", "Inventory by type"), bar, legend),
    box("between", el("h3", "", "Synced tenants"), button("Edit mapping", () => navigate("Tenant mapping"), "quiet")), list);
  const review = sum(r => r.review), rejected = sum(r => r.rejected), problems = sum(r => r.problems);
  if (review || rejected || problems) result.append(box("notice", `${review} for review · ${rejected} rejected · ${problems} issues. Check the source in Asset inventory.`));
  return result;
}
function drift() {
  const tabs = box("switch");
  for (const [mode, label] of [[false, "Services"], [true, "Source changes"]] as const) {
    const b = button(label, () => { changes = mode; page = 0; void run(); }, mode === changes ? "chosen" : "");
    b.ariaPressed = String(mode === changes);
    tabs.append(b);
  }
  const options = new Map(data.mappings.map(m => [m.customer, customer(m.customer)]));
  const view = box("section", box("between", tabs, select("Customer", [["", "All customers"], ...options], filter, v => { filter = v; page = 0; void run(); })),
    el("p", "muted", changes ? "Changes since the previous completed sync. Removed records stay in Flawtrail for review." :
      "Declared services compared with observations from other sources. Unobserved ports are excluded."));
  const headings = changes ? ["Record", "Before", "Now", "Change"] : ["Asset", "NetBox", "Observed", "Drift"];
  const list = box(changes ? "panel list changes" : "panel list", box("row header diff", ...headings.map(h => text(h))));
  let total = 0, shown = 0;
  for (const r of data.results) {
    if (filter && r.customer !== filter) continue;
    total += changes ? r.changes : r.drift;
    for (const d of r.samples) {
      if (changes === ["Undocumented", "Unavailable"].includes(d.issue)) continue;
      list.append(box("row diff", box("stack", el("strong", "", d.label), text(customer(r.customer), "small muted")),
        text(d.before, "before"), text(d.after, "after"), badge(d.issue, d.issue === "Added" ? "ok" : "alert")));
      shown++;
    }
  }
  if (total && !shown) view.append(box("notice", "No details on this page. Sync again if the comparison has expired."));
  else view.append(total ? list : empty(data.ended ? "No differences found" : "No baseline yet",
    changes ? "Changes appear after the next successful sync." : "Only confirmed observations are compared with NetBox."));
  if (page || total > data.perPage) {
    const prev = button("Previous", () => { page--; void run(); });
    const next = button("Next", () => { page++; void run(); });
    prev.disabled ||= page === 0;
    next.disabled ||= (page + 1) * data.perPage >= total;
    view.append(box("between", text(`Page ${page + 1} · ${format(total)} differences`, "muted"), box("actions", prev, next)));
  }
  return view;
}
function mapping() {
  if (!tenants) return empty("Reading tenants…", "Checking available tenants in NetBox.");
  const list = box("panel list", box("row mapping header", text("NetBox tenant"), text("Flawtrail customer")));
  for (const t of tenants) list.append(box("row mapping", identity(t.name, t.id ? "Tenant #" + t.id : "Shared records"),
    select(t.name, [["", "Skip this tenant"], ...data.customers.map(c => [c.id, c.name] as [string, string])],
      picks.get(t.id) ?? "", v => { if (v) picks.set(t.id, v); else picks.delete(t.id); })));
  const save = button("Save mapping", () => run(async () => {
    await flawtrail.call("configure", Array.from(picks, ([id, customer]) => ({ id, customer })));
    tenants = undefined;
    filter = "";
    tab = "Overview";
  }), "primary");
  save.disabled ||= data.running;
  return box("section", el("p", "muted", "Only mapped tenants are imported. Available customers follow your inventory source permissions."), list,
    box("between", text("Saving pauses sync. Start it again to apply your mapping.", "muted small"), save));
}

function render() {
  root.replaceChildren();
  if (message) root.append(box("notice between", text(message), button("Retry", () => navigate(tab))));
  if (!data || data.blocked) {
    if (data?.blocked) root.append(box("notice", data.blocked));
    return;
  }
  const last = data.ended ? "Last sync " + new Date(data.ended).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "No completed sync";
  const cadence = data.everyMinutes ? (data.enabled ? `Every ${data.everyMinutes} min` : "Paused") : "Manual";
  const actions = box("actions");
  if (data.running || (data.enabled && data.everyMinutes)) actions.append(button(data.running ? "Stop" : "Pause", () => run(() => flawtrail.call("stop"))));
  if (!data.running && !data.missing && data.mappings.length) actions.append(button("Sync now", () => run(() => flawtrail.call("start")), "primary"));
  root.append(box("between connection", box("stack",
    box("host", el("strong", "", data.site.replace(/^https?:\/\//, "")), badge("Read only", "ok")),
    text(data.queued ? "Queued for the next available minute" : data.running ? `Sync in progress · ${format(data.read)} records read` : last + "  ·  " + cadence, "muted small")), actions));
  if (data.problem) root.append(box("notice", data.problem));
  if (data.missing) root.append(box("notice", "A mapped customer is no longer accessible. Check the mapping and save again."));
  const nav = el("nav");
  for (const label of ["Overview", "Drift", "Tenant mapping"] as const) {
    const b = button(label, () => navigate(label), label === tab ? "active" : "");
    if (tab === label) b.setAttribute("aria-current", "page");
    const count = sum(r => r.drift);
    if (label === "Drift" && count) b.append(badge(format(count), "alert"));
    nav.append(b);
  }
  root.append(nav);
  if (tab !== "Tenant mapping" || tenants || !message) root.append(tab === "Overview" ? overview() : tab === "Drift" ? drift() : mapping());
}
async function run(task?: () => Promise<unknown>) {
  if (busy) return;
  clearTimeout(timer);
  busy = true;
  message = "";
  if (data && task) render();
  if (data && !task && !data.running) root.ariaBusy = "true";
  try {
    if (task) await task();
    data = await flawtrail.call<Overview>("overview", tab === "Drift" ?
      { section: changes ? "changes" : "services", customer: filter, page } : { section: "summary" });
    if (tab === "Tenant mapping" && !data.blocked && !tenants) {
      tenants = await flawtrail.call<Tenant[]>("tenants");
      picks.clear();
      for (const m of data.mappings) if (tenants.some(t => t.id === m.id)) picks.set(m.id, m.customer);
    }
    if (data.running) timer = window.setTimeout(() => run(), 1800);
  } catch (e) {
    message = (e as Error).message || "Unable to reach NetBox.";
  } finally {
    busy = false;
    root.ariaBusy = "false";
    render();
  }
}
function navigate(next: Tab) {
  tab = next;
  page = 0;
  if (next === "Drift" || (next === "Tenant mapping" && !tenants) || message) void run();
  else render();
}
void flawtrail.ready.then(() => run());
