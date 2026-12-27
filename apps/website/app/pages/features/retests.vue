<script setup lang="ts">
const WAY = [
  { title: "Released", text: "The report is delivered, and the owner of each system gets its findings. Every one has a deadline that follows from its severity." },
  { title: "Somebody is on it", text: "The owner says who fixes it, and links the ticket. With the plugins for Jira, Azure DevOps, ServiceNow and GitHub Issues the ticket makes itself, and its status comes back. Another one shows the pull request with the fix." },
  { title: "Ready to try again", text: "One button asks for a retest. The testers see it in their list, with what the owner says was changed." },
  { title: "Tried", text: "A tester does it again and writes down what happened, with proof. If it held, the finding is resolved. If not, it is open again, and the owner sees why." },
];

usePage({
  title: "Track pentest fixes, deadlines and retests",
  description: "System owners see their own findings and what is due, ask for a retest with one button, and accept a risk only with a reason and an end date. A finding closes when a tester has tried again.",
  name: "Fixes and retests", under: { name: "Features", path: "/features" }, picture: "owner",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[18ch]">The report isn't the end of it</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">Whoever owns a system signs in and sees its findings, what is due, and what the testers said. No attachment, and no spreadsheet to keep up to date.</p>
    </section>
    <section class="site-wide pb-20 lg:pb-28">
      <LazyAppPicture hydrate-never name="owner" focus="45% top" alt="A system owner's home: open findings with deadlines, their systems and the latest activity" />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="way">
      <div class="site-wide grid gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28">
        <h2 id="way" class="site-h2">The way to closed</h2>
        <!-- The finding's own trail: red, amber, amber, green. -->
        <ol class="relative flex flex-col gap-9 before:absolute before:bottom-6 before:left-[0.4375rem] before:top-3 before:w-0.5 before:bg-line">
          <li v-for="(w, i) in WAY" :key="w.title" class="relative pl-9">
            <span class="absolute left-0 top-1.5 size-4 rounded-full ring-4 ring-panel" :style="{ background: `var(--sk-mark-${['found', 'fixing', 'fixing', 'fixed'][i]})` }" aria-hidden="true" />
            <h3 class="site-h3">{{ w.title }}</h3>
            <p class="mt-1 max-w-[62ch] text-body text-ink-2">{{ w.text }}</p>
          </li>
        </ol>
      </div>
    </section>

    <section class="site-wide grid gap-x-14 gap-y-12 py-20 lg:grid-cols-2 lg:py-28">
      <div>
        <h2 class="site-h2">Risks that run out</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">Sometimes a fix has to wait. Accepting the risk takes a reason and an end date, no later than you allow. After that date the finding is open again, by itself.</p>
      </div>
      <div>
        <h2 class="site-h2">Only their own</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">An owner sees released findings for their systems. Drafts, internal notes and what others have to fix aren't there. Not in a list, not in the search, and not as a number.</p>
      </div>
    </section>

    <section class="site-wide pb-20 lg:pb-28">
      <LazyAppPicture hydrate-never name="retests" focus="50% top" alt="The list of retests: findings that owners say are fixed, waiting for a tester" />
      <p class="mt-6 max-w-[68ch] text-body text-ink-2">Everyone hears about what waits for them by email, if they want to: a deadline that comes closer, a retest, a comment. The email says how many and where. It names the findings only if you allow it.</p>
    </section>
    <FeatureNext />
  </div>
</template>
