<script setup lang="ts">
import { placeBody, type Place } from "~/components/customer/PersonPlace.vue";
import type { AwayItem } from "~/components/settings/AwayList.vue";

useHead({ title: "People" });

// Everyone who signs in: the security team, hired consultants and system
// owners. AI agents live under Agents and API keys.

interface Person {
  id: string;
  email: string;
  name: string;
  title: string;
  phone: string;
  isActive: boolean;
  lastLoginAt: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  role: { id: string; key: string; name: string };
  vendor: { id: string; name: string } | null;
  /** Where they work, when that is a customer. */
  customer: { id: string; name: string } | null;
  /** A colleague who works for some customers only, and which. */
  someCustomers: boolean;
  worksFor: string[];
  signIn: string[];
  systems: number;
  /** And how many systems each looks after. */
  groups: { id: string; name: string; systems: number }[];
  engagements: number;
  sessions: number;
  /** Apps they connected, and their own API keys. */
  apps: number;
  keys: number;
  passkeys: number;
  secondStepSince: string | null;
}
interface RoleOpt {
  id: string;
  key: string;
  name: string;
  description: string;
  /** Somebody at a customer can have it. */
  forCustomers: boolean;
  /** What of it reaches over every customer. */
  everywhere: string[];
}
interface People { users: Person[]; roles: RoleOpt[]; vendors: { id: string; name: string }[]; customers: { id: string; name: string }[] }
const { data, refresh } = await useFetch<People>("/api/users", { default: () => ({ users: [], roles: [], vendors: [], customers: [] }) });
const { user: me } = useMe();
const route = useRoute();
const router = useRouter();

const humanRoles = computed(() => data.value.roles.filter((r) => r.key !== "agent"));
const rolesAt = (place: Place) => humanRoles.value.filter((r) => !place.at.startsWith("c:") || r.forCustomers);
const roleOptions = (place: Place) => rolesAt(place).map((r) => ({ label: r.name, value: r.id, description: r.description }));
/** A role that somebody there can have: the one they had, or Customer contact. */
const roleFor = (place: Place, roleId: string) => {
  const roles = rolesAt(place);
  return roles.find((r) => r.id === roleId)?.id ?? (roles.find((r) => r.key === "customer") ?? roles[0])?.id ?? "";
};
const everywhereOf = (roleId: string) => humanRoles.value.find((r) => r.id === roleId)?.everywhere;
const nowhere = (): Place => ({ at: "", some: false, worksFor: [] });
const METHOD: Record<string, string> = { password: "Password", microsoft: "Microsoft", oidc: "Single sign-on", passkey: "Passkey" };

// ── Filters ──
const query = ref("");
const roleFilter = ref(typeof route.query.role === "string" ? route.query.role : "");
const placeFilter = ref("");
const placeOptions = computed(() => [
  { label: "All organisations", value: "" },
  { label: "Your own organisation", value: "own" },
  ...data.value.vendors.map((v) => ({ label: v.name, value: v.id, group: "Consultancies" })),
  ...data.value.customers.map((c) => ({ label: c.name, value: c.id, group: "Customers" })),
]);
const showInactive = ref(false);
watch(roleFilter, (r) => router.replace({ query: r ? { role: r } : {} }));
const roleCounts = computed(() => {
  const c: Record<string, number> = {};
  for (const u of data.value.users) if (u.isActive) c[u.role.key] = (c[u.role.key] ?? 0) + 1;
  return c;
});
const roleFilterOptions = computed(() => [
  { label: "All roles", value: "" },
  ...humanRoles.value.map((r) => ({ label: `${r.name}${roleCounts.value[r.key] ? ` (${roleCounts.value[r.key]})` : ""}`, value: r.key })),
]);
const inactiveCount = computed(() => data.value.users.filter((u) => !u.isActive).length);
const rows = computed(() => {
  const q = query.value.trim().toLowerCase();
  return data.value.users.filter(
    (u) =>
      (showInactive.value || u.isActive) &&
      (!roleFilter.value || u.role.key === roleFilter.value) &&
      (!placeFilter.value || (u.customer?.id ?? u.vendor?.id ?? "own") === placeFilter.value) &&
      (!q || u.name.toLowerCase().includes(q) || u.email.includes(q) || u.title.toLowerCase().includes(q) || ((u.customer ?? u.vendor)?.name.toLowerCase().includes(q) ?? false)),
  );
});

