<script setup lang="ts">
import { SITE } from "#about";

const PICTURES: Record<string, { name: string; alt: string; focus?: string }> = {
  "/features/findings": { name: "finding", alt: "A critical finding in the app: description, steps and a coloured HTTP request, with severity, CVSS score and affected address at the side" },
  "/features/agents": { name: "triage", focus: "70% top", alt: "Triage: four results from AI agents, one marked as a repeat of a finding that is there already" },
  "/features/reports": { name: "report", alt: "The report workspace: a list of sections, the text being written, and the printed page beside it" },
  "/features/retests": { name: "owner", focus: "45% top", alt: "A system owner's home: open findings with deadlines, their systems and the latest activity" },
  "/features/customers": { name: "customers", alt: "The page of one customer: its engagements, open findings by severity, its systems and who works there" },
  "/features/planning": { name: "planner", focus: "55% top", alt: "The planner: who tests what over the next months, with holidays and a conference marked" },
};

usePage({
  title: "Features for pentest findings, reports and retests",
  description: `What ${SITE.name} does: write findings together, import scans, sort what agents propose, show attack paths, deliver themed PDF reports and follow each fix to its retest.`,
  name: "Features", picture: "finding",
});
</script>

<template>
  <div>
    <section class="site-wide pb-14 pt-12 lg:pb-20 lg:pt-20">
      <h1 class="site-h1 max-w-[20ch]">From the first request to the last retest</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">{{ SITE.name }} is built around the finding, not the page. This is the way one goes, from the day somebody finds it to the day somebody has tried the fix.</p>
    </section>

    <ol class="site-wide">
      <li v-for="f in FEATURES" :key="f.to" class="grid items-center gap-x-14 gap-y-6 border-t border-line py-12 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-16">
        <div>
          <h2 class="site-h2">{{ f.label }}</h2>
          <p class="mt-3 max-w-[40ch] text-lead text-ink-2">{{ f.says }}</p>
          <p class="mt-4"><NuxtLink :to="f.to" class="site-link text-body">More about {{ f.label.charAt(0).toLowerCase() + f.label.slice(1).replace("aI", "AI") }}</NuxtLink></p>
        </div>
        <LazyAppPicture hydrate-never v-bind="PICTURES[f.to]!" />
      </li>
    </ol>

    <section class="border-y border-line bg-panel" aria-labelledby="yours">
      <div class="site-wide grid gap-x-14 gap-y-10 py-20 lg:grid-cols-3 lg:py-28">
        <div>
          <h2 id="yours" class="site-h2">Make it yours</h2>
          <p class="mt-4 text-body text-ink-2">What is missing can be added, and what you don't need stays off.</p>
        </div>
        <div>
          <h3 class="site-h3">Plugins</h3>
          <p class="mt-1.5 text-body text-ink-2">Jira, Azure DevOps, ServiceNow, GitHub, Slack and Teams, HackerOne, Bugcrowd, BloodHound, MITRE ATT&CK and more. Each one says what it wants to read, and gets nothing you haven't allowed.</p>
          <p class="mt-3"><NuxtLink to="/plugins" class="site-link text-body">See the plugins</NuxtLink></p>
        </div>
        <div>
          <h3 class="site-h3">Your own systems</h3>
          <p class="mt-1.5 text-body text-ink-2">Signed webhooks tell them what happened. A REST API and an MCP endpoint let them hand something in. The app takes on your name, colours and logo.</p>
          <p class="mt-3"><NuxtLink to="/docs/webhooks" class="site-link text-body">How webhooks work</NuxtLink></p>
        </div>
      </div>
    </section>

    <div class="pt-20 lg:pt-28">
      <LazyClosingBand hydrate-never title="Look around in it" text="The example data is a small energy company with eight engagements, from planned to closed.">
        <GoTo to="/self-host" variant="primary">Run it yourself</GoTo>
        <GoTo to="/docs/demo">What is in the example data</GoTo>
      </LazyClosingBand>
    </div>
  </div>
</template>
