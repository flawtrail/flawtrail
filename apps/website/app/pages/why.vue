<script setup lang="ts">
import { SITE } from "#about";

const REASONS = [
  { title: "A finding should outlive the report", text: ["The PDF is right on the day it is sent. A month later half of it is fixed, two deadlines have moved, and nobody can say which version the board saw.", `In ${SITE.name} the report is made of the findings, and the findings go on. What was delivered stays as it was. What happened afterwards is on the finding itself.`] },
  { title: "Those who fix it should be there too", text: ["An owner who gets a 60-page attachment reads the summary and forwards it. An owner who signs in sees four findings, what is due on Friday, and a button that asks for a retest.", "They see only what is released for their systems. Internal notes and drafts stay with the testers."] },
  { title: "Machines may propose, a person decides", text: ["Agents and scanners find more every month, and are wrong often enough. Leaving them out is a waste. Letting them write into a report unseen is worse.", "So they get an identity, an API key that can do little, and a queue. A person reads what they send before it counts."] },
  { title: "Your reports should look like yours", text: ["Fitting a report template into a word processor is a job that never ends: numbering, table styles, page breaks, the logo that moved.", "A theme is set up once. After that, every report has the same cover, tables and page breaks, whoever wrote it."] },
  { title: "Read the code before you trust it", text: ["A tool that knows every vulnerability you have should be one you can look into. All of the code is open: how files are encrypted, what a plugin may reach, what an agent's API key can do.", "It runs on your server. If this project ends some day, you still have it."] },
];
const COLUMNS = ["A document and a spreadsheet", "A ticket system", SITE.name];
const COMPARED = [
  { what: "The finding", cells: ["Copied from the last report", "One ticket, apart from the report", "One finding, in the report and after it"] },
  { what: "Evidence", cells: ["Pasted screenshots", "Attached files", "Requests, responses and pictures, with parts blacked out"] },
  { what: "Review", cells: ["Comments in a file somebody sends back", "A status you make up yourself", "Draft, in review, ready. Nothing leaves before it is ready"] },
  { what: "Who sees what", cells: ["Whoever gets the file", "Whoever is in the project", "Released findings for your own systems"] },
  { what: "Deadlines", cells: ["A column somebody keeps up to date", "A due date on each ticket", "Set from the severity, with reminders"] },
  { what: "Is it fixed?", cells: ["Ask by email", "Closed by the one who fixed it", "Closed when a tester has tried again"] },
  { what: "The report", cells: ["Formatted by hand", "Written somewhere else", "Laid out by a theme, numbered and frozen"] },
];
const NOT_FOR = [
  { title: "You want to write in Word", text: `A report can be downloaded as a Word file with real headings and tables. What you change there stays in that file, though: ${SITE.name} doesn't read it back.` },
  { title: "You would rent it out to others", text: "Your customers are walled off from each other, but they share your library, your settings and one database. Pentest companies that don't work together need an installation each." },
  { title: "It may never be down", text: "When a server fails, another one can take over. A new version still stops the app for a moment, usually less than a minute." },
];

usePage({
  title: `Why ${SITE.name}, instead of Word and a spreadsheet`,
  description: "Why pentest findings deserve better than a document and a spreadsheet, how it compares with a ticket system, and when you should choose something else.",
  name: `Why ${SITE.name}`,
});
</script>

<template>
  <div>
    <section class="site-wide pb-16 pt-12 lg:pb-24 lg:pt-20">
      <h1 class="site-h1 max-w-[18ch]">Why {{ SITE.name }}</h1>
      <p class="mt-6 max-w-[56ch] text-xl leading-8 text-ink-2">Most pentests end up as a document, a PDF and a spreadsheet. The same finding is then in three places, and none of them knows whether the vulnerability is closed.</p>
    </section>

    <section class="site-wide" aria-label="Reasons">
      <div v-for="r in REASONS" :key="r.title" class="grid gap-x-14 gap-y-4 border-t border-line py-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-14">
        <h2 class="site-h2 max-w-[18ch]">{{ r.title }}</h2>
        <div class="flex max-w-[62ch] flex-col gap-4 text-lead text-ink-2">
          <p v-for="t in r.text" :key="t">{{ t }}</p>
        </div>
      </div>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="compared">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="compared" class="site-h2">Next to what you may use today</h2>
        <!-- A table when there is room for one, a list on a phone. -->
        <table class="mt-8 hidden w-full border-collapse text-left md:table">
          <thead>
            <tr class="border-b border-line-strong align-bottom">
              <td class="w-[16%] py-3 pr-6" />
              <th v-for="(c, i) in COLUMNS" :key="c" scope="col" :class="['w-[28%] py-3 pr-6 text-body font-semibold', i === 2 ? 'text-accent' : 'text-ink']">{{ c }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in COMPARED" :key="row.what" class="border-b border-line align-top">
              <th scope="row" class="py-4 pr-6 text-body font-semibold text-ink">{{ row.what }}</th>
              <td v-for="(c, i) in row.cells" :key="c" :class="['py-4 pr-6 text-body', i === 2 ? 'text-ink' : 'text-muted']">{{ c }}</td>
            </tr>
          </tbody>
        </table>
        <div class="mt-8 flex flex-col divide-y divide-line border-y border-line md:hidden">
          <div v-for="row in COMPARED" :key="row.what" class="py-5">
            <h3 class="site-h3">{{ row.what }}</h3>
            <dl class="mt-2 flex flex-col gap-2.5">
              <div v-for="(c, i) in row.cells" :key="c">
                <dt :class="['text-sm', i === 2 ? 'font-semibold text-accent' : 'text-muted']">{{ COLUMNS[i] }}</dt>
                <dd class="text-body text-ink">{{ c }}</dd>
              </div>
            </dl>
          </div>
        </div>
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="not">
      <h2 id="not" class="site-h2">When you should choose something else</h2>
      <p class="mt-3 max-w-[62ch] text-body text-ink-2">Better to know now than after moving in.</p>
      <div class="mt-10 grid gap-x-14 gap-y-9 sm:grid-cols-2">
        <div v-for="n in NOT_FOR" :key="n.title">
          <h3 class="site-h3">{{ n.title }}</h3>
          <p class="mt-1.5 max-w-[56ch] text-body text-ink-2">{{ n.text }}</p>
        </div>
      </div>
      <p class="mt-10 max-w-[62ch] text-body text-ink-2">Something else that holds you back? <NuxtLink to="/docs/contributing" class="site-link">Say so, or help build it</NuxtLink>.</p>
    </section>

    <LazyClosingBand hydrate-never title="See if it suits you" text="Play through one finding here, or start it with example data on your own computer.">
      <GoTo to="/#trail" variant="primary">Follow one finding</GoTo>
      <GoTo to="/self-host">Run it yourself</GoTo>
    </LazyClosingBand>
  </div>
</template>
