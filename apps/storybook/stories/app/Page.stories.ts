import type { Meta } from "@storybook/vue3-vite";
import { ref } from "vue";
import { show } from "../show";

// What a page is made of.
const meta: Meta = { title: "App/Page" };
export default meta;

export const PageHeader = show(`
  <main class="@container/page">
    <PageHeader title="Systems" description="Everything we test, who owns it and what is open on it."><Button variant="secondary" icon="download">Export</Button><Button variant="primary" icon="plus">New system</Button></PageHeader>
    <PageHeader title="Customer portal, mobile app and the interfaces between them" />
  </main>`);

/** The page scrolls inside it, and its width is one of three. */
export const PageBody = {
  ...show(
    `<div class="h-screen"><div class="absolute top-3 right-6 z-10"><Segmented v-model="width" size="xs" :options="[{ label: 'md', value: 'md' }, { label: 'lg', value: 'lg' }, { label: 'xl', value: 'xl' }]" /></div>
    <PageBody :width="width"><PageHeader title="Notifications" description="An email when something waits for you." /><SettingsSection title="Email me about" description="Saved as you choose."><Switch model-value label="A finding waits for my review" /></SettingsSection></PageBody></div>`,
    () => ({ width: ref("lg") }),
  ),
  parameters: { layout: "fullscreen" },
};

/** Instead of a list that couldn't be loaded, so that a page never says that there is nothing when it doesn't know. The second is for a panel. */
export const LoadFailed = show(
  `<div class="grid gap-8"><LoadFailed title="Couldn't load the findings" :again="later" /><LoadFailed class="max-w-sm" title="Couldn't load the comments" :again="later" compact /></div>`,
  () => ({ later: () => new Promise((done) => setTimeout(done, 1500)) }),
);

/** Every page in Settings: one column for all, so that the title never moves. A page says what it is, not how wide. */
export const AppPage = {
  ...show(
    `<div class="h-screen"><div class="absolute top-3 right-6 z-10"><Segmented v-model="kind" size="xs" :options="[{ label: 'List', value: 'list' }, { label: 'Form', value: 'form' }, { label: 'Split', value: 'split' }]" /></div>
    <AppPage :kind="kind" title="Notifications" description="An email when something waits for you.">
      <template #actions><Button variant="secondary">Send me one now</Button></template>
      <SettingsSection title="Email me about" description="Saved as you choose."><Switch model-value label="New findings to fix" /><Switch label="Deadlines" /></SettingsSection>
    </AppPage></div>`,
    () => ({ kind: ref("form") }),
  ),
  parameters: { layout: "fullscreen" },
};

/** Over the title of a page about one thing. AppPage has it as `back`. */
export const BackLink = show(`<BackLink to="/customers" label="Customers" /><PageHeader title="Fjellnett" />`);

export const SettingsSection = show(`
  <SettingsSection title="Sign-in" description="Who can sign in, and how."><Switch model-value label="Two steps for everyone" help="People set it up the next time they sign in." /><TextField label="Text on the sign-in page" model-value="Only for people who work with Nordlys Energi." /></SettingsSection>
  <SettingsSection title="People" description="Everyone who has been invited." stacked><EmptyState icon="users" title="Nobody yet" compact /></SettingsSection>`);

/** A Button that is a link. */
export const LinkButton = show(`<div class="flex items-center gap-2"><LinkButton to="/findings" variant="primary" icon="arrow-right">All findings</LinkButton><LinkButton to="/settings" icon="settings">Settings</LinkButton><LinkButton to="/settings" variant="ghost" size="xs" icon="settings" square aria-label="Settings" /></div>`);

