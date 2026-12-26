<script setup lang="ts">
import { SITE } from "#about";

const SEES = [
  { title: "You", text: "Everybody at once: who tests what for whom, what is open where, and one library, one planner and one set of themes for all of it." },
  { title: "The customer", text: "What you delivered to them. They assign fixes among their own people, ask for a retest, accept a risk and talk with your testers. They download the report themselves." },
  { title: "A freelancer", text: "Only the customers you let them in to. Not the others, not your own systems, and not the settings that reach over everybody." },
];

usePage({
  title: "Pentest reporting for consultancies with many customers",
  description: `Test for many customers in one ${SITE.name}. Each has its own systems, engagements and people behind a wall, and signs in to follow the fixes. Open source and on your own server.`,
  name: "Testing for customers", under: { name: "Features", path: "/features" }, picture: "customers",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[20ch]">Many customers, and none of them knows the others</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">Give each customer its own systems, engagements and people. You work across all of them. They sign in and see their own.</p>
    </section>
    <section class="site-wide pb-20 lg:pb-28">
      <LazyAppPicture hydrate-never name="customers" alt="The page of one customer: its engagements, open findings by severity, its systems and who works there" />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="sees">
      <div class="site-wide grid gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28">
        <h2 id="sees" class="site-h2">Who sees what</h2>
        <dl class="divide-y divide-line border-y border-line">
          <div v-for="s in SEES" :key="s.title" class="grid gap-x-8 gap-y-1 py-5 sm:grid-cols-[9rem_1fr]">
            <dt class="text-body font-semibold text-ink">{{ s.title }}</dt>
            <dd class="max-w-[62ch] text-body text-ink-2">{{ s.text }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <section class="site-wide grid gap-x-14 gap-y-12 py-20 lg:grid-cols-2 lg:py-28">
      <div>
        <h2 class="site-h2">The wall is in the server</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">It isn't a filter in a list. Ask for something of another customer, and the answer is the same as for something that doesn't exist: in pages, search, numbers, files, emails and the API. A test tries every address with somebody else's ids.</p>
      </div>
      <div>
        <h2 class="site-h2">Small things that give you away</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">Engagements are numbered for each customer on its own, so a code doesn't say how many others there are. A planned test stays hidden from the customer until the report is delivered, and so do your notes about them.</p>
      </div>
      <div>
        <h2 class="site-h2">Their name on the report</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">The cover says who it was prepared for. Each customer can have a report theme that its engagements start with.</p>
      </div>
      <div>
        <h2 class="site-h2">You had them already?</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">Move systems and engagements to a customer later. What hangs together moves together, and you see the whole list first.</p>
        <p class="mt-4"><NuxtLink to="/docs/customers" class="site-link text-body">How it works, and what customers share</NuxtLink></p>
      </div>
    </section>
    <FeatureNext />
  </div>
</template>
