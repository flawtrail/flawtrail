<script setup lang="ts">
import { REPOSITORIES, SITE } from "#about";

const { read, people } = CONTRIBUTORS;
const alone = people.length === 1;
const number = people.length.toLocaleString("en-GB");
// With many, the first ones say what they did, and the rest stand closer.
const first = people.length > 24 ? people.slice(0, 12) : people;
const rest = people.slice(first.length);

const HELP = [
  { title: "Report a bug", text: "Say what happened, and what you expected instead. Leave out real findings and names.", link: "Write a bug report", to: `${SITE.repository}/issues/new?template=bug.yml` },
  { title: "Improve a guide", text: "Did a guide leave you with a question? Write the answer into it for the next reader. Every guide has a link at the end to change it.", link: "All guides", to: "/docs" },
  { title: "Share a report theme", text: "Made a report look good? The app takes your company out of the theme and saves a file that others can use.", link: "How to share a theme", to: "/docs/themes#share-a-theme" },
  { title: "Write a plugin", text: "For the scanner or the ticket system that isn't there yet. It is a little TypeScript, and an example to start from.", link: "The guide to writing plugins", to: "/docs/plugin-development" },
  { title: "Pay for the time", text: "From $2 a month on GitHub. It buys the evenings that the rest is made in.", link: "How sponsoring works", to: "/sponsors" },
  { title: "Change the app", text: "Just send a small fix. If it is something new, open an issue first, so that you don't build what doesn't fit.", link: "Get the source running", to: "/docs/contributing#get-it-running" },
];

usePage({
  title: "Contributors: everybody who helped",
  description: `The people who made ${SITE.name} better, with code, plugins, report themes, guides and bug reports. And what you can do to stand beside them.`,
  name: "Contributors",
  people,
});
</script>

<template>
  <div>
    <section class="site-wide grid items-center gap-x-14 gap-y-12 pb-20 pt-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:pb-28 lg:pt-20">
      <div>
        <h1 class="site-h1 max-w-[12ch]">Everybody who&nbsp;helped</h1>
        <p class="mt-6 max-w-[50ch] text-lead text-ink-2">Anybody can read the code of {{ SITE.name }}, make it better and send the change back. The next place on the trail is free.</p>
        <div class="mt-8 flex flex-wrap gap-3">
          <GoTo to="/docs/contributing" variant="primary">Take part</GoTo>
          <GoTo to="#help">What you can do</GoTo>
        </div>
      </div>
      <PeopleTrail :people="people" to="#help" class="mx-auto w-full max-w-[17rem] sm:max-w-[21rem] lg:mr-6 lg:max-w-[25rem]" />
    </section>

    <section class="site-wide grid gap-x-14 gap-y-10 pb-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:pb-28" aria-labelledby="people">
      <div>
        <h2 id="people" class="site-h2">{{ alone ? "One person so far" : `${number} people so far` }}</h2>
        <div class="mt-4 flex max-w-[44ch] flex-col gap-3 text-body text-ink-2">
          <p>We count commits in <template v-for="(r, i) in REPOSITORIES" :key="r.name">{{ i ? " and " : "" }}<a :href="`https://github.com/${r.name}`" class="site-link">{{ r.name }}</a></template>, and bug reports that led to a fix. The folders say what a commit was about.</p>
          <p>Good questions, ideas and reviews help too, but we have no fair way to count them.</p>
          <p class="text-muted">As GitHub had it on {{ formatDate(read, { day: "numeric", month: "long", year: "numeric" }) }}. <NuxtLink to="/privacy#contributors" class="underline underline-offset-2 hover:text-ink">Don't want to be listed?</NuxtLink></p>
        </div>
      </div>
      <div>
        <ul :class="['grid gap-x-10 gap-y-8', first.length > 3 && 'sm:grid-cols-2']">
          <li v-for="p in first" :key="p.id" class="flex gap-4">
            <PersonFace :person="p" :size="alone ? 72 : 52" lazy class="mt-0.5 self-start" />
            <div class="min-w-0">
              <h3 class="site-h3 [overflow-wrap:anywhere]"><a :href="`https://github.com/${p.login}`" class="hover:text-accent hover:underline hover:decoration-1 hover:underline-offset-4">{{ nameOf(p) }}</a></h3>
              <p class="max-w-[46ch] text-body text-ink-2">{{ saysOf(p) }}</p>
            </div>
          </li>
        </ul>
        <template v-if="rest.length">
          <h3 class="site-h3 mt-14 border-t border-line pt-8">And {{ rest.length.toLocaleString("en-GB") }} more</h3>
          <ul class="mt-5 flex flex-wrap gap-x-5 gap-y-1">
            <li v-for="p in rest" :key="p.id" class="max-w-full">
              <a :href="`https://github.com/${p.login}`" :title="saysOf(p)" class="flex items-center gap-2 py-1.5 text-sm text-ink-2 hover:text-accent hover:underline hover:underline-offset-3"><PersonFace :person="p" :size="26" lazy /><span class="truncate">{{ nameOf(p) }}</span></a>
            </li>
          </ul>
        </template>
      </div>
    </section>

    <section class="border-t border-line bg-panel" aria-labelledby="help">
      <div class="site-wide grid gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28">
        <div>
          <h2 id="help" class="site-h2 max-w-[14ch]">What you can do</h2>
          <p class="mt-4 max-w-[44ch] text-body text-ink-2">Most of it needs no code. Found a security hole? <NuxtLink to="/docs/security" class="site-link">Tell us in private</NuxtLink> instead.</p>
        </div>
        <div class="divide-y divide-line border-y border-line">
          <div v-for="h in HELP" :key="h.title" class="grid gap-x-10 gap-y-1 py-6 sm:grid-cols-[13rem_1fr]">
            <h3 class="site-h3">{{ h.title }}</h3>
            <div>
              <p class="max-w-[56ch] text-body text-ink-2">{{ h.text }}</p>
              <p class="mt-2"><NuxtLink :to="h.to" class="site-link text-body">{{ h.link }}</NuxtLink></p>
            </div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
