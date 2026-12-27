<script setup lang="ts">
import { SITE } from "#about";
import { HOME_EN } from "#site/texts/home";

const groups = await usePlugins();
/** What a group looks like in the app. The ones without a picture stand together, below the others. */
const SEEN: Record<string, { name: string; alt: string }> = {
  "Tickets and messages": { name: "jira", alt: HOME_EN.plugins.seen.jira.alt },
  "Bug bounty": { name: "hunting", alt: HOME_EN.plugins.seen.bounty.alt },
  Scanners: { name: "scanners", alt: HOME_EN.plugins.seen.scanners.alt },
  Findings: { name: "matrix", alt: "The ATT&CK page of an engagement: the techniques of its findings, sorted by tactic" },
  Tools: { name: "planner", alt: "The planner: who tests what over the next months, who is away, and a warning that somebody is booked then" },
};
const shown = computed(() => groups.value.filter((g) => SEEN[g.title]));
const others = computed(() => groups.value.filter((g) => !SEEN[g.title]));

const RULES = [
  { title: "It runs shut in", text: "A plugin's code runs in a sandbox without files, network or database. What it may fetch, the app fetches for it, and only from the addresses you allowed." },
  { title: "It stays what you approved", text: "The file is signed or fixed by its fingerprint. If it changes, it stops until you have looked at it again." },
  { title: "It can be kept out", text: "Shut plugins out of a single engagement, and none of them will ever hear of it." },
];
const NEWER = [
  { title: "They come when they are ready", text: "New versions arrive through a signed list, also between two versions of the app. The signature is checked every time." },
  { title: "You see what is new", text: "Look at what has changed first. If a version asks for more than the one you have, that is marked, and nothing changes before you say yes." },
  { title: "And you can go back", text: "The last ten versions you used are kept. A version that turns out to be harmful is withdrawn, and stops wherever the list is read." },
];
const START = `pnpm plugin new plugins/my-plugin     # makes a folder with an example
pnpm plugin check plugins/my-plugin   # checks it, and says what it asks for
pnpm plugin build plugins/my-plugin   # one file, ready to install`;

usePage({
  title: "Plugins for scanners, tickets and bug bounties",
  description: `The official plugins for ${SITE.name}: Jira, Azure DevOps, ServiceNow, GitHub, Slack and Teams, HackerOne, Bugcrowd, BloodHound, more scanners, MITRE ATT&CK and planning. And how to write your own.`,
  name: "Plugins", picture: "hunting",
});
</script>

<template>
  <div>
    <section class="site-wide pb-12 pt-12 lg:pb-16 lg:pt-20">
      <h1 class="site-h1 max-w-[18ch]">Plugins, on a short lead</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">These come with {{ SITE.name }}. Turn on what you need. The rest stays out of the way, and out of your data.</p>
    </section>

    <section v-for="(g, i) in shown" :key="g.title" class="site-wide" :aria-labelledby="`group-${i}`">
      <div class="grid items-start gap-x-14 gap-y-8 border-t border-line py-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-20">
        <div>
          <h2 :id="`group-${i}`" class="site-h2 !text-2xl">{{ g.title }}</h2>
          <PluginList class="mt-7" :plugins="g.links" />
        </div>
        <AppPicture v-bind="SEEN[g.title]!" plain :class="['lg:sticky lg:top-24', SEEN[g.title]!.name === 'jira' && 'mx-auto w-full max-w-md']" />
      </div>
    </section>
    <section v-for="g in others" :key="g.title" class="site-wide">
      <div class="grid gap-x-14 gap-y-6 border-t border-line py-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <h2 class="site-h2 !text-2xl">{{ g.title }}</h2>
        <PluginList :plugins="g.links" />
      </div>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="rules">
      <div class="site-wide py-20 lg:py-28">
        <div class="grid items-center gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)]">
          <div>
            <h2 id="rules" class="site-h2 max-w-[20ch]">Somebody else's code, next to your findings</h2>
            <p class="mt-4 max-w-[54ch] text-body text-ink-2">A list of open vulnerabilities is the last thing you want a stranger's code to read. So you see what a plugin wants before you install it, it gets that and nothing else, and the rules are the same for the official ones.</p>
            <div v-for="r in RULES" :key="r.title" class="mt-6">
              <h3 class="site-h3">{{ r.title }}</h3>
              <p class="mt-1 max-w-[54ch] text-body text-ink-2">{{ r.text }}</p>
            </div>
            <p class="mt-7"><NuxtLink to="/docs/plugins" class="site-link text-body">How trust works, and plugins from others</NuxtLink></p>
          </div>
          <LazyAppPicture hydrate-never name="permissions" :alt="HOME_EN.plugins.may.alt" class="mx-auto w-full max-w-lg" />
        </div>
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="asks">
      <h2 id="asks" class="site-h2">What each of them asks for</h2>
      <p class="mt-4 max-w-[62ch] text-body text-ink-2">Taken from the plugins themselves. Some of them only read a file you give them, and ask for nothing at all.</p>
      <PluginAsks class="mt-8" />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="newer">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="newer" class="site-h2">New versions, without a new {{ SITE.name }}</h2>
        <FeatureList class="mt-8" :items="NEWER" />
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="own">
      <h2 id="own" class="site-h2">Write your own</h2>
      <div class="mt-4 grid gap-x-14 gap-y-3 md:grid-cols-2">
        <p class="max-w-[56ch] text-body text-ink-2">A scanner only you use, a ticket system nobody else has, a check before a report goes out. A plugin is a little TypeScript, tested in the same sandbox it will run in.</p>
        <p class="max-w-[56ch] text-body text-ink-2">This function sends a finding to an address of yours. It is from the plugin Example, as it is in the source code.</p>
      </div>
      <PluginCode class="mt-8" :notes="HOME_EN.plugins.write.notes" label="A function of the example plugin" />
      <div class="mt-14 grid items-start gap-x-14 gap-y-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div class="min-w-0">
          <h3 class="site-h3">Begin with a copy of it</h3>
          <CommandBlock class="mt-4" :code="START" label="the commands that start a plugin" />
          <p class="mt-4 max-w-[60ch] text-body text-ink-2">The kit is under the MIT licence, so yours can have any licence, or stay in the house. <NuxtLink to="/docs/plugin-development" class="site-link">The guide to writing plugins</NuxtLink></p>
        </div>
        <div>
          <h3 class="site-h3">Or have it made</h3>
          <p class="mt-2 max-w-[48ch] text-body text-ink-2">Say in a sentence what it should do, and we write it for you. From {{ euros(PRICES.plugin) }}, paid once, and the code is yours. It is often cheaper if it may be open source.</p>
          <p class="mt-4"><NuxtLink to="/plugins/custom" class="site-link text-body">Custom plugins</NuxtLink></p>
        </div>
      </div>
    </section>
  </div>
</template>
