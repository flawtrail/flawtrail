<script setup lang="ts">
import { Checkbox, Icon, Tag } from "@flawtrail/ui";
import { countryName, isPrivate, parseIp } from "@flawtrail/core/inventory";

// Hosts, domains or applications: a table where there is room for one, and cards where there isn't. A row leads to the page
// of the asset. The arrow in front of it says how it is known where it can be reached from, and who says who owns it.

const props = defineProps<{ tab: "hosts" | "domains" | "applications"; items: AssetRow[]; columns: { value: string; label: string; sort?: string }[]; sort: string; dir: "asc" | "desc"; selects: boolean }>();
const emit = defineEmits<{ sort: [key: string]; open: [] }>();
const chosen = defineModel<string[]>("chosen", { required: true });

const said = ref(new Set<string>());
const flip = (id: string) => void (said.value.has(id) ? said.value.delete(id) : said.value.add(id));
const all = computed(() => props.items.length > 0 && props.items.every((a) => chosen.value.includes(a.id)));
const some = computed(() => props.items.some((a) => chosen.value.includes(a.id)));
const ids = computed(() => props.items.map((a) => a.id));
const chooseAll = (on: boolean) => (chosen.value = on ? [...new Set([...chosen.value, ...ids.value])] : chosen.value.filter((id) => !ids.value.includes(id)));
let last = -1;
// On another page, or in another order, the one before is somewhere else.
watch(() => props.items, () => (last = -1));
let shift = false as boolean;
/** With Shift from the one before to this one, as in a file list. */
function choose(i: number, on: boolean) {
  const [a, b] = shift && last >= 0 ? [Math.min(last, i), Math.max(last, i)] : [i, i];
  const these = ids.value.slice(a, b + 1);
  chosen.value = on ? [...new Set([...chosen.value, ...these])] : chosen.value.filter((id) => !these.includes(id));
  last = i;
}
function go(e: MouseEvent, id: string) {
  // Marking an address to copy it isn't a press.
  if (window.getSelection()?.toString() || (e.target as HTMLElement).closest("a,button,label,input,[role=dialog]")) return;
  emit("open");
  void navigateTo(`/inventory/${id}`);
}

