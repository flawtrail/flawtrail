<script setup lang="ts">
import { TextButton } from "@flawtrail/ui";
// What is known about one service, under its row.
const props = defineProps<{ asset: AssetDetail; service: AssetService }>();
const s = computed(() => props.service);
const names = computed(() => [...new Set(s.value.endpoints.map((e) => e.host).filter(Boolean))].map((name) => ({ name, id: props.asset.names.find((n) => n.name === name)?.id ?? null })));
const certificates = computed(() => props.asset.certificates.filter((c) => c.serviceId === s.value.id && !c.endedAt));
const notes = computed(() => props.asset.notes.filter((n) => n.serviceId === s.value.id));
const findings = computed(() => props.asset.findings.filter((f) => f.serviceId === s.value.id));
const pages = computed(() => s.value.endpoints.flatMap((e) => { const r = e.responses?.at(-1); return r || e.path !== "/" ? [{ id: e.id, where: [e.method, `${e.host}${e.path}`].filter(Boolean).join(" "), status: r?.status, title: r?.title, technologies: e.technologies ?? [] }] : []; }));
const evidence = computed(() => (s.value.software ?? []).flatMap((x) => (x.evidence ?? []).map((v) => ({ product: softwareOf({ product: x.product ?? "", version: x.version ?? "" }), text: Object.values(v).filter((y) => typeof y === "string").join(", ") }))));
const nothing = computed(() => !names.value.length && !certificates.value.length && !s.value.protocols?.length && !pages.value.length && !s.value.banner && !notes.value.length && !findings.value.length && !s.value.fingerprints?.length && !evidence.value.length);
/** All of a short one. Of a long one the first lines, until somebody wants the rest. */
const [LINES, LETTERS] = [12, 1200];
const whole = ref(false);
const long = computed(() => (s.value.banner ?? "").length > LETTERS || (s.value.banner ?? "").split("\n").length > LINES);
const banner = computed(() => (whole.value || !long.value ? s.value.banner : `${s.value.banner!.split("\n").slice(0, LINES).join("\n").slice(0, LETTERS).trimEnd()}\n…`));
const day = (d: string) => formatDate(d, { day: "numeric", month: "short", year: "numeric" });
</script>

<template>
  <p v-if="nothing" class="text-sm text-muted">{{ $t("inventory.ports.nothing") }}</p>
  <dl v-else class="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-[0.8125rem] max-sm:grid-cols-1 max-sm:gap-y-1 [&>dt]:text-muted max-sm:[&>dt:not(:first-child)]:pt-2">
    <template v-if="names.length">
      <dt>{{ $t("inventory.ports.names") }}</dt>
      <dd class="flex flex-col gap-1 font-mono text-[0.78125rem] text-ink"><template v-for="n in names" :key="n.name"><NuxtLink v-if="n.id" :to="`/inventory/${n.id}`" class="self-start [overflow-wrap:anywhere] hover:underline">{{ n.name }}</NuxtLink><span v-else class="[overflow-wrap:anywhere]">{{ n.name }}</span></template></dd>
    </template>
    <template v-if="certificates.length">
      <dt>{{ $t("inventory.ports.certificate") }}</dt>
      <dd class="flex flex-col gap-1"><span v-for="c in certificates" :key="c.id" class="flex flex-wrap items-baseline gap-x-3"><span class="text-ink [overflow-wrap:anywhere]">{{ certificateName(c) }}</span><span v-if="c.notAfter" :class="isPast(c.notAfter) ? 'text-danger' : 'text-muted'">{{ $t(isPast(c.notAfter) ? "inventory.ports.expired" : "inventory.ports.expires", { date: day(c.notAfter) }) }}</span></span></dd>
    </template>
    <template v-if="s.protocols?.length"><dt>{{ $t("inventory.ports.protocols") }}</dt><dd class="text-ink-2">{{ s.protocols.join(", ") }}</dd></template>
    <template v-if="pages.length">
      <dt>{{ $t("inventory.ports.pages") }}</dt>
      <dd class="flex flex-col gap-1"><span v-for="p in pages" :key="p.id" class="flex flex-wrap items-baseline gap-x-3"><span class="font-mono text-[0.78125rem] text-ink [overflow-wrap:anywhere]">{{ p.where }}</span><span v-if="p.status" class="text-muted tabular-nums">{{ p.status }}</span><span v-if="p.title" class="text-ink-2">{{ p.title }}</span><span v-if="p.technologies.length" class="text-muted">{{ p.technologies.join(", ") }}</span></span></dd>
    </template>
    <template v-if="evidence.length"><dt>{{ $t("inventory.ports.evidence", { count: evidence.length }) }}</dt><dd class="flex flex-col gap-1"><span v-for="(e, i) in evidence" :key="i" class="[overflow-wrap:anywhere]"><span class="text-ink-2">{{ e.product }}</span><span class="ml-3 text-muted">{{ e.text }}</span></span></dd></template>
    <template v-if="s.banner"><dt>{{ $t("inventory.ports.banner") }}</dt><dd><pre class="rounded-sm bg-sunken px-3 py-2 font-mono text-[0.75rem] whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">{{ banner }}</pre><TextButton v-if="long" class="mt-1 min-h-6 text-muted hover:text-ink hover:underline" :aria-expanded="whole" @click="whole = !whole">{{ $t(whole ? "inventory.ports.bannerLess" : "inventory.ports.bannerAll") }}</TextButton></dd></template>
    <template v-if="s.fingerprints?.length"><dt>{{ $t("inventory.ports.fingerprints") }}</dt><dd class="flex flex-col gap-1"><span v-for="f in s.fingerprints" :key="f.kind + f.value" class="flex flex-wrap gap-x-3"><span class="uppercase text-muted">{{ f.kind }}</span><span class="font-mono text-[0.75rem] text-ink-2 [overflow-wrap:anywhere]">{{ f.value }}</span></span></dd></template>
    <template v-if="findings.length">
      <dt>{{ $t("inventory.ports.findings") }}</dt>
      <dd class="flex flex-col gap-1.5"><NuxtLink v-for="f in findings" :key="f.link" :to="`/findings/${f.id}`" class="flex min-w-0 items-center gap-2 self-start hover:underline"><SeverityBadge :severity="f.severity" variant="square" /><RefTag v-if="f.ref" :value="f.ref" muted /><span class="text-ink">{{ f.title }}</span></NuxtLink></dd>
    </template>
    <template v-if="notes.length"><dt>{{ $t("inventory.ports.notes") }}</dt><dd class="flex flex-col gap-1.5 text-ink-2"><p v-for="n in notes" :key="n.id" class="whitespace-pre-line [overflow-wrap:anywhere]">{{ n.text }}</p></dd></template>
  </dl>
</template>
