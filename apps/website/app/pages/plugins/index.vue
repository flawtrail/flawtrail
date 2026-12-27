<script setup lang="ts">
import { SITE } from "#about";

const groups = await usePlugins();
const RULES = [
  { title: "It says what it wants", text: "Before you install a plugin you see what it asks to read, what it asks to change, and which addresses it wants to reach. It gets that and nothing else." },
  { title: "It runs shut in", text: "A plugin's code runs in a sandbox without files, network or database. What it may fetch, the app fetches for it, and only from the addresses you allowed." },
  { title: "It stays what you approved", text: "The file is signed or fixed by its fingerprint. If it changes, it stops until you have looked at it again." },
  { title: "It can be kept out", text: "Shut plugins out of a single engagement, and none of them will ever hear of it." },
];
const START = `pnpm plugin new plugins/my-plugin     # makes a folder with an example
pnpm plugin check plugins/my-plugin   # checks it, and says what it asks for
pnpm plugin build plugins/my-plugin   # one file, ready to install`;

usePage({
  title: "Plugins for scanners, tickets and bug bounties",
  description: `The official plugins for ${SITE.name}: Jira, Azure DevOps, ServiceNow, GitHub, Slack and Teams, HackerOne, Bugcrowd, BloodHound, more scanners, MITRE ATT&CK and planning. And how to write your own.`,
  name: "Plugins",
});
</script>

<template>
  <div>
    <section class="site-wide pb-12 pt-12 lg:pb-16 lg:pt-20">
      <h1 class="site-h1 max-w-[18ch]">Plugins, on a short lead</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">These come with {{ SITE.name }}. Turn on what you need. The rest stays out of the way, and out of your data.</p>
    </section>

    <section v-for="g in groups" :key="g.title" class="site-wide">
      <div class="grid gap-x-14 gap-y-4 border-t border-line py-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,9fr)]">
        <h2 class="site-h2 !text-2xl">{{ g.title }}</h2>
        <ul class="flex flex-col gap-7">
          <li v-for="p in g.links" :key="p.to" class="flex gap-4">
            <PluginMark :id="p.to.split('/').pop()!" />
            <div>
              <h3 class="site-h3"><NuxtLink :to="p.to" class="hover:text-accent hover:underline hover:decoration-1 hover:underline-offset-4">{{ p.label }}</NuxtLink></h3>
              <p class="mt-0.5 max-w-[62ch] text-body text-ink-2">{{ p.says }}</p>
            </div>
          </li>
        </ul>
      </div>
    </section>

    <section class="mt-10 border-y border-line bg-panel" aria-labelledby="rules">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="rules" class="site-h2 max-w-[24ch]">Somebody else's code, next to your findings</h2>
        <p class="mt-3 max-w-[62ch] text-body text-ink-2">A list of open vulnerabilities is the last thing you want a stranger's code to read. So the rules are strict, for the official ones too.</p>
        <div class="mt-10 grid gap-x-14 gap-y-9 sm:grid-cols-2">
          <div v-for="r in RULES" :key="r.title">
            <h3 class="site-h3">{{ r.title }}</h3>
            <p class="mt-1.5 max-w-[56ch] text-body text-ink-2">{{ r.text }}</p>
          </div>
        </div>
        <p class="mt-10"><NuxtLink to="/docs/plugins" class="site-link text-body">How trust works, and plugins from others</NuxtLink></p>
      </div>
    </section>

    <section class="site-wide grid items-start gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28" aria-labelledby="own">
      <div>
        <h2 id="own" class="site-h2">Write your own</h2>
        <p class="mt-4 text-body text-ink-2">A scanner only you use, a ticket system nobody else has, a check before a report goes out. A plugin is a little TypeScript, tested in the same sandbox it will run in.</p>
        <p class="mt-3 text-body text-ink-2">The kit is under the MIT licence, so yours can have any licence, or stay in the house.</p>
        <p class="mt-4"><NuxtLink to="/docs/plugin-development" class="site-link text-body">The guide to writing plugins</NuxtLink></p>
        <h3 class="site-h3 mt-10">Or have it made</h3>
        <p class="mt-1.5 text-body text-ink-2">Say in a sentence what it should do, and we write it for you. From {{ euros(PRICES.plugin) }}, paid once, and the code is yours. It is often cheaper if it may be open source.</p>
        <p class="mt-4"><NuxtLink to="/plugins/custom" class="site-link text-body">Custom plugins</NuxtLink></p>
      </div>
      <CommandBlock :code="START" label="the commands that start a plugin" />
    </section>
  </div>
</template>
