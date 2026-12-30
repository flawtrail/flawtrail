<script setup lang="ts">
// Certificates that have expired or soon do, by date, with where they are.
const props = defineProps<{ data: WidgetOf<"certificates"> }>();
const about = computed(() => [props.data.expired && $t("home.certificates.expired", { count: props.data.expired }), props.data.soon && $t("home.certificates.soon", { count: props.data.soon, days: props.data.days })].filter(Boolean).join(" "));
const toneOf = (at: string) => (isPast(at) ? "font-medium text-danger" : daysFrom(at) <= 14 ? "font-medium text-warning" : "text-muted");
</script>

<template>
  <HomeCard :title="$t('home.widgets.certificates.label')" :about="about || undefined" :to="data.of ? listPath({ customer: data.of, expires: String(data.days) }) : '/inventory'" :link="data.of ? undefined : $t('inventory.title')">
    <ul v-if="data.items.length" class="border-t border-line">
      <li v-for="c in data.items" :key="c.id" class="border-line not-first:border-t">
        <NuxtLink :to="`/inventory/${c.asset.id}?tab=tls`" class="flex items-baseline justify-between gap-3 px-5 py-3 hover:bg-hover focus-visible:bg-hover">
          <span class="min-w-0">
            <span class="block text-sm font-medium text-ink [overflow-wrap:anywhere]">{{ certificateName(c) }}</span>
            <span class="flex flex-wrap gap-x-3 text-xs text-muted">
              <span v-if="c.asset.key !== certificateName(c) || c.more" class="[overflow-wrap:anywhere]">{{ c.more ? $t("home.certificates.on", { asset: c.asset.key, count: c.more }) : c.asset.key }}</span>
              <span v-if="c.asset.whose">{{ c.asset.whose.name || $t("inventory.side.own") }}</span>
            </span>
          </span>
          <time :class="['shrink-0 text-xs', toneOf(c.notAfter)]" :datetime="c.notAfter" :title="fullDate(c.notAfter)">{{ $t(isPast(c.notAfter) ? "inventory.ports.expired" : "inventory.ports.expires", { date: formatDate(c.notAfter) }) }}</time>
        </NuxtLink>
      </li>
    </ul>
    <p v-else class="border-t border-line p-5 text-sm text-muted">{{ $t("home.certificates.empty", { count: data.days }) }}</p>
  </HomeCard>
</template>
