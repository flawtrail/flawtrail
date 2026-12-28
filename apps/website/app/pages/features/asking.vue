<script setup lang="ts">
import { SITE } from "#about";

const STANDS = [
  { title: "With the security team", text: "You have it. They can still change it or take it back." },
  { title: "Waiting for you", text: "You asked something back. They answer in the same place, and it returns to your list." },
  { title: "Planned", text: "They see the days and who leads the test. The engagement opens for them when its report is delivered." },
  { title: "Declined", text: "You can't do it, and you had to say why." },
];
const AGAIN = [
  { title: "Repeat test", text: "The same form, filled in from last time. They say what has changed, and take away what no longer fits." },
  { title: "A rhythm for each system", text: "Say how often a system is tested. When it is time, its owner and the lead of the last test get one reminder." },
  { title: "Custom questions", text: "Add what you always have to ask for. Some can be for customers only, and others only for your own people." },
];

usePage({
  title: "Let system owners and customers ask for a pentest",
  description: "Whoever has a system asks for a test, says what is new and when it is needed. You ask back, see who is free and plan it, with the scope and open findings from last time.",
  name: "Asking for a test", under: { name: "Features", path: "/features" }, picture: "asking",
});
</script>

<template>
  <div>
    <section class="site-wide pb-14 pt-12 lg:pb-20 lg:pt-20">
      <h1 class="site-h1 max-w-[17ch]">They ask, and you can start planning</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">Whoever runs a system knows first that something new is coming. They ask for the test in {{ SITE.name }}, in their own words, and the test begins with what they wrote.</p>
    </section>

    <section class="site-wide pb-20 lg:pb-28" aria-label="An example">
      <RequestToPlan />
    </section>

    <section class="site-wide grid items-center gap-x-14 gap-y-10 pb-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,7fr)] lg:pb-28" aria-labelledby="planned">
      <div>
        <h2 id="planned" class="site-h2">Planned on the same page</h2>
        <p class="mt-4 max-w-[52ch] text-body text-ink-2">Choose the days, the lead and the testers, and you see beside each name whether they are free. Was the system tested before? Then choose what comes along from that test.</p>
        <p class="mt-3 max-w-[52ch] text-body text-ink-2">What was asked for stays on the engagement, for the team. It is never in the report on its own.</p>
      </div>
      <LazyAppPicture hydrate-never name="plan" alt="A request is planned: the days in February, Aisha Rahman as the lead, two testers who are free, and what comes along from the last test" />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="stands">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="stands" class="site-h2">They see where it stands</h2>
        <p class="mt-4 max-w-[52ch] text-body text-ink-2">So nobody has to write to ask if you got it.</p>
        <div class="mt-10 grid items-start gap-x-14 gap-y-10 lg:grid-cols-2">
          <LazyAppPicture hydrate-never plain name="waits" alt="What Erik Dahl sees: his request waits for him, with the question from Ingrid Solberg and the answer he writes" />
          <TermList narrow :items="STANDS" />
        </div>
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="again">
      <h2 id="again" class="site-h2">The next one is quicker</h2>
      <FeatureList class="mt-8" :items="AGAIN" />
    </section>

    <section class="site-wide grid gap-x-14 gap-y-12 pb-20 lg:grid-cols-2 lg:pb-28">
      <div>
        <h2 class="site-h2">A worry is a secret too</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">The email says that something waits, and never what somebody is worried about. A customer sees its own systems and requests, and nothing that says there are other customers.</p>
      </div>
      <div>
        <h2 class="site-h2">People decide</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">An AI agent can't plan a test or decline one. And all of this is off until an administrator turns it on, for your own people, for customers, or for both.</p>
        <p class="mt-4"><NuxtLink to="/docs/asking" class="site-link text-body">How asking for a test works</NuxtLink></p>
      </div>
    </section>
    <FeatureNext />
  </div>
</template>
