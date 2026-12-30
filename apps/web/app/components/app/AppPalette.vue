<script setup lang="ts">
import { CommandPalette } from "@flawtrail/ui";
import type { CommandItem } from "@flawtrail/ui";
import type { AssetType } from "@flawtrail/core/inventory";

// Mod+K: jump to any finding, engagement or system, go anywhere, or run a
// command. Pages add their own commands while they're open (useCommandSource).

const { open } = usePalette();
const { me, can, isOwner, atCustomer } = useMe();
const { plugins, views: pluginViews } = usePlugins();
const { any: anyCustomer, manage: managesCustomers } = useCustomers();
const { offered: offersAway, show: showAway } = useTimeAway();
const route = useRoute();
const { choose } = useAppearance();
const remote = ref<CommandItem[]>([]);
const remoteLoading = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
let searchRequest: AbortController | undefined;

/** The engagement the person is looking at, if any. */
const currentEngagement = computed(() => (route.path.startsWith("/engagements/") ? String(route.params.id ?? "") || null : null));

async function importTargets(page: "triage" | "findings"): Promise<CommandItem[]> {
  const r = await api<{ items: { id: string; code: string; title: string; status: string }[] }>("/api/engagements", { query: { status: "planned,active,reporting" } });
  return r.items.map((e) => ({
    id: `import-${page}:${e.id}`,
    label: `${e.code} ${e.title}`,
    hint: engagementStatusMeta(e.status).label,
    icon: "crosshair",
    group: "Open engagements",
    run: () => void navigateTo(`/engagements/${e.id}/${page}?import=1`),
  }));
}