const tagsOf = (a: AssetRow) => [...new Set([...a.tags, ...a.inheritedTags])];
const ROOM = 2;
/** What is behind the arrow: how it can be reached, who hosts it, and where the owner comes from. */
function known(a: AssetRow) {
  return [
    a.why && a.exposure !== "unknown" ? { icon: "waypoints", text: howText(a.why, a.exposure), strong: a.why.via } : null,
    a.provider ? { icon: "cloud", text: [a.provider, a.region].filter(Boolean).join(", ") } : null,
    a.owner && a.ownerFrom ? { icon: "plug", text: $t("inventory.list.ownerFrom", { source: a.ownerFrom }) } : null,
    a.system ? { icon: "server", text: a.system.name } : null,
    a.ports ? { icon: "layers", text: $t("inventory.ports.total", { count: a.ports }) } : null,
  ].filter((x) => x !== null);
}
const cell = (a: AssetRow, key: string): string => {
  if (key.startsWith("field:")) return fieldText(a.fields[key.slice(6)]);
  if (key === "asn") return a.asn ? `AS${a.asn}` : "";
  if (key === "ports") return a.ports ? formatNumber(a.ports) : "";
  if (key === "system") return a.system?.name ?? "";
  return ({ environment: a.environment, provider: a.provider, region: a.region, country: countryName(a.country, appLocale()), os: a.os } as Record<string, string>)[key] ?? "";
};
/** How much room each needs, in rem, its heading with the arrow of the order included. They share what there is in these proportions, and with many of them the table scrolls sideways. */
const ROOMS: Record<string, number> = { hostname: 8.5, leadsTo: 13.5, owner: 8.5, tags: 7.5, ports: 8.75, os: 11.25, asn: 6, country: 7, system: 9, environment: 9, provider: 9, region: 7 };
/** Out on the internet a hostname is the whole name, and few have tags. */
const outside = computed(() => props.tab === "hosts" && props.items.length > 0 && props.items.every((a) => { const ip = parseIp(a.key); return !!ip && !isPrivate(ip.key); }));
/** Always as wide as what is in them. */
const SET: Record<string, number> = { exposure: 9.5, screenshot: 7.5, lastSeen: 7.25, firstSeen: 7.25 };
const roomFor = (c: string) => (outside.value && c === "hostname" ? 12 : outside.value && c === "tags" ? 5 : (SET[c] ?? ROOMS[c] ?? 8));
/** With pictures in it the rows are higher. */
const pictures = computed(() => props.columns.some((c) => c.value === "screenshot"));
/** So a hostname has room below the address, and the others get its column. */
const below = computed(() => (props.tab === "hosts" && pictures.value ? props.columns.find((c) => c.value === "hostname") : undefined));
const shown = computed(() => props.columns.filter((c) => !(below.value && c.value === "hostname")));
/** An address has room of its own: a letter is 0.46875 rem wide, and one that is cut could be any of ten others. */
const nameRoom = computed(() => (below.value ? (outside.value ? 15 : 12) : props.tab === "hosts" ? Math.min(14, Math.max(15, ...props.items.map((a) => a.key.length)) * 0.46875 + 1.85) : 15));
const nameSet = computed(() => props.tab === "hosts" && !below.value);
const room = computed(() => nameRoom.value + shown.value.reduce((n, c) => n + roomFor(c.value), 0));
const shared = computed(() => (nameSet.value ? 0 : nameRoom.value) + shown.value.reduce((n, c) => n + (SET[c.value] ? 0 : roomFor(c.value)), 0));
const widthOf = (n: number, set?: boolean) => ({ width: set ? `${n}rem` : `${(n / shared.value) * 100}%` });
/** More columns than there is room for on most screens. */
const wide = computed(() => room.value > 58);
/** On a small laptop the tags give way, and beside domains, whose names are long, the owner. So there is still a table. */
const gives = (c: string) => (!wide.value && (c === "tags" || (c === "owner" && props.tab !== "hosts")) ? "@max-[46rem]/page:hidden" : "");
const nameOf = (a: AssetRow) => (props.tab === "hosts" ? a.key : a.name || a.key);
</script>