export const SidebarLink = show(`
  <div class="flex gap-10"><nav class="grid w-56 content-start gap-1" aria-label="Example">
    <SidebarLink :item="{ to: '/', label: 'Home', icon: 'house' }" active />
    <SidebarLink :item="{ to: '/findings', label: 'Findings', icon: 'bug', count: 12, countLabel: 'open findings' }" :active="false" />
    <SidebarLink :item="{ to: '/inbox', label: 'Inbox', icon: 'inbox', count: 3, countLabel: 'waiting', alert: true }" :active="false" />
    <SidebarLink :item="{ to: '/library', label: 'Finding templates and snippets', icon: 'library' }" :active="false" />
  </nav>
  <nav class="grid w-52 content-start gap-1" aria-label="Small example">
    <SidebarLink :item="{ to: '/settings/plugins', label: 'Plugins', icon: 'blocks' }" active small />
    <SidebarLink :item="{ to: '/settings/status', label: 'Status', icon: 'heart-pulse' }" :active="false" small />
  </nav></div>`);

/** A line of the triage list and the inbox. All of it opens, also with the keyboard. */
export const QueueItem = show(
  `<ul class="max-w-md border border-line bg-bg" aria-label="Example">
    <QueueItem v-for="x in items" :id="x.id" :key="x.id" :title="x.title" :current="x.id === current" tickable :ticked="ticked.includes(x.id)" @open="current = x.id" @reach="current = x.id" @tick="(on) => (ticked = on ? [...ticked, x.id] : ticked.filter((t) => t !== x.id))">
      <p class="mt-1 flex items-center gap-2 text-xs text-muted"><SeverityBadge :severity="x.severity" variant="dot" />API fuzzing agent<span class="ml-auto text-faint">yesterday</span></p>
    </QueueItem>
  </ul>`,
  () => ({
    current: ref("a"),
    ticked: ref<string[]>([]),
    items: [
      { id: "a", title: "Authorization difference on GET /v2/readings when meterId is an array", severity: "high" },
      { id: "b", title: "Server error on oversized page size", severity: "low" },
      { id: "c", title: "GraphQL introspection enabled on the app gateway", severity: "info" },
    ],
  }),
);

/** Under a list that is longer than what the page shows. With `useShown`; nothing when everything is there. */
export const ListMore = show(
  `<div class="divide-y divide-line">
    <div class="pb-5"><ListMore :here="here" :total="1066" @more="here += 100" /></div>
    <div class="pb-5"><ListMore :here="150" :total="1066" pending /></div>
    <div class="pb-5"><ListMore :here="1000" :total="1066" /></div>
  </div>`,
  () => ({ here: ref(50) }),
);

/** A filter over a list. Empty, it is an invitation; filled, it says with what. The last one can also say what it isn't, and takes what somebody writes. */
export const FilterChip = show(
  `<div class="flex flex-wrap items-center gap-2">
    <FilterChip v-model="none" label="System" :options="systems" /><FilterChip v-model="one" label="Severity" :options="severities" /><FilterChip v-model="many" label="Severity" :options="severities" />
    <FilterChip v-model="others" label="Open port" :options="ports" negatable more :free="range" hint="8000-8999" />
  </div>`,
  () => ({
    none: ref([]),
    one: ref(["high"]),
    many: ref(["critical", "high", "medium"]),
    others: ref(["!443", "!8000-8999"]),
    ports: [{ value: "443", label: "443", count: 2625 }, { value: "22", label: "22", count: 1409 }],
    range: (text: string) => (/^\d+(-\d+)?$/.test(text) ? { value: text, label: text } : null),
    severities: [{ value: "critical", label: "Critical", count: 1 }, { value: "high", label: "High", count: 3 }, { value: "medium", label: "Medium", count: 7 }, { value: "low", label: "Low", count: 0 }],
    systems: [{ value: "PAY", label: "Payments API" }, { value: "PORTAL", label: "Customer portal" }],
  }),
);

/** A text from the language files with a link in it. Where the link stands is up to the text, so each language can have it where it belongs. */
export const TextParts = show(`<p class="text-sm text-ink-2"><TextParts text="account.away.turnOffAgain"><template #link="{ text }"><NuxtLink to="/settings" class="text-accent underline underline-offset-2">{{ text }}</NuxtLink></template></TextParts></p>`);
