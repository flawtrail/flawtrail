<script setup lang="ts">
import { SITE, SPONSORING } from "#about";
import { HIGH, WIDE, evening, eveningSays, placesOf } from "#site/utils/evening";

const { read, goal, levels, sponsors } = SPONSORS;
const lit = sponsors.length;
const at = placesOf(goal, lit);
/** Then they stand closer together, under the heading instead of beside it. */
const many = lit > 12;

const BUYS = [
  { title: "Fixing what you report", text: "A bug report takes minutes to write, and an evening to understand, fix and test on every system it runs on." },
  { title: "Staying safe to run", text: "Every Monday the packages and the finished images are checked for new vulnerabilities. When something is found, somebody has to be there and send out a new version." },
  { title: "The next part", text: "What people ask for, and what pentesters still have to do by hand. The changelog has what came last.", link: "What is new", to: "/changelog" },
];

usePage({
  title: `Sponsor the work on ${SITE.name}`,
  description: `${SITE.name} is free, with nothing held back for those who pay. Sponsors pay for more hours of work on it. See who they are, and what it costs to be one.`,
  name: "Sponsors",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-12 lg:pt-20">
      <h1 class="site-h1">Free to use. <br>Not free to make.</h1>
      <p class="mt-6 max-w-[56ch] text-lead text-ink-2">Everything in {{ SITE.name }} is there for everybody, and nothing is held back for those who pay. It is built in spare time, and sponsors pay for more hours of work on it.</p>
      <div class="mt-8 flex flex-wrap gap-3">
        <GoTo :to="SPONSORING.url" variant="primary">Sponsor on GitHub</GoTo>
        <GoTo to="#levels">What it costs</GoTo>
      </div>
    </section>

    <figure class="site-wide pb-20 lg:pb-28">
      <!-- Drawn by app/utils/evening.ts, from two numbers. -->
      <svg class="h-60 w-full rounded-2xl sm:h-auto" :viewBox="`0 0 ${WIDE} ${HIGH}`" preserveAspectRatio="xMidYMax slice" role="img" :aria-label="eveningSays(lit)" v-html="evening(goal, lit)" />
      <figcaption class="mt-4 max-w-[62ch] text-body text-ink-2">Every sponsor lights a window. <template v-if="lit < goal">There is a house for each of the first {{ goal }}<template v-if="!lit">, and nobody has moved in yet</template>.</template><template v-else-if="at.boats">The houses are full, so the next ones came by boat<template v-if="at.cabins">, and there are lights in the hills now</template>.</template></figcaption>
    </figure>

    <section :class="['site-wide grid gap-x-14 gap-y-10 pb-20 lg:pb-28', !many && 'lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]']" aria-labelledby="sponsors">
      <div>
        <h2 id="sponsors" class="site-h2">{{ lit ? (lit === 1 ? "One sponsor" : `${lit} sponsors`) : "Be the first" }}</h2>
        <p class="mt-4 max-w-[44ch] text-body text-ink-2">Sponsors who want to be seen are here, and in the README on GitHub.</p>
        <p class="mt-3 max-w-[44ch] text-body text-muted">As GitHub had it on {{ formatDate(read, { day: "numeric", month: "long", year: "numeric" }) }}. <NuxtLink to="/privacy#contributors" class="underline underline-offset-2 hover:text-ink">What we keep of you</NuxtLink></p>
      </div>
      <ul v-if="lit" :class="['grid', many ? 'grid-cols-3 gap-x-4 gap-y-7 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-7' : 'grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3']">
        <li v-for="s in sponsors" :key="s.id">
          <a :href="`https://github.com/${s.login}`" class="group flex flex-col items-start gap-3">
            <SizedImage v-if="s.picture" :src="`/pictures/sponsors/${s.picture}`" alt="" width="88" height="88" :dots="FACE" sizes="88px" :class="['bg-sunken object-cover', many ? 'size-16' : 'size-22', s.organisation ? 'rounded-xl' : 'rounded-full']" />
            <Avatar v-else :name="calledOf(s)" :size="many ? 64 : 88" aria-hidden="true" />
            <span :class="many ? 'text-sm font-semibold text-ink' : 'site-h3'" class="group-hover:text-accent group-hover:underline group-hover:decoration-1 group-hover:underline-offset-4 [overflow-wrap:anywhere]">{{ calledOf(s) }}</span>
          </a>
        </li>
      </ul>
      <a v-else :href="SPONSORING.url" class="group flex min-h-44 items-center gap-5 rounded-2xl border-2 border-dashed border-line-strong px-6 py-8 hover:border-accent sm:px-9">
        <span class="grid size-16 shrink-0 grid-cols-2 grid-rows-2 gap-1 rounded-md bg-[#1c1e39] p-1.5" aria-hidden="true"><span v-for="i in 4" :key="i" class="rounded-[2px] bg-[#34375c] transition-colors duration-300 group-hover:bg-[#ffd089]" /></span>
        <span><span class="site-h3 block">Your name or logo</span><span class="mt-1 block max-w-[38ch] text-body text-ink-2">With a link to your profile, for as long as you are a sponsor.</span></span>
      </a>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="levels">
      <div class="site-wide grid gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28">
        <div>
          <h2 id="levels" class="site-h2">What it costs</h2>
          <p class="mt-4 max-w-[44ch] text-body text-ink-2">You pay through GitHub and can stop at any time. It goes to <NuxtLink to="/about" class="site-link">Daniel Christensen</NuxtLink>, who makes {{ SITE.name }} and a few smaller open source tools.</p>
        </div>
        <div>
          <ul class="divide-y divide-line border-y border-line">
            <li v-for="l in levels" :key="`${l.dollars}${l.once}`" class="grid gap-x-10 gap-y-1 py-6 sm:grid-cols-[13rem_1fr] sm:items-baseline">
              <p class="flex items-baseline gap-2"><span class="font-display text-[2.25rem] font-extrabold leading-none tracking-[-0.045em] tabular-nums text-ink">${{ l.dollars }}</span><span class="text-body text-ink-2">{{ l.once ? "once" : "a month" }}</span></p>
              <p class="max-w-[52ch] text-body text-ink-2">{{ l.says }}</p>
            </li>
          </ul>
          <p class="mt-6"><GoTo :to="SPONSORING.url" variant="primary">Choose on GitHub</GoTo></p>
        </div>
      </div>
    </section>

    <section class="site-wide grid gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28" aria-labelledby="buys">
      <div>
        <h2 id="buys" class="site-h2 max-w-[14ch]">What the time goes to</h2>
        <p class="mt-4 max-w-[44ch] text-body text-ink-2">A sponsorship is a thank you, not an order: it buys no feature and no answer by a certain day. For those, <NuxtLink to="/pricing" class="site-link">see what we sell</NuxtLink>. That pays for {{ SITE.name }} too.</p>
      </div>
      <div class="divide-y divide-line border-y border-line">
        <div v-for="b in BUYS" :key="b.title" class="grid gap-x-10 gap-y-1 py-6 sm:grid-cols-[13rem_1fr]">
          <h3 class="site-h3">{{ b.title }}</h3>
          <div>
            <p class="max-w-[56ch] text-body text-ink-2">{{ b.text }}</p>
            <p v-if="b.link" class="mt-2"><NuxtLink :to="b.to!" class="site-link text-body">{{ b.link }}</NuxtLink></p>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