<template>
  <div>
    <div :class="['@max-[42rem]/page:hidden', wide && 'sk-scroll overflow-x-auto rounded-lg p-px']">
    <table class="sk-table sk-directory table-fixed" :class="pictures ? '[--sk-row-height:3.75rem]' : '[--sk-row-height:2.75rem]'" :style="wide ? { minWidth: `${room * 0.9 + 4.75}rem` } : undefined" :aria-label="$t(`inventory.list.tabs.${tab}`)">
      <thead>
        <tr>
          <th v-if="selects" class="w-10 !pr-0"><Checkbox :model-value="all" :some="some" :aria-label="$t('inventory.list.selectPage')" @update:model-value="chooseAll" /></th>
          <th class="w-9 !px-0"><span class="sr-only">{{ $t("inventory.list.more") }}</span></th>
          <th :style="widthOf(nameRoom, nameSet)" :aria-sort="sort === 'address' || (below && sort === 'hostname') ? (dir === 'asc' ? 'ascending' : 'descending') : undefined">
            <InventorySort sort="address" :now="sort" :dir="dir" @sort="emit('sort', $event)">{{ $t(tab === "hosts" ? "inventory.list.address" : tab === "domains" ? "inventory.list.domain" : "inventory.list.application") }}</InventorySort>
            <InventorySort v-if="below" class="ml-2" sort="hostname" :now="sort" :dir="dir" @sort="emit('sort', $event)">{{ below.label }}</InventorySort>
          </th>
          <th v-for="c in shown" :key="c.value" :class="gives(c.value)" :style="widthOf(roomFor(c.value), c.value in SET)" :aria-sort="c.sort && sort === c.sort ? (dir === 'asc' ? 'ascending' : 'descending') : undefined">
            <InventorySort v-if="c.sort" :sort="c.sort" :now="sort" :dir="dir" @sort="emit('sort', $event)">{{ c.label }}</InventorySort>
            <template v-else>{{ c.label }}</template>
          </th>
        </tr>
      </thead>
      <tbody>
        <template v-for="(a, i) in items" :key="a.id">
          <tr :data-href="`/inventory/${a.id}`" :data-active="chosen.includes(a.id)" :class="said.has(a.id) ? 'bg-hover [&>td]:!border-b-0' : ''" @click="go($event, a.id)">
            <!-- Shift marks text from one press to the next, and then the press isn't one on the box. -->
            <td v-if="selects" class="!pr-0 select-none" @click.capture="shift = $event.shiftKey"><Checkbox :model-value="chosen.includes(a.id)" :aria-label="$t('inventory.list.select', { name: a.key })" @update:model-value="(on: boolean) => choose(i, on)" /></td>
            <td class="!px-0">
              <button v-if="known(a).length" type="button" class="grid size-8 place-items-center rounded-sm text-muted hover:bg-hover hover:text-ink" :aria-expanded="said.has(a.id)" :aria-label="$t('inventory.list.details', { name: a.key })" @click="flip(a.id)"><Icon name="chevron-right" :size="14" :class="['transition-transform', said.has(a.id) && 'rotate-90']" /></button>
            </td>
            <td class="max-w-0"><NuxtLink :to="`/inventory/${a.id}`" :class="['block font-mono text-[0.78125rem] leading-4 font-medium text-ink hover:underline', tab === 'hosts' ? 'break-all' : '[overflow-wrap:anywhere]']" :title="a.key" @click="emit('open')"><template v-for="(part, n) in nameOf(a).split('.')" :key="n"><template v-if="n">.<wbr></template>{{ part }}</template></NuxtLink><span v-if="below && a.hostname" class="mt-0.5 block truncate text-ink-2" :title="a.hostname">{{ hostOf(a) }}</span></td>
            <td v-for="c in shown" :key="c.value" :class="['max-w-0', gives(c.value)]">
              <span v-if="c.value === 'hostname'" class="block truncate" :title="a.hostname">{{ hostOf(a) }}</span>
              <span v-else-if="c.value === 'leadsTo'" class="block truncate text-ink-2" :title="a.leadsTo.map((l) => l.value).join('\n')"><template v-if="a.leadsTo[0]"><span class="font-mono text-[0.78125rem]">{{ a.leadsTo[0].value }}</span><span v-if="a.leadsTo.length > 1" class="ml-1.5 text-xs text-muted">+{{ a.leadsTo.length - 1 }}</span><span v-if="a.leadsTo[0].provider" class="ml-2 text-xs text-muted">{{ a.leadsTo[0].provider }}</span></template></span>
              <ExposureLabel v-else-if="c.value === 'exposure'" :exposure="a.exposure" />
              <template v-else-if="c.value === 'owner'">
                <span v-if="a.owner" class="inline-flex max-w-full items-center gap-1.5"><PersonCard v-if="a.owner.id" :person="a.owner" :size="18" /><span v-else class="truncate text-ink-2">{{ a.owner.name }}</span><span v-if="a.owners > 1" class="shrink-0 text-xs text-muted">+{{ a.owners - 1 }}</span></span>
                <span v-else class="text-muted">{{ $t("inventory.list.unassigned") }}</span>
              </template>
              <AssetThumb v-else-if="c.value === 'screenshot'" :asset="a" @open="emit('open')" />
              <span v-else-if="c.value === 'tags'" class="flex min-w-0 items-center gap-1 overflow-hidden" :title="tagsOf(a).join(', ')"><Tag v-for="t in tagsOf(a).slice(0, ROOM)" :key="t" class="min-w-0 truncate py-0.5 !text-xs">{{ t }}</Tag><span v-if="tagsOf(a).length > ROOM" class="shrink-0 text-xs text-muted">+{{ tagsOf(a).length - ROOM }}</span></span>
              <time v-else-if="c.value === 'lastSeen' || c.value === 'firstSeen'" class="whitespace-nowrap text-muted tabular-nums" :datetime="(c.value === 'lastSeen' ? a.lastSeenAt : a.firstSeenAt) ?? undefined" :title="fullDate(c.value === 'lastSeen' ? a.lastSeenAt : a.firstSeenAt)">{{ timeAgo(c.value === "lastSeen" ? a.lastSeenAt : a.firstSeenAt) || $t("inventory.list.never") }}</time><OldMark v-if="c.value === 'lastSeen' && a.stale" class="ml-1.5 align-[-0.15em]" />
              <span v-else class="block truncate text-ink-2" :title="cell(a, c.value)">{{ cell(a, c.value) }}</span>
            </td>
          </tr>
          <tr v-if="said.has(a.id)" :data-active="chosen.includes(a.id)" class="bg-hover">
            <td :colspan="shown.length + 2 + (selects ? 1 : 0)" class="!h-auto !pt-0 !pb-3" :class="selects ? '!pl-[4.75rem]' : '!pl-9'">
              <ul class="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[0.8125rem] text-ink-2">
                <li v-for="k in known(a)" :key="k.text" class="flex min-w-0 items-center gap-1.5"><Icon :name="k.icon" :size="14" class="shrink-0 text-muted" /><span class="min-w-0 truncate">{{ k.text }}<span v-if="k.strong" class="ml-1.5 font-mono text-[0.78125rem] text-ink">{{ k.strong }}</span></span></li>
              </ul>
            </td>
          </tr>
        </template>
      </tbody>
    </table>
    </div>

    <Checkbox v-if="selects" class="mb-2 pl-[calc(0.875rem+1px)] text-sm @[42rem]/page:hidden" :model-value="all" :some="some" :label="$t('inventory.list.selectPage')" @update:model-value="chooseAll" />
    <ul class="sk-card divide-y divide-line overflow-hidden @[42rem]/page:hidden">
      <li v-for="(a, i) in items" :key="a.id" :class="['flex items-start gap-3 p-3.5', chosen.includes(a.id) && 'bg-active']">
        <Checkbox v-if="selects" class="pt-0.5 select-none" @click.capture="shift = $event.shiftKey" :model-value="chosen.includes(a.id)" :aria-label="$t('inventory.list.select', { name: a.key })" @update:model-value="(on: boolean) => choose(i, on)" />
        <NuxtLink :to="`/inventory/${a.id}`" class="min-w-0 flex-1" @click="emit('open')">
          <span class="flex items-baseline justify-between gap-3"><span :class="['min-w-0 font-mono text-[0.84375rem] font-medium text-ink', tab === 'hosts' ? 'break-all' : 'truncate']">{{ nameOf(a) }}</span><time class="shrink-0 text-xs text-muted" :datetime="a.lastSeenAt ?? undefined">{{ timeAgo(a.lastSeenAt) || $t("inventory.list.never") }}</time></span>
          <span v-if="tab === 'hosts' ? a.hostname : a.leadsTo[0]" class="mt-0.5 block truncate text-sm text-ink-2">{{ tab === "hosts" ? a.hostname : a.leadsTo[0]!.value }}</span>
          <span class="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs"><ExposureLabel :exposure="a.exposure" alone /><span class="text-muted">{{ a.owner?.name ?? $t("inventory.list.unassigned") }}</span><OldMark v-if="a.stale" /><span v-if="tagsOf(a).length" class="flex flex-wrap gap-1"><Tag v-for="t in tagsOf(a).slice(0, 3)" :key="t" class="py-0.5">{{ t }}</Tag></span></span>
        </NuxtLink>
        <AssetThumb v-if="pictures" :asset="a" class="shrink-0" @open="emit('open')" />
      </li>
    </ul>
  </div>
</template>
