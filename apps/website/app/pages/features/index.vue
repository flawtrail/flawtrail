<script setup lang="ts">
import { SITE } from "#about";

type Shown = { to: string; label: string; says: string; picture?: { name: string; alt: string; focus?: string } };
const page = (to: (typeof FEATURES)[number]["to"], picture?: Shown["picture"]): Shown => ({ ...FEATURES.find((f) => f.to === to)!, picture });
/** For each part of a test the feature it begins with, and what stands beside or below that. */
const PARTS: Record<Time, { first: Shown; beside?: Shown; below?: Shown[]; /** Over the whole width, with a terminal unless it has a picture. */ last?: Shown }> = {
  before: {
    first: page("/features/planning", { name: "planner", alt: "The planner: who tests what over the next months, who is away, and a warning that somebody is booked then" }),
    beside: page("/features/asking"),
  },
  during: {
    first: page("/features/agents", { name: "triage", alt: "Triage: four results from AI agents, one marked as a repeat of a finding that is there already" }),
    below: [
      page("/features/findings", { name: "together", alt: "A finding that two people write in at the same time, with the other one's cursor in the text" }),
      page("/features/activity-log", { name: "asked", alt: "The question “Was this us?” in the app, and the answer that Sofie Lund was running testssl.sh then" }),
    ],
    last: page("/features/your-own-tools"),
  },
  delivery: {
    first: page("/features/reports", { name: "report", alt: "The report workspace: a list of sections, the text being written, and the printed page beside it" }),
    beside: page("/features/report-security", { name: "share", alt: "A link to a delivered report, made for one person: its address, its password and when it ends" }),
  },
  after: {
    first: page("/features/retests", { name: "owner", alt: "A system owner's home: open findings with deadlines, their systems and the latest activity" }),
    below: [
      page("/features/customers", { name: "customers", alt: "The page of one customer: its engagements, open findings by severity, its systems and who works there" }),
      { to: "/features/planning#numbers", label: "Numbers over all tests", says: "Open risk, deadlines and time to fix, by severity, system and customer.", picture: { name: "insights", alt: "Insights: open findings by severity, the systems with the most risk, and engagements by status" } },
    ],
    last: { to: "/vdp", label: "Reports from anyone", says: "Between the tests, somebody outside the company may find something. Give them a page where they can tell you, and only you can read it.", picture: { name: "vdp", alt: "A page of an invented power company where anyone can report a vulnerability, with response times by severity" } },
  },
};
const ALSO = [
  { to: "/features/findings#assistant", label: "An assistant that writes", says: "Drop in the proof and read the finding it drafts. Off until you turn it on." },
  { to: "/features/findings#paths", label: "Attack paths", says: "How findings work together, step by step, in the report too." },
  { to: "/bug-bounty", label: "Bug bounty", says: "Reports from hunters come into the same triage. Hunters keep their own here too." },
  { to: "/plugins/attack", label: "MITRE ATT&CK", says: "Techniques on the findings, and the overview of the whole test in the report." },
  { to: "/docs/markdown-findings", label: "Findings as Markdown", says: "Write where there is no internet, and drop the files in afterwards." },
  { to: "/docs/groups", label: "Groups and roles", says: "Give a system to a team instead of a person, and decide what each role may do." },
  { to: "/docs/translating", label: "In your own language", says: "Reports in English or Norwegian, and files where anybody can add another language." },
  { to: "/docs/webhooks", label: "Webhooks", says: "Your own systems hear what happens, with a signature they can check." },
];

usePage({
  title: "Features for pentest findings, reports and retests",
  description: `What ${SITE.name} does: write findings together, import scans, sort what agents propose, show attack paths, deliver themed PDF reports and follow each fix to its retest.`,
  name: "Features", picture: "finding",
});
</script>

