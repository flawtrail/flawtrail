<script setup lang="ts">
import { SITE } from "#about";

const FOLLOW = [
  { title: "How far it is", text: "Received, in review, confirmed, fixed. And the date when they will hear from you again." },
  { title: "Two ratings", text: "Yours stands next to theirs, with your reason if you see it differently." },
  { title: "When they can publish", text: "Once it is fixed, or from a date you have set." },
  { title: "Their name", text: "When it is fixed they are asked if they want credit. They can stay anonymous all the way." },
];
const PAGE = [
  { title: "Nothing you haven't written", text: "What you leave out isn't on the page, so it makes no promises on your behalf." },
  { title: "Your look", text: "Your colour, logo and typeface, in light and dark. For the rest you can add your own CSS." },
  { title: "Announcements", text: "Say that you are on holiday, and the date you promise to answer by moves along. Or that you know about something already." },
  { title: "Your questions", text: "Ask what you need to know, such as whether somebody saw personal data." },
  { title: "Several languages", text: "It comes in English and Norwegian, and your own texts can be in any language." },
];

usePage({
  title: "A page where anyone can report a vulnerability to you",
  description: "An open source VDP page to host yourself. Nobody needs an account, and only your company can read the reports.",
  name: "VDP page", picture: "vdp",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[18ch]">Let anyone report a vulnerability</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">Somebody outside your company finds a vulnerability and wants to tell you. {{ SITE.name }} VDP is a page of your own for that. They don't need an account, and only you can read what they send.</p>
      <div class="mt-8 flex flex-wrap gap-3">
        <GoTo :to="VDP" variant="primary">Get it on GitHub</GoTo>
        <GoTo to="/docs/vdp">Read the guide</GoTo>
      </div>
      <Notice size="md" class="mt-8 max-w-[62ch]"><strong class="font-semibold text-ink">This is version 0.1, and nobody outside the project has reviewed the encryption yet.</strong> Try it out, but don't use it for real reports before that has happened.</Notice>
    </section>
    <section class="site-wide pb-20 lg:pb-28">
      <LazyAppPicture hydrate-never name="vdp" alt="The page of an invented power company: a button to report a vulnerability, response times by severity, and what is in scope" />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="sealed">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="sealed" class="site-h2">Only you can read it</h2>
        <p class="mt-4 max-w-[62ch] text-body text-ink-2">The report is encrypted before it leaves their browser, attachments too. Only you have the key that decrypts it, and it is never on the server.</p>
        <SealedReport class="mt-10" />
        <p class="mt-10 max-w-[68ch] text-body text-ink-2">Somebody who breaks into the server finds files they can't decrypt, and can't reply in your name. They could change the page itself, and read what people write from then on. That is true of every page that encrypts in the browser, so there is a public key for people who would rather encrypt the report themselves. <a :href="`${VDP}/blob/main/docs/PROTOCOL.md`" class="site-link">How the encryption works</a></p>
      </div>
    </section>

    <section class="site-wide grid grid-cols-1 items-center gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28" aria-labelledby="score">
      <div>
        <h2 id="score" class="site-h2">CVSS for people who have never used it</h2>
        <p class="mt-4 max-w-[52ch] text-body text-ink-2">They answer questions in ordinary words, and get a score in CVSS 4.0 or 3.1. Those who know the vector can paste it.</p>
        <p class="mt-3 max-w-[52ch] text-body text-ink-2">They can also choose a level, or say that they aren't sure. You decide which of these to offer.</p>
      </div>
      <LazyAppPicture hydrate-never name="vdp-score" :room="660" alt="Questions such as Where can it be attacked from? and What access does the attacker need?, and the score they give: 7.1, high" />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="follow">
      <div class="site-wide py-20 lg:py-28">
        <div class="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <h2 id="follow" class="site-h2">They hear back from you</h2>
            <p class="mt-4 max-w-[50ch] text-body text-ink-2">When they send the report they get a private link, and read your replies there. The link has the key to the conversation in it, so nobody else can open it, and there is no password to forget.</p>
          </div>
          <TermList narrow :items="FOLLOW" />
        </div>
        <LazyAppPicture hydrate-never class="mt-14" name="vdp-private" alt="The reporter's private page: the report is confirmed, the company has asked a question and got an answer, and the rating of each stands beside it" />
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="letterbox">
      <h2 id="letterbox" class="site-h2">You reply from {{ SITE.name }}</h2>
      <div class="mt-4 grid gap-x-14 gap-y-3 text-body text-ink-2 lg:grid-cols-2">
        <p class="max-w-[58ch]">The plugin <NuxtLink to="/plugins/letterbox" class="site-link">Letterbox</NuxtLink> fetches new reports every five minutes, decrypts them and puts them in the inbox, files included. Accept one as a finding, and it goes through the same steps as every other.</p>
        <p class="max-w-[58ch]">Write a reply, change the status or the severity, and see which of the dates you promised are close. The page is edited there too, with a preview. If you don't use {{ SITE.name }}, there is a command line tool.</p>
      </div>
      <LazyAppPicture hydrate-never class="mt-12" name="letterbox" alt="A report in Letterbox: what the reporter wrote, whether it is in scope, both severities side by side, and the dates that were promised" />
    </section>

    <section class="site-wide grid grid-cols-1 items-start gap-x-14 gap-y-10 border-t border-line py-20 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:py-28" aria-labelledby="yours">
      <div>
        <h2 id="yours" class="site-h2">One file is the whole page</h2>
        <p class="mt-4 max-w-[58ch] text-body text-ink-2">Your policy, what is in scope, how fast you answer and what it looks like are all in <code class="font-mono text-[0.92em] text-ink">page.yaml</code>. Mistakes are found before the page changes.</p>
        <TermList class="mt-7" :items="PAGE" />
        <p class="mt-6 text-body"><a :href="`${VDP}/blob/main/docs/PAGE.md`" class="site-link">Everything you can set</a></p>
      </div>
      <GuideCode guide="/docs/vdp" language="yaml" />
    </section>

    <section class="mb-20 border-y border-line bg-panel lg:mb-28" aria-labelledby="run">
      <div class="site-wide grid grid-cols-1 items-start gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28">
        <div>
          <h2 id="run" class="site-h2">A small server of its own</h2>
          <p class="mt-4 max-w-[52ch] text-body text-ink-2">It is one container and one folder of encrypted files, without a database. It is open to the whole internet, so it doesn't stand next to {{ SITE.name }} and doesn't know where that is. {{ SITE.name }} asks it for reports, and never the other way round.</p>
        </div>
        <div>
          <h3 class="site-h3">Try it with an invented company</h3>
          <CommandBlock class="mt-3" :code="TRY_VDP" label="the commands that start the page with an example" />
          <p class="mt-4 max-w-[60ch] text-body text-ink-2">It needs Node.js 24 and pnpm. When you want it on a server, <NuxtLink to="/docs/vdp#put-it-online" class="site-link">the guide says how</NuxtLink>.</p>
        </div>
      </div>
    </section>

    <LazyClosingBand hydrate-never title="Take a look at the encryption" text="It builds on age, Ed25519 and HKDF. How they are put together is our own, and we would like somebody else to look at it.">
      <GoTo :to="`${VDP}/blob/main/docs/PROTOCOL.md`" variant="primary">Read how it works</GoTo>
      <GoTo to="/bug-bounty">Do you have a bug bounty?</GoTo>
    </LazyClosingBand>
  </div>
</template>