// ── Add ──
const adding = ref(false);
const draft = reactive({ name: "", email: "", title: "", roleId: "", place: nowhere(), password: "" });
function startAdd(place = nowhere()) {
  const preset = humanRoles.value.find((r) => r.key === roleFilter.value) ?? humanRoles.value.find((r) => r.key === "pentester") ?? humanRoles.value[0];
  Object.assign(draft, { name: "", email: "", title: "", password: "", place, roleId: roleFor(place, preset?.id ?? "") });
  adding.value = true;
}
// A customer's page leads here with the customer in ?new=.
onMounted(() => {
  const at = route.query.new;
  if (typeof at !== "string") return;
  if (data.value.customers.some((c) => c.id === at)) startAdd({ ...nowhere(), at: `c:${at}` });
  void router.replace({ query: {} });
});
watch(() => draft.place.at, () => (draft.roleId = roleFor(draft.place, draft.roleId)));
const draftRole = computed(() => humanRoles.value.find((r) => r.id === draft.roleId));
const pwError = (p: string) => (p && p.length < 10 ? "Use at least 10 characters." : null);
const busy = ref(false);
async function add() {
  if (!draft.name.trim() || !draft.email.trim() || !draft.roleId || pwError(draft.password)) return;
  busy.value = true;
  try {
    await api("/api/users", { method: "POST", body: { name: draft.name, email: draft.email, title: draft.title, roleId: draft.roleId, password: draft.password, ...placeBody(draft.place) } });
    adding.value = false;
    toast.success(`Added ${draft.name}`, { description: draft.password ? "They can sign in with the password you set." : "They can sign in with your organisation's sign-in." });
    await refresh();
  } finally {
    busy.value = false;
  }
}