const commands = computed<CommandItem[]>(() => {
  const go = (id: string, label: string, icon: string, to: string, keywords: string[] = []): CommandItem => ({ id, label, icon, group: "Go to", keywords, run: () => void navigateTo(to) });
  const list: CommandItem[] = [...allCommands()];

  if (can("engagements.manage")) list.push({ id: "new-engagement", label: "New engagement", icon: "plus", group: "Create", keywords: ["create", "pentest", "test"], run: () => void navigateTo("/engagements?new=1") });
  if (me.value?.asking?.may) list.push({ id: "ask-for-test", label: "Request a test", hint: "From the security team", icon: "clipboard", group: "Create", keywords: ["request", "pentest", "new", "again"], run: () => void navigateTo("/ask") });
  if ((can("findings.write") || can("inbox.triage")) && !["/findings", "/inbox"].includes(route.path)) list.push({ id: "new-finding", label: "New finding", hint: "In an engagement or the inbox", icon: "plus", group: "Create", keywords: ["create", "report", "vulnerability", "inbox"], run: () => void navigateTo("/findings?new=1") });
  if (offersAway.value) list.push({ id: "time-away", label: "Time away", hint: "Your holidays, conferences and training", icon: "calendar-off", group: "Create", keywords: ["add", "holiday", "vacation", "leave", "conference", "training", "absence", "off"], run: () => void showAway() });
  if (can("systems.manage")) list.push({ id: "new-system", label: "New system", icon: "server", group: "Create", keywords: ["create", "asset", "application"], run: () => void navigateTo("/systems?new=1") });
  if (can("imports.run")) {
    const here = currentEngagement.value;
    list.push(
      here
        ? { id: "import", label: "Import scan…", hint: "To this engagement's triage", icon: "file-up", group: "Create", keywords: ["scanner", "nessus", "burp", "zap", "nuclei", "upload"], run: () => void navigateTo(`/engagements/${here}/triage?import=1`) }
        : { id: "import", label: "Import scan…", icon: "file-up", group: "Create", keywords: ["scanner", "nessus", "burp", "zap", "nuclei", "upload"], childrenPlaceholder: "Import into which engagement?", children: () => importTargets("triage") },
    );
  }
  if (can("findings.write")) {
    const here = currentEngagement.value;
    const command = { id: "import-findings", label: "Import findings…", icon: "file-input", group: "Create", keywords: ["markdown", "md", "zip", "folder", "upload", "obsidian", "notion", "sysreptor", "ghostwriter"] };
    list.push(here ? { ...command, hint: "To this engagement", run: () => void navigateTo(`/engagements/${here}/findings?import=1`) } : { ...command, childrenPlaceholder: "Import into which engagement?", children: () => importTargets("findings") });
  }

  list.push(
    go("go-home", "Home", "house", "/", ["waiting"]),
    go("go-engagements", "Engagements", "layers", "/engagements", ["pentests", "projects"]),
    go("go-findings", isOwner.value && !atCustomer.value ? "My findings" : "Findings", "shield-alert", "/findings", ["vulnerabilities", "issues", "remediation"]),
    go("go-overdue", "Overdue findings", "alarm-clock", "/findings?overdue=1", ["late", "deadline", "sla"]),
  );
  if (can("inbox.triage")) list.push(go("go-inbox", "Inbox", "inbox", "/inbox", ["reports", "triage", "unsorted"]));
  else if (can("findings.write")) list.push(go("go-inbox", "My reports", "inbox", "/inbox", ["inbox"]));
  if (can("retests.perform")) list.push(go("go-retests", "Retests", "repeat", "/retests", ["verify", "fixed"]));
  if (managesCustomers.value) list.push({ id: "new-customer", label: "New customer", icon: "building-2", group: "Create", keywords: ["create", "client", "tenant"], run: () => void navigateTo("/customers?new=1") });
  if (anyCustomer.value) list.push(go("go-customers", "Customers", "building-2", "/customers", ["clients", "tenants"]));
  list.push(go("go-systems", "Systems", "server", "/systems", ["applications", "owners"]));
  if (can("inventory.view") || can("inventory.view_all")) list.push(go("go-inventory", $t("app.menu.inventory"), "network", "/inventory", ["assets", "networks", "hosts", "ip", "domains", "ports", "subnets"]));
  list.push(
    go("go-templates", "Finding templates", "file-text", "/library/templates", ["library"]),
    go("go-checklists", "Checklists", "list-checks", "/library/checklists", ["methodology", "owasp", "library"]),
    go("go-snippets", "Snippets", "text-quote", "/library/snippets", ["library", "boilerplate"]),
  );
  if (can("components.manage")) list.push(go("go-components", "Components", "puzzle", "/library/components", ["custom component", "report"]));
  if (can("fields.manage")) list.push(go("go-fields", "Fields", "list", "/library/fields", ["custom fields"]));
  for (const { plugin, view } of pluginViews("sidebar")) list.push(go(`plugin:${plugin.id}/${view.id}`, view.title, view.icon, `/plugins/${plugin.id}/${view.id}`, [plugin.name, "plugin"]));
  for (const plugin of plugins.value)
    for (const action of plugin.actions.filter((a) => a.places.includes("palette")))
      list.push({ id: `plugin:${plugin.id}:${action.id}`, label: action.label, hint: plugin.name, icon: action.icon, group: "Plugins", keywords: [plugin.name], run: () => void pressPlugin({ plugin, action, place: {} }) });
  if (can("insights.view")) list.push(go("go-insights", "Insights", "chart-column", "/insights", ["statistics", "sla", "mttr", "csv", "posture"]));
  if (can("audit.view")) list.push(go("go-audit", "Audit log", "activity", "/activity", ["history", "who", "log"]));
  if (can("themes.manage")) list.push(go("go-themes", "Report themes", "palette", "/settings/themes", ["branding", "design", "pdf"]));
  list.push(go("go-settings", "Settings", "settings", "/settings"));
  if (can("settings.manage")) list.push(go("go-email", "Email settings", "mail", "/settings/email", ["smtp", "mail server", "notifications"]), go("go-backups", "Backups", "archive", "/settings/backups", ["restore", "copy", "disaster"]));
  if (can("plugins.manage")) list.push(go("go-plugins", "Manage plugins", "blocks", "/settings/plugins", ["marketplace", "extensions", "integrations", "install"]));
  if (can("agents.manage")) list.push(go("go-agents", "Agents and API keys", "bot", "/settings/agents", ["tokens", "mcp", "ai agents", "scanners", "api key"]));
  if (can("users.manage")) list.push(go("go-people", "People and roles", "users", "/settings/people", ["users", "permissions"]), go("go-groups", "Groups", "users-round", "/settings/groups", ["team", "developers", "entra", "active directory", "ad"]));
  list.push(
    ...(me.value?.demo
      ? [go("go-person", "Switch person", "users", "/login", ["demo", "role"])]
      : [
          go("go-account", "Your account", "user-round", "/settings/account", ["password", "sessions", "profile"]),
          go("go-notifications", "Notifications", "bell", "/settings/notifications", ["email", "mail", "alerts", "unsubscribe"]),
        ]),
    go("go-display", "Display", "monitor", "/settings/display", ["text size", "font size", "contrast", "spacing", "accessibility", "dark"]),
    { id: "theme-light", label: "Use light appearance", icon: "sun", group: "Appearance", keywords: ["theme", "mode"], run: () => choose("light") },
    { id: "theme-dark", label: "Use dark appearance", icon: "moon", group: "Appearance", keywords: ["theme", "mode"], run: () => choose("dark") },
    { id: "theme-system", label: "Match system appearance", icon: "monitor", group: "Appearance", keywords: ["theme", "mode", "auto"], run: () => choose("system") },
  );
  return list;
});

