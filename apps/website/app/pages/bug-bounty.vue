<script setup lang="ts">
import { SITE } from "#about";

const WAY = [
  { title: "It arrives", text: "A report your programme accepted comes in within minutes, once, with its text, severity and a link back. New ones that nobody has looked at stay where they are, unless you want them." },
  { title: "Somebody places it", text: "It waits in the shared inbox until a person has said which system and engagement it belongs to. Or let all of them go to one engagement you keep for the bounty." },
  { title: "It is a finding like the others", text: "With an owner, a deadline and a place in your numbers. The team sees who reported it and how far it is on the platform. The owner of the system doesn't." },
  { title: "It is tested again", text: "A tester tries the fix. If you turned it on, the platform gets a note that only your team can read, and a tester can mark the report resolved from the finding." },
];
const NEVER = ["Close a report", "Write to a researcher", "Pay a bounty", "Tell the platform about your other findings"];
const HUNT = [
  { title: "See what to do next", text: "Questions from a triager, fixes that don't work and reports you haven't tried for weeks are in one list, for every programme you hunt in." },
  { title: "Read what they wrote", text: "HackerOne's side of the conversation arrives in the discussion of the finding. Bugcrowd only says that somebody wrote." },
  { title: "Submit the next one", text: "The platform's form is filled in from your finding and its proof, and says what is missing before a triager has to ask." },
  { title: "Let agents do the legwork", text: "They read the rules, check old reports again and get new ones ready. You read everything before it goes to a programme." },
];

usePage({
  title: "HackerOne and Bugcrowd reports next to your pentests",
  description: `Bring triaged reports from HackerOne and Bugcrowd into ${SITE.name}, give them an owner and a deadline, and retest the fix like any other finding.`,
  name: "Bug bounty", picture: "bounty",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[20ch]">Your bug bounty and your pentests, in one list</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">It is the same system with the same owner, whether a hired tester found the vulnerability or somebody on HackerOne or Bugcrowd did. Whoever fixes it shouldn't need three accounts to see what is left.</p>
      <div class="mt-8 flex flex-wrap gap-3">
        <GoTo to="/plugins/hackerone" variant="primary">The plugin for HackerOne</GoTo>
        <GoTo to="/plugins/bugcrowd" variant="primary">The plugin for Bugcrowd</GoTo>
      </div>
    </section>
    <section class="site-wide pb-20 lg:pb-28">
      <LazyAppPicture hydrate-never name="bounty" focus="50% top" alt="The shared inbox with reports from a bug bounty, each waiting for somebody to say where it belongs" />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="way">
      <div class="site-wide grid gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28">
        <h2 id="way" class="site-h2">From a stranger's report to a tested fix</h2>
        <StepTrail :steps="WAY" />
      </div>
    </section>

    <section class="site-wide grid gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28" aria-labelledby="never">
      <div>
        <h2 id="never" class="site-h2">What they never do on their own</h2>
        <p class="mt-4 max-w-[46ch] text-body text-ink-2">A programme lives from how you treat the people who report to it. That part stays with you.</p>
        <p class="mt-4 max-w-[46ch] text-body text-ink-2">Not on a platform? Anyone can report to you on <NuxtLink to="/vdp" class="site-link">a page of your own</NuxtLink>.</p>
      </div>
      <ul class="divide-y divide-line self-start border-y border-line">
        <li v-for="n in NEVER" :key="n" class="py-3.5 text-body text-ink">{{ n }}</li>
      </ul>
    </section>

    <section class="mb-20 border-y border-line bg-panel lg:mb-28" aria-labelledby="hunt">
      <div class="site-wide py-20 lg:py-28">
        <div class="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
          <div>
            <h2 id="hunt" class="site-h2">Or are you the one who hunts?</h2>
            <p class="mt-4 max-w-[46ch] text-body text-ink-2">Then a programme is an engagement, and a report is a finding. The plugin Bug bounty follows all of them with your own account.</p>
            <p class="mt-6"><GoTo to="/plugins/bounty">The plugin for hunters</GoTo></p>
          </div>
          <dl class="grid gap-x-14 gap-y-9 sm:grid-cols-2">
            <div v-for="h in HUNT" :key="h.title">
              <dt class="site-h3">{{ h.title }}</dt>
              <dd class="mt-1.5 max-w-[56ch] text-body text-ink-2">{{ h.text }}</dd>
            </div>
          </dl>
        </div>
        <LazyAppPicture hydrate-never class="mt-14" name="hunting" focus="40% top" alt="The Bug bounty page with what there is to do, and every report with its status and what it paid" />
      </div>
    </section>

    <LazyClosingBand hydrate-never title="Start with one programme" text="The plugins come along. You need a token from the platform.">
      <GoTo to="/self-host" variant="primary">Run it yourself</GoTo>
      <GoTo to="/docs/plugins">How plugins are kept in check</GoTo>
    </LazyClosingBand>
  </div>
</template>
