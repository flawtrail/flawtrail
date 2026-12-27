<script setup lang="ts">
import { SITE } from "#about";

const LINK = [
  "One delivered version as PDF, and nothing else: no names, no findings, no other versions",
  "Its own password, shown to you once",
  "A last day, 90 days away at most, and you can end it before that",
  "You see how often it was downloaded, and get an email the first time",
];
const LOCKED = [
  { title: "In the file, and gone from here", items: ["Findings, their earlier versions and retests", "Evidence, screenshots and other files", "Comments, the journal, checklists and scope", "The report and every PDF you delivered"] },
  { title: "Can still be read", items: ["How many findings there were, of which severity", "When they were due and when they were fixed", "The title, the systems, the dates and the team", "Who locked it away, when and why"] },
];
/** Made up, with the form of a real one: seven groups of five, without letters that look alike. */
const PASSPHRASE = ["7kq4m", "x9twp", "h3drv", "c6yfn", "2bjge", "m8ktx", "w4pqh"];

usePage({
  title: "Pentest reports with a password, by link, or locked away",
  description: "Put a password on every pentest PDF, share one version by a link that ends, keep customers apart on the server, and lock old engagements away in one encrypted file.",
  name: "Keeping reports safe", under: { name: "Features", path: "/features" }, picture: "share",
});
</script>

<template>
  <div>
    <section class="site-wide pb-14 pt-12 lg:pb-20 lg:pt-20">
      <h1 class="site-h1 max-w-[19ch]">A report shows somebody the way in</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">So it matters who gets it, how it gets there and how long it lies around. The easiest way is to send nothing: customers and owners sign in and read it here. These are for when that isn't enough.</p>
    </section>

    <section class="site-wide grid items-center gap-x-14 gap-y-10 pb-24 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)] lg:pb-32" aria-labelledby="link">
      <div>
        <h2 id="link" class="site-h2">A link for the auditor</h2>
        <p class="mt-4 max-w-[52ch] text-body text-ink-2">Some people need one report, once, and no account.</p>
        <ul class="mt-6 divide-y divide-line border-y border-line">
          <li v-for="l in LINK" :key="l" class="py-3 text-body text-ink-2">{{ l }}</li>
        </ul>
        <p class="mt-5 max-w-[52ch] text-body text-ink-2">Links are off until an administrator turns them on. <NuxtLink to="/docs/first-steps#a-report-by-link" class="site-link">What makes one stop</NuxtLink></p>
      </div>
      <LazyAppPicture hydrate-never name="share" alt="A link to a delivered report, made for one person: its address, its password and when it ends" class="mx-auto w-full max-w-lg" />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="password">
      <div class="site-wide grid items-center gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28">
        <div>
          <h2 id="password" class="site-h2">A password on the PDF</h2>
          <p class="mt-4 text-body text-ink-2">A file is easily sent to the wrong address. Decide that every PDF has a password, that none has, or leave it to whoever leads the test.</p>
          <p class="mt-3 text-body text-ink-2">Each engagement gets its own. Whoever can open the report can look it up beside the download, and the audit log says who did. The file is encrypted with AES-256. A Word file has no password, so you choose which roles can download one.</p>
          <p class="mt-4"><NuxtLink to="/docs/first-steps#a-password-on-the-pdf" class="site-link text-body">How the password works</NuxtLink></p>
        </div>
        <LazyAppPicture hydrate-never plain name="password" alt="The settings of an engagement: its PDFs have a password, which can be looked up, made anew or written by yourself" />
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="old">
      <div class="grid gap-x-14 gap-y-6 lg:grid-cols-2">
        <h2 id="old" class="site-h2 max-w-[18ch]">Lock away what nobody needs every day</h2>
        <div>
          <p class="max-w-[58ch] text-body text-ink-2">A test from three years ago still says how to get in, and often not all of it was fixed. Lock it away, and everything secret in it becomes one encrypted file. This is all that opens it again:</p>
        </div>
      </div>
      <p class="mt-10 flex flex-wrap gap-x-[0.9em] gap-y-1 border-y border-line py-8 font-mono text-[1.375rem] font-medium leading-snug tracking-[-0.01em] text-ink sm:text-[2rem] lg:justify-between lg:py-10" aria-label="An example of a passphrase"><span v-for="g in PASSPHRASE" :key="g">{{ g }}</span></p>
      <p class="mt-6 max-w-[68ch] text-body text-ink-2">{{ SITE.name }} shows it once and doesn't keep it. If you lose it, the engagement is gone for good, and neither whoever runs the server nor we can open it.</p>
      <LazyAppPicture hydrate-never name="locked" alt="The page of an engagement that is locked away: who did it and why, a button to unlock it, what is in the encrypted file, and what can still be read" class="mx-auto mt-14 w-full max-w-4xl" />
      <div class="mt-14 grid gap-x-14 gap-y-10 md:grid-cols-2">
        <div v-for="side in LOCKED" :key="side.title">
          <h3 class="site-h3">{{ side.title }}</h3>
          <ul class="mt-3 divide-y divide-line border-y border-line">
            <li v-for="i in side.items" :key="i" class="py-3 text-body text-ink-2">{{ i }}</li>
          </ul>
        </div>
      </div>
      <div class="mt-12 grid gap-x-14 gap-y-8 md:grid-cols-2">
        <div>
          <h3 class="site-h3">Open it for a day</h3>
          <p class="mt-1.5 max-w-[54ch] text-body text-ink-2">Unlock it to read, and it is locked away again after 24 hours, with the same passphrase. Or unlock it for good, and go on working in it.</p>
        </div>
        <div>
          <h3 class="site-h3">Or delete parts after a time</h3>
          <p class="mt-1.5 max-w-[54ch] text-body text-ink-2">Evidence, comments and drafts can be deleted so many months after the delivery. The lead is told 30 days before and again a week before, and can keep it longer. It is off until you turn it on.</p>
        </div>
      </div>
      <p class="mt-10"><NuxtLink to="/docs/old-engagements" class="site-link text-body">What goes, what stays, and how to open it again</NuxtLink></p>
    </section>

    <section class="border-t border-line bg-panel" aria-labelledby="apart">
      <div class="site-wide grid gap-x-14 gap-y-12 py-20 lg:grid-cols-2 lg:py-28">
        <div>
          <h2 id="apart" class="site-h2">Walls between customers</h2>
          <p class="mt-4 max-w-[54ch] text-body text-ink-2">A customer who asks for a report that isn't theirs gets the same answer as for one that doesn't exist. The server decides that, for pages, files, search, email and the API alike.</p>
          <p class="mt-4"><NuxtLink to="/features/customers" class="site-link text-body">Testing for customers</NuxtLink></p>
        </div>
        <div>
          <h2 class="site-h2">And the server itself</h2>
          <p class="mt-4 max-w-[54ch] text-body text-ink-2">Evidence and reports are encrypted before they are stored, and so are the nightly backups. The browser that prints the PDFs has no internet and can't reach your database.</p>
          <p class="mt-4"><NuxtLink to="/security" class="site-link text-body">How your findings are kept safe</NuxtLink></p>
        </div>
      </div>
    </section>
    <FeatureNext />
  </div>
</template>