interface SearchResult {
  findings: { id: string; ref: string | null; title: string; severity: string; state: string | null; status: string | null; engagement: { id: string; code: string; title: string }; system: { key: string } | null }[];
  engagements: { id: string; code: string; title: string; status: string; type: string; locked: boolean }[];
  systems: { id: string; key: string; name: string; criticality: string }[];
  assets: { id: string; type: AssetType; key: string; name: string; hostname: string; customer: string | null }[];
  templates: { id: string; title: string; category: string; severity: string }[];
}

function cancelSearch() {
  clearTimeout(timer);
  searchRequest?.abort();
  remote.value = [];
  remoteLoading.value = false;
}
onBeforeUnmount(cancelSearch);
function onQuery(q: string) {
  cancelSearch();
  const term = q.trim();
  if (term.length < 2) return;
  remoteLoading.value = true;
  searchRequest = new AbortController();
  const { signal } = searchRequest;
  timer = setTimeout(async () => {
    try {
      const r = await $fetch<SearchResult>("/api/search", { query: { q: term }, signal });
      if (signal.aborted) return;
      remote.value = [
        ...r.findings.map((f) => ({
          id: `f:${f.id}`,
          label: f.title,
          hint: `${sevLabel(f.severity)}, ${f.ref ?? `${f.engagement.code}, in triage`}`,
          icon: "bug",
          group: "Findings",
          keywords: [f.ref ?? "", f.engagement.code, f.system?.key ?? ""],
          run: () => void navigateTo(`/findings/${f.id}`),
        })),
        ...r.engagements.map((e) => ({
          id: `e:${e.id}`,
          label: `${e.code} ${e.title}`,
          hint: e.locked ? "Locked" : engagementStatusMeta(e.status).label,
          icon: engagementTypeMeta(e.type).icon,
          group: "Engagements",
          run: () => void navigateTo(`/engagements/${e.id}`),
        })),
        ...r.systems.map((s) => ({ id: `s:${s.id}`, label: `${s.key} ${s.name}`, icon: "server", group: "Systems", run: () => void navigateTo(`/systems/${s.id}`) })),
        ...r.assets.map((a) => ({
          id: `a:${a.id}`,
          label: [a.key, [a.hostname, a.name].find((n) => n && n.toLowerCase() !== a.key.toLowerCase())].filter(Boolean).join(" "),
          hint: a.customer ?? $t("inventory.side.own"),
          icon: ASSET_ICONS[a.type],
          group: $t("app.menu.inventory"),
          keywords: [a.name, a.hostname],
          run: () => void navigateTo(`/inventory/${a.id}`),
        })),
        ...r.templates.map((t) => ({
          id: `t:${t.id}`,
          label: t.title,
          hint: [t.category, sevLabel(t.severity)].filter(Boolean).join(", "),
          icon: "file-text",
          group: "Finding templates",
          run: () => void navigateTo(`/library/templates/${t.id}`),
        })),
      ];
    } catch {
      if (!signal.aborted) remote.value = [];
    } finally {
      if (!signal.aborted) remoteLoading.value = false;
    }
  }, 160);
}
watch(open, (o) => {
  if (!o) cancelSearch();
});
</script>

<template>
  <CommandPalette
    v-model:open="open"
    :commands="commands"
    :remote="remote"
    :remote-loading="remoteLoading"
    placeholder="Search or type a command…"
    :group-order="['Report', 'Sections', 'This finding', 'Create', 'Plugins', 'Go to', 'Appearance']"
    @query="onQuery"
  />
</template>