// ── Edit ──
const editing = ref<Person | null>(null);
const edit = reactive({ name: "", title: "", phone: "", roleId: "", place: nowhere(), password: "" });
const placeOf = (u: Person): Place => ({ at: u.customer ? `c:${u.customer.id}` : u.vendor ? `v:${u.vendor.id}` : "", some: u.someCustomers, worksFor: [...u.worksFor] });
const samePlace = (a: Place, b: Place) => JSON.stringify(placeBody(a)) === JSON.stringify(placeBody(b));
watch(() => edit.place.at, () => (edit.roleId = roleFor(edit.place, edit.roleId)));
function open(u: Person) {
  editing.value = u;
  Object.assign(edit, { name: u.name, title: u.title, phone: u.phone, roleId: u.role.id, place: placeOf(u), password: "" });
  away.value = null;
  void loadAway(u.id);
}
// Only there when the organisation uses it and this person can be booked for a test.
const away = ref<{ offered: boolean; items: AwayItem[] } | null>(null);
async function loadAway(id: string) {
  const got = await api<NonNullable<typeof away.value>>("/api/away", { query: { person: id } });
  if (editing.value?.id === id) away.value = got;
}
const editOpen = computed({ get: () => !!editing.value, set: (v) => !v && (editing.value = null) });
const editDirty = computed(() => {
  const u = editing.value;
  return !!u && (edit.name.trim() !== u.name || edit.title.trim() !== u.title || edit.phone.trim() !== u.phone || edit.roleId !== u.role.id || !samePlace(edit.place, placeOf(u)) || !!edit.password);
});
async function saveEdit() {
  const u = editing.value!;
  if (pwError(edit.password)) return;
  const body: Record<string, unknown> = {};
  if (edit.name.trim() !== u.name) body.name = edit.name.trim();
  if (edit.title.trim() !== u.title) body.title = edit.title.trim();
  if (edit.phone.trim() !== u.phone) body.phone = edit.phone.trim();
  if (edit.roleId !== u.role.id) body.roleId = edit.roleId;
  if (!samePlace(edit.place, placeOf(u))) Object.assign(body, placeBody(edit.place));
  if (edit.password) body.password = edit.password;
  const { leftGroups } = await api<{ leftGroups: string[] }>(`/api/users/${u.id}`, { method: "PATCH", body });
  if (leftGroups.length) toast.info(`${edit.name} is no longer in ${leftGroups.join(", ")}`, { description: "Those groups belong to a different organisation." });
  toast.success(`Saved ${edit.name}`, { description: body.password ? "They were signed out everywhere, their apps were disconnected and their API keys were revoked." : body.roleId ? "They were signed out. The change applies when they sign in again." : undefined });
  editing.value = null;
  await refresh();
}
async function setActive(u: Person, isActive: boolean) {
  await api(`/api/users/${u.id}`, { method: "PATCH", body: { isActive } });
  toast.success(isActive ? `${u.name} can sign in again` : `${u.name} is deactivated`, isActive ? undefined : { description: "They were signed out everywhere. Their findings, comments and history are kept." });
  editing.value = null;
  await refresh();
}
async function signOutEverywhere(u: Person) {
  const r = await api<{ revoked: number; apps: number; keys: number }>(`/api/users/${u.id}/sessions`, { method: "DELETE" });
  const ended = formatList([r.revoked && plural(r.revoked, "session"), r.apps && plural(r.apps, "connected app"), r.keys && plural(r.keys, "API key")].filter((x) => !!x) as string[]);
  toast.success(`${u.name} is signed out everywhere`, ended ? { description: `Ended ${ended}.` } : undefined);
  await refresh();
  if (editing.value?.id === u.id) editing.value = data.value.users.find((x) => x.id === u.id) ?? null;
}
const confirmPasskeys = ref(false);
async function removePasskeys(u: Person) {
  confirmPasskeys.value = false;
  const r = await api<{ removed: number }>(`/api/users/${u.id}/passkeys`, { method: "DELETE" });
  toast.success(`Removed ${plural(r.removed, "passkey")}`, { description: "This also signed them out everywhere, disconnected their apps and revoked their API keys." });
  await refresh();
  if (editing.value?.id === u.id) editing.value = data.value.users.find((x) => x.id === u.id) ?? null;
}
const confirmSecondStep = ref(false);
async function removeSecondStep(u: Person) {
  confirmSecondStep.value = false;
  await api(`/api/users/${u.id}/second-step`, { method: "DELETE" });
  toast.success("Two-factor authentication removed", { description: `${u.name} was signed out everywhere.` });
  await refresh();
  if (editing.value?.id === u.id) editing.value = data.value.users.find((x) => x.id === u.id) ?? null;
}
const signsInWith = (u: Person) => u.signIn.map((m) => (m === "password" && u.secondStepSince ? "Password and code" : (METHOD[m] ?? m))).join(", ") || "Not set up";
const lastSeen = (u: Person) => u.lastSeenAt ?? u.lastLoginAt;
</script>

