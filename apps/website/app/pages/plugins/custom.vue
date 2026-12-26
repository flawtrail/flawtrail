<script setup lang="ts">
import { Plug } from "@lucide/vue";
import { SITE } from "#about";

const NEAR = ["One thing happens, and one ticket, message or file goes out", "The other system has an API, and somebody has described it", "It shows up where plugins already do, as a button or a panel"];
const MORE = ["What changes over there has to come back too", "It has a screen of its own, with tables and forms", "It reads files from a scanner, in a format nobody has described", "It talks to several systems"];
const WAY = [
  { title: "You write to us", text: "The sentence above is enough to begin with. We ask about the rest." },
  { title: "You get a price, and the list of what it will ask for", text: "Both before anything is made. If you say no, you owe nothing." },
  { title: "We write it and test it", text: "In the same sandbox it will run in, with made-up findings. From you we need a test account or an example file for the other system, and never a real finding." },
  { title: "You install one file", text: "An administrator reads what it asks for and approves it, or doesn't. From then on it is yours." },
];
const YOURS = [
  { title: "The code", text: "All of it, with its tests, under any licence you like. Keep it in the house or give it to everybody." },
  { title: "No bill next month", text: "You pay once. The plugin runs in your own installation and never calls us." },
  { title: "The same short lead", text: "It gets what you approved and nothing more, like every other plugin. That we wrote it makes no difference." },
  { title: "It doesn't do what we agreed on?", text: "Then we put it right, and that costs you nothing." },
  { title: "You want it changed later", text: "Ask us for a price, or change it yourselves. It is a little TypeScript." },
  { title: "We host it for you", text: "Then it works the same way. Approving it is still up to you." },
];

usePage({
  title: `Custom plugins, made for you from ${euros(PRICES.plugin)}`,
  description: `Tell us in a sentence what ${SITE.name} should do with your ticket system, scanner or chat. We write the plugin from ${euros(PRICES.plugin)}, paid once, and the code is yours.`,
  name: "Custom plugins", under: { name: "Plugins", path: "/plugins" },
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[16ch]">A plugin made for you</h1>
      <p class="mt-6 max-w-[58ch] text-lead text-ink-2">Your ticket system isn't on the list, or your scanner is one that only you have. Fill in the sentence, and we write the plugin that does it, from {{ euros(PRICES.plugin) }}.</p>
    </section>
    <section class="site-wide pb-20 lg:pb-28" aria-label="What your plugin should do">
      <PluginWish />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="way">
      <div class="site-wide grid gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28">
        <h2 id="way" class="site-h2">From a sentence to a file you install</h2>
        <StepTrail :steps="WAY" />
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="price">
      <h2 id="price" class="site-h2">What decides the price</h2>
      <p class="mt-4 max-w-[58ch] text-body text-ink-2">{{ euros(PRICES.plugin) }} is for a small one. How much more it gets depends on what the plugin has to do, not on how many of you will use it.</p>
      <div class="mt-10 grid gap-x-14 gap-y-10 md:grid-cols-2">
        <div v-for="side in [{ title: `Close to ${euros(PRICES.plugin)}`, all: NEAR }, { title: 'More than that', all: MORE }]" :key="side.title">
          <h3 class="site-h3">{{ side.title }}</h3>
          <ul class="mt-3 divide-y divide-line border-y border-line"><li v-for="t in side.all" :key="t" class="py-3.5 text-body text-ink-2">{{ t }}</li></ul>
        </div>
      </div>
      <div id="open-source" class="mt-20 grid scroll-mt-24 items-center gap-x-14 gap-y-10 lg:mt-28 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
        <div>
          <h2 class="site-h2">Often cheaper as open source</h2>
          <p class="mt-4 max-w-[58ch] text-body text-ink-2">If others may use the plugin too, we put it on the list for everybody and often ask less for making it. Tell us when you write, and you get both prices.</p>
          <p class="mt-3 max-w-[58ch] text-body text-ink-2">You paid for it, so you can be seen for it. If you want, your name, your logo and a link to you stand on the plugin's page. If you'd rather not, nobody is named.</p>
          <p class="mt-3 max-w-[58ch] text-body text-ink-2">Only the plugin becomes public. Your addresses, keys and findings are in your own installation, and never in its code.</p>
        </div>
        <figure>
          <div class="rounded-2xl border border-line bg-panel shadow-[0_24px_60px_-32px_rgb(40_30_110/0.35)] dark:shadow-none">
            <div class="flex gap-4 px-6 pb-6 pt-7 sm:px-7">
              <span class="grid size-11 shrink-0 place-items-center rounded-[22%] bg-accent text-white"><Plug :size="22" aria-hidden="true" /></span>
              <div>
                <p class="site-h3">Risk register</p>
                <p class="mt-0.5 text-body text-ink-2">Writes down every released finding, with who fixes it and by when.</p>
              </div>
            </div>
            <div class="flex items-center gap-3 border-t border-line px-6 py-4 sm:px-7">
              <svg viewBox="0 0 24 24" class="size-7 shrink-0" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#0f6b5c" /><path d="M4.5 15.5c2.5-6 4.5-6 7-1.5s4.5 3.5 8-4.5" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" /></svg>
              <p class="text-body text-ink-2">Paid for by <span class="font-semibold text-ink underline decoration-line-strong underline-offset-4">Nordlys Energi</span></p>
            </div>
          </div>
          <figcaption class="mt-3 text-sm text-muted">How it could look. The plugin and the company are made up.</figcaption>
        </figure>
      </div>
    </section>

    <section class="border-t border-line bg-panel" aria-labelledby="yours">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="yours" class="site-h2">Afterwards it is yours</h2>
        <FeatureList class="mt-10" :items="YOURS" />
      </div>
    </section>

    <div class="border-t border-line pt-20 lg:pt-28">
      <LazyClosingBand hydrate-never title="Rather write it yourself?" text="The kit is free and starts you off with an example. Claude Code can write the plugin with you.">
        <GoTo to="/docs/plugin-development" variant="primary">How to write a plugin</GoTo>
        <GoTo to="/plugins">See the official ones</GoTo>
      </LazyClosingBand>
    </div>
  </div>
</template>