<template>
  <div>
    <section class="site-wide pb-6 pt-12 lg:pb-8 lg:pt-20">
      <h1 class="site-h1 max-w-[20ch]">From the first request to the last retest</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">{{ SITE.name }} is built around the finding, not the page. This is what it does for you, in the order of a test.</p>
    </section>

    <section v-for="t in TIMES" :key="t.key" class="site-wide pt-16 lg:pt-24" :aria-labelledby="t.key">
      <h2 :id="t.key" class="site-h2">{{ t.label }}</h2>
      <div class="mt-8 grid grid-cols-1 gap-x-10 gap-y-12 md:grid-cols-2 lg:grid-cols-12">
        <FeatureSeen v-bind="PARTS[t.key].first" large :class="['md:col-span-2', PARTS[t.key].beside ? 'lg:col-span-8' : 'lg:col-span-12']" />
        <FeatureSeen v-if="PARTS[t.key].beside" v-bind="PARTS[t.key].beside!" class="md:col-span-2 md:max-lg:max-w-lg lg:col-span-4">
          <template v-if="!PARTS[t.key].beside!.picture" #default>
            <figure class="flex flex-col justify-end lg:h-full lg:max-h-[29rem]">
              <blockquote class="font-display text-[1.625rem] font-[680] leading-[1.3] tracking-[-0.03em] text-ink">“We are about to launch a new payment page. We are worried about people who see somebody else's invoices.”</blockquote>
              <figcaption class="mt-4 text-body text-muted">Maria Haugen, who has the customer portal in the example data</figcaption>
            </figure>
          </template>
        </FeatureSeen>
        <FeatureSeen v-for="f in PARTS[t.key].below" :key="f.to" v-bind="f" class="lg:col-span-6" />
        <FeatureSeen v-if="PARTS[t.key].last" v-bind="PARTS[t.key].last!" class="md:col-span-2 lg:col-span-12">
          <template v-if="!PARTS[t.key].last!.picture" #default>
            <TerminalLines class="overflow-hidden rounded-xl border border-line" label="A tool that is run from the terminal, and is in the log" :steps="RUN.steps" />
          </template>
        </FeatureSeen>
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="also">
      <h2 id="also" class="site-h2">And also</h2>
      <ul class="mt-6 grid gap-x-14 border-t border-line md:grid-cols-2">
        <li v-for="a in ALSO" :key="a.to" class="border-b border-line py-4">
          <NuxtLink :to="a.to" class="text-body font-semibold text-ink underline decoration-line-strong decoration-1 underline-offset-4 hover:text-accent hover:decoration-accent">{{ a.label }}</NuxtLink>
          <p class="mt-0.5 text-body text-ink-2">{{ a.says }}</p>
        </li>
      </ul>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="yours">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="yours" class="site-h2">It works with what you have</h2>
        <div class="mt-4 grid gap-x-14 gap-y-3 md:grid-cols-2">
          <p class="max-w-[56ch] text-body text-ink-2">Plugins connect it to your ticket system, your chat, your scanners and your bug bounty platform. Each one says what it wants to read, and gets nothing you haven't allowed.</p>
          <p class="max-w-[56ch] text-body text-ink-2">Your own systems hear what happened through <NuxtLink to="/docs/webhooks" class="site-link">signed webhooks</NuxtLink>, and hand things in with <NuxtLink to="/features/your-own-tools" class="site-link">a command line tool, Python, Go</NuxtLink> or <NuxtLink to="/docs/agents" class="site-link">REST and MCP</NuxtLink>. The app takes on your name, colours and logo.</p>
        </div>
        <PluginShelf class="mt-10" />
        <p class="mt-9"><NuxtLink to="/plugins" class="site-link text-body">See the plugins</NuxtLink></p>
      </div>
    </section>

    <div class="pt-20 lg:pt-28">
      <LazyClosingBand hydrate-never title="Look around in it" text="The example data is a small energy company, with tests from planned to closed.">
        <GoTo to="/self-host" variant="primary">Run it yourself</GoTo>
        <GoTo to="/docs/demo">What is in the example data</GoTo>
      </LazyClosingBand>
    </div>
  </div>
</template>