<template>
  <AppPage title="People" description="Everyone who can sign in: your security team, external consultants, system owners and customer contacts. Roles decide what people can do. Engagements and systems decide where.">
    <template #actions>
      <Button variant="primary" icon="user-plus" @click="startAdd()">Add person</Button>
    </template>

    <div class="mb-3 flex flex-wrap items-center gap-2">
      <TextField v-model="query" size="sm" icon="search" placeholder="Search name, email or organisation" class="w-full @[31rem]/page:w-72" aria-label="Search people" />
      <Select v-model="roleFilter" size="sm" :options="roleFilterOptions" class="min-w-32 max-w-56 flex-1" aria-label="Role" />
      <Select v-if="data.customers.length" v-model="placeFilter" size="sm" :options="placeOptions" class="min-w-32 max-w-56 flex-1" aria-label="Organisation" />
      <span class="ml-auto text-xs tabular-nums text-muted">{{ plural(rows.length, "person", "people") }}</span>
      <Switch v-if="inactiveCount" v-model="showInactive" :label="`Show deactivated (${inactiveCount})`" />
    </div>

    <table v-if="rows.length" class="sk-table sk-directory table-fixed">
      <thead>
        <tr>
          <th>Name</th>
          <th class="w-[38%] @[28rem]/page:w-40 @[56rem]/page:w-44">Role</th>
          <th class="hidden w-28 text-right @[44rem]/page:table-cell">Engagements</th>
          <th class="hidden w-20 text-right @[44rem]/page:table-cell">Systems</th>
          <th class="hidden w-32 @[56rem]/page:table-cell">Signs in with</th>
          <th class="hidden w-24 text-right @[32rem]/page:table-cell">Last seen</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="u in rows" :key="u.id" data-href tabindex="0" :class="['focus-visible:bg-hover focus-visible:outline-none', !u.isActive && 'opacity-55']" @click="open(u)" @keydown.enter="open(u)">
          <td class="py-2">
            <div class="flex min-w-0 items-center gap-3">
              <Avatar :name="u.name" :size="26" />
              <div class="min-w-0">
                <p class="font-medium text-ink [overflow-wrap:anywhere]">
                  {{ u.name }}
                  <span v-if="u.id === me?.id" class="text-xs font-normal text-muted">(you)</span>
                </p>
                <p class="text-xs text-muted [overflow-wrap:anywhere]">{{ u.email }}</p>
              </div>
            </div>
          </td>
          <td>
            <p class="flex flex-wrap items-center gap-1 text-ink-2 [overflow-wrap:anywhere]">
              {{ u.role.name }}
              <Badge v-if="!u.isActive" tone="muted">Deactivated</Badge>
            </p>
            <p v-if="u.customer ?? u.vendor" class="truncate text-xs text-muted">{{ (u.customer ?? u.vendor)!.name }}</p>
            <p v-if="u.someCustomers" class="text-xs text-muted">{{ u.worksFor.length ? `Works for ${plural(u.worksFor.length, "customer")}` : "No customers yet" }}</p>
          </td>
          <td class="hidden text-right tabular-nums text-ink-2 @[44rem]/page:table-cell">{{ u.engagements || "" }}<span v-if="!u.engagements" class="text-faint">—</span></td>
          <td class="hidden whitespace-nowrap text-right text-xs tabular-nums text-muted @[44rem]/page:table-cell">{{ u.systems ? plural(u.systems, "system") : "" }}<span v-if="!u.systems" class="text-faint">—</span></td>
          <td class="hidden text-xs text-muted @[56rem]/page:table-cell">{{ signsInWith(u) }}</td>
          <td class="hidden text-right text-xs tabular-nums text-muted @[32rem]/page:table-cell">{{ lastSeen(u) ? timeAgo(lastSeen(u)) : "Never" }}</td>
        </tr>
      </tbody>
    </table>
    <EmptyState v-else icon="users" :title="query || roleFilter || placeFilter ? 'Nobody matches' : 'Nobody here yet'" :description="query || roleFilter || placeFilter ? 'Try another name, or show every role.' : 'Add testers, reviewers and system owners.'" compact>
      <Button v-if="query || roleFilter || placeFilter" variant="secondary" @click="(query = ''), (roleFilter = ''), (placeFilter = '')">Clear filters</Button>
    </EmptyState>

    <Dialog v-model:open="adding" title="Add person" size="md">
      <form class="flex flex-col gap-4" @submit.prevent="add">
        <div class="grid gap-3 sm:grid-cols-2">
          <TextField v-model="draft.name" label="Name" autofocus required />
          <TextField v-model="draft.email" label="Email" type="email" autocomplete="off" required />
        </div>
        <TextField v-model="draft.title" label="Title" placeholder="e.g. Senior penetration tester" />
        <PersonPlace v-model="draft.place" :vendors="data.vendors" :customers="data.customers" :everywhere="everywhereOf(draft.roleId)" :help="draftRole?.key === 'consultant' && !draft.place.at ? 'Consultants usually belong to a consultancy.' : undefined" />
        <Select v-model="draft.roleId" label="Role" :options="roleOptions(draft.place)" :help="draftRole?.description" />
        <TextField v-model="draft.password" label="Password" type="password" autocomplete="new-password" :error="pwError(draft.password)" help="At least 10 characters. Leave empty if they sign in with Microsoft or single sign-on." />
      </form>
      <template #footer>
        <Button variant="ghost" @click="adding = false">Cancel</Button>
        <Button variant="primary" :loading="busy" :disabled="!draft.name.trim() || !draft.email.trim() || !draft.roleId || !!pwError(draft.password)" @click="add">Add person</Button>
      </template>
    </Dialog>

    <Sheet v-model:open="editOpen" :title="editing?.name" width-class="w-[min(92vw,440px)]">
      <div v-if="editing" class="flex flex-col gap-4 px-5 py-5">
        <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt class="text-muted">Email</dt>
          <dd class="truncate text-ink-2">{{ editing.email }}</dd>
          <dt class="text-muted">Engagements</dt>
          <dd class="text-ink-2">{{ editing.engagements ? `Member of ${editing.engagements}` : "None" }}</dd>
          <dt class="text-muted">Systems</dt>
          <dd class="text-ink-2">{{ editing.systems ? `Owns ${plural(editing.systems, "system")}` : "None" }}</dd>
          <dt class="text-muted">Groups</dt>
          <dd class="text-ink-2">{{ editing.groups.map((g) => (g.systems ? `${g.name} (${plural(g.systems, "system")})` : g.name)).join(", ") || "None" }}</dd>
          <dt class="text-muted">Signs in with</dt>
          <dd class="text-ink-2">{{ signsInWith(editing) }}</dd>
          <template v-if="editing.signIn.includes('password') || editing.secondStepSince">
            <dt class="text-muted">Two-factor authentication</dt>
            <dd class="text-ink-2">{{ editing.secondStepSince ? `On since ${formatDate(editing.secondStepSince, { day: "numeric", month: "long", year: "numeric" })}` : "Not set up" }}</dd>
          </template>
          <dt class="text-muted">Added</dt>
          <dd class="text-ink-2">{{ fullDate(editing.createdAt) }}</dd>
          <dt class="text-muted">Last seen</dt>
          <dd class="text-ink-2">{{ lastSeen(editing) ? timeAgo(lastSeen(editing)) : "Never signed in" }}</dd>
        </dl>
        <div class="border-t border-line" />
        <TextField v-model="edit.name" label="Name" />
        <TextField v-model="edit.title" label="Title" />
        <TextField v-model="edit.phone" label="Phone" type="tel" autocomplete="off" />
        <PersonPlace v-model="edit.place" :vendors="data.vendors" :customers="data.customers" :everywhere="everywhereOf(edit.roleId)" />
        <Select v-model="edit.roleId" label="Role" :options="roleOptions(edit.place)" :help="humanRoles.find((r) => r.id === edit.roleId)?.description" />
        <p v-if="editing.id === me?.id" class="text-xs text-muted">Your password and two-factor authentication are under <NuxtLink to="/settings/account" class="font-medium text-accent hover:underline">Your account</NuxtLink>.</p>
        <TextField
          v-else
          v-model="edit.password"
          label="New password"
          type="password"
          autocomplete="new-password"
          :error="pwError(edit.password)"
          :help="editing.signIn.includes('password') ? 'Leave empty to keep the current one. A new password signs them out everywhere, disconnects their apps and revokes their API keys.' : 'Optional. Lets them sign in with a password too.'"
        />
        <div class="flex justify-end gap-2">
          <Button variant="ghost" @click="editing = null">Cancel</Button>
          <Button variant="primary" :disabled="!editDirty || !edit.name.trim() || !!pwError(edit.password)" @click="saveEdit">Save</Button>
        </div>
        <section v-if="away?.offered" class="mt-2 border-t border-line pt-5">
          <h3 class="sk-label mb-1.5">Time away</h3>
          <AwayList :items="away.items" :person="editing" @changed="loadAway(editing.id)" />
        </section>
        <div class="mt-2 flex flex-col items-start gap-2 border-t border-line pt-5">
          <Button variant="secondary" icon="log-out" :disabled="!editing.sessions && !editing.apps && !editing.keys" @click="signOutEverywhere(editing)">Sign out everywhere</Button>
          <p v-if="editing.sessions || editing.apps || editing.keys" class="-mt-1 mb-1 text-xs text-muted">Ends {{ formatList([editing.sessions && plural(editing.sessions, "session"), editing.apps && plural(editing.apps, "connected app"), editing.keys && plural(editing.keys, "API key")].filter((x) => !!x) as string[]) }}.</p>
          <Button v-if="editing.passkeys" variant="secondary" icon="fingerprint" @click="confirmPasskeys = true">Remove passkeys ({{ editing.passkeys }})</Button>
          <Button v-if="editing.secondStepSince && editing.id !== me?.id" variant="secondary" icon="smartphone" @click="confirmSecondStep = true">Remove two-factor authentication</Button>
          <template v-if="editing.isActive">
            <Button variant="ghost" icon="user-x" class="text-danger" :disabled="editing.id === me?.id" @click="setActive(editing, false)">Deactivate</Button>
            <p class="text-xs text-muted">{{ editing.id === me?.id ? "You can't deactivate yourself." : "They can no longer sign in. Everything they wrote is kept, with their name on it." }}</p>
          </template>
          <Button v-else variant="secondary" icon="user-check" @click="setActive(editing, true)">Reactivate</Button>
        </div>
      </div>
    </Sheet>

    <Dialog v-model:open="confirmPasskeys" title="Remove passkeys" size="sm">
      <p class="text-sm text-ink-2">Remove every passkey {{ editing?.name }} has? This also signs them out everywhere, disconnects their apps and revokes their API keys. Do this when a device is lost or stolen. {{ editing?.signIn.some((m) => m !== "passkey") ? `After that they need their password or your organisation's sign-in.` : "They have no other way to sign in, so set a password for them first." }}</p>
      <template #footer>
        <Button variant="ghost" @click="confirmPasskeys = false">Cancel</Button>
        <Button variant="danger" @click="removePasskeys(editing!)">Remove</Button>
      </template>
    </Dialog>

    <Dialog v-model:open="confirmSecondStep" title="Remove two-factor authentication" size="sm">
      <p class="text-sm text-ink-2">Remove {{ editing?.name }}'s two-factor authentication and recovery codes? This also signs them out everywhere, disconnects their apps and revokes their API keys. Only do this when they have lost both their phone and their codes, and you are sure the request is from them.</p>
      <p class="mt-2 text-sm text-ink-2">After this, their password alone is enough to sign in, or to set up two-factor authentication again if you require it. If the phone was stolen, set a new password too.</p>
      <template #footer>
        <Button variant="ghost" @click="confirmSecondStep = false">Cancel</Button>
        <Button variant="danger" @click="removeSecondStep(editing!)">Remove</Button>
      </template>
    </Dialog>
  </AppPage>
</template>
