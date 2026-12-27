<script setup lang="ts">
import { SITE } from "#about";
import log from "#locales/en/log";

bringTexts("en", { log });
const t = useTexts("log");
const SAYS = [
  { title: t("answers.yes.title"), text: "Something was running then, on that address or from it." },
  { title: t("answers.working.title"), text: "Something was running. Without an address it can't say more." },
  { title: t("answers.other.title"), text: "The team was busy with something else." },
  { title: t("answers.maybe.title"), text: "An entry has no end time, so it may still have been running." },
  { title: t("answers.nothing.title"), text: "And it shows what came last before that time, and first after it." },
];
const FILLED = [
  { title: "From your terminal", text: "Put flawtrail run -- in front of a command. It runs as always, and is in the log with its target, its times and how it went.", more: { to: "/features/your-own-tools", label: "The command line tool" } },
  { title: "By agents and tools", text: "An agent logs what it runs under its own name, over MCP or the REST API. Sent twice, it is there once." },
  { title: "From the log you keep now", text: "Bring in a CSV file with the columns you have. You see what was understood before anything is saved, and can take the file back." },
  { title: "By hand", text: "The form stays open with the same tool, target and address, so the next entry is only a command." },
];

usePage({
  title: "An activity log for pentests: was that you?",
  description: "Log who ran which tool against what, when and from which address. When a customer asks about an alert, give the time and the time zone and see whether it was your team.",
  name: "The activity log", under: { name: "Features", path: "/features" }, picture: "log",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[18ch]">Know what you ran, and when</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">Two weeks after a scan somebody finds it in their logs, and it looks like an attack. The activity log has every command that matters, with the tool, the target, the address it came from and the person or agent behind it.</p>
    </section>
    <section class="site-wide pb-20 lg:pb-28">
      <LazyAppPicture hydrate-never name="log" focus="left bottom" alt="The activity log of an engagement: what people and agents ran, day by day, with the command and what came of it" />
    </section>

    <section class="border-y border-line bg-panel [--sk-bg:var(--sk-panel)]" aria-labelledby="asked">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="asked" class="site-h2">“Was that you?”</h2>
        <p class="mt-4 max-w-[62ch] text-body text-ink-2">Give the time in the alert, and whose clock it was. Many logs are in UTC, and an hour's difference is the usual reason for a wrong answer. Try both here.</p>
        <LazyWasThatYou hydrate-on-visible class="mt-10" />
      </div>
    </section>

    <section class="site-wide grid items-center gap-x-14 gap-y-10 py-20 lg:grid-cols-2 lg:py-28" aria-labelledby="says">
      <div>
        <h2 id="says" class="site-h2">Five answers, and one warning</h2>
        <TermList class="mt-6" :items="SAYS" />
        <p class="mt-5 max-w-[56ch] text-body text-ink-2">It knows what is in the log and nothing else. If it finds nothing, it tells you to ask the team before you say that it wasn't you.</p>
      </div>
      <LazyAppPicture hydrate-never name="asked" alt="The question in the app: a day, a time and a time zone, and the answer that Sofie Lund was running testssl.sh then" />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="filled">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="filled" class="site-h2">Nobody has to type all of it</h2>
        <FeatureList class="mt-8" :items="FILLED" />
      </div>
    </section>

    <section class="site-wide grid gap-x-14 gap-y-12 py-20 lg:grid-cols-2 lg:py-28">
      <div class="min-w-0">
        <h2 class="site-h2">Passwords in a command</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">A command often has a secret in it. {{ SITE.name }} tells you when it sees one, and takes out only that when you say so.</p>
        <p class="mt-5 rounded-xl border border-line bg-panel px-5 py-4 font-mono text-[0.8125rem] leading-6 text-ink-2"><span class="block whitespace-nowrap">curl -u test:<del class="bg-attention/15 text-ink decoration-attention">Vinter-2026!</del> $API</span><span class="block whitespace-nowrap">curl -u test:<ins class="bg-accent-soft text-accent no-underline">…</ins> $API</span></p>
      </div>
      <div>
        <h2 class="site-h2">It stays with the team</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">System owners and customers don't see the log, not even that there is one, and plugins can't read it. If it belongs in the report, put it there. The commands are left out until you turn them on.</p>
        <p class="mt-4"><NuxtLink to="/docs/activity-log" class="site-link text-body">How the activity log works</NuxtLink></p>
      </div>
    </section>
    <FeatureNext />
  </div>
</template>
