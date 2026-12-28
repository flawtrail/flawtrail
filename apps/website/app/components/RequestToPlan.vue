<script setup lang="ts">
// What somebody writes when they ask for a test, and the engagement that it becomes. The
// words above the answers are the app's own.
const ASKED = [
  { title: "What has changed, or what concerns you?", text: "We are about to launch a new payment page. We are worried about people who see somebody else's invoices." },
  { title: "Ready for testing from", text: "1 February 2027" },
  { title: "Report needed by", text: "5 March 2027" },
  { title: "Technical contact", text: "Henrik Moe" },
];
const TEAM = [
  { name: "Aisha Rahman", does: "Lead" },
  { name: "Jonas Berg", does: "Tester" },
  { name: "Sofie Lund", does: "Tester" },
];
const OPEN = [
  { ref: "F-01", severity: "high", title: "Invoices of other customers readable by changing the invoice id" },
  { ref: "F-02", severity: "medium", title: "Stored cross-site scripting in the delivery note" },
  { ref: "F-03", severity: "medium", title: "Password reset tokens never expire" },
] as const;
</script>

<template>
  <div class="grid items-start gap-6 lg:grid-cols-2 lg:gap-0">
    <section class="lg:pb-16 lg:pr-10" aria-labelledby="asks">
      <h2 id="asks" class="text-body font-semibold text-ink">Maria Haugen asks</h2>
      <p class="text-body text-muted">She has the customer portal.</p>
      <dl class="mt-5 space-y-5 border-t border-line pt-5">
        <div v-for="a in ASKED" :key="a.title">
          <dt class="text-sm text-muted">{{ a.title }}</dt>
          <dd class="mt-0.5 max-w-[46ch] text-lead text-ink">{{ a.text }}</dd>
        </div>
      </dl>
    </section>

    <section class="rounded-xl border border-line bg-panel p-5 shadow-[0_24px_60px_-32px_rgb(40_30_110/0.35)] sm:p-7 lg:mt-14 dark:shadow-none" aria-labelledby="plans">
      <p class="font-mono text-xs text-muted">PT-27-004</p>
      <h2 id="plans" class="mt-1 font-display text-xl font-bold leading-snug tracking-[-0.03em] text-ink">Customer portal, 8 to 19 February</h2>
      <ul class="mt-4 flex flex-wrap gap-2">
        <li v-for="p in TEAM" :key="p.name" class="rounded-md border border-line px-2.5 py-1.5 text-sm text-ink">{{ p.name }}<span class="text-muted">, {{ p.does.toLowerCase() }}, free then</span></li>
      </ul>
      <h3 class="mt-6 text-sm font-semibold text-ink">Previous test</h3>
      <p class="mt-0.5 text-sm text-muted">Five findings of PT-26-011 are still open. These are the most serious.</p>
      <ul class="mt-2 divide-y divide-line border-y border-line">
        <li v-for="f in OPEN" :key="f.ref" class="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm"><span class="w-16"><SeverityBadge :severity="f.severity" /></span><span class="min-w-0 flex-1 basis-52 text-ink"><span class="font-mono text-xs text-muted">{{ f.ref }}</span> {{ f.title }}</span></li>
      </ul>
      <h3 class="mt-6 text-sm font-semibold text-ink">Came along</h3>
      <p class="mt-0.5 text-sm text-ink-2">The scope, the checklist and the report theme of the last test.</p>
    </section>
  </div>
</template>
