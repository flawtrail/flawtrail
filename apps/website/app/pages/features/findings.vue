<script setup lang="ts">
const WRITING = [
  { title: "Together", text: "Several people in the same finding at once, with their cursors in it. Nothing is locked, and nothing is overwritten." },
  { title: "Never from scratch", text: "A library of finding templates, snippets and checklists, and fields of your own. And while you type a title, you see where the same thing was found before, and can start from that text." },
  { title: "In your own files", text: "Write findings as Markdown where there is no internet, and drop the files in afterwards. The pictures come along." },
];
const ASSISTANT = [
  { title: "You have the last word", text: "The draft is shown to you before anything is saved, with a list of what you should check. After that, it is reviewed like any other finding." },
  { title: "Your provider, or none", text: "It uses the AI provider you connect, also one that runs on your own machines. It is off until an administrator turns it on." },
  { title: "Secrets are shortened first", text: "Passwords, tokens and cookies it recognises in the text are cut before it is sent. Screenshots go as they are, so black out what must stay." },
];
const PROOF = [
  { title: "Requests you can read", text: "A request and its response are kept as text, coloured and side by side. Whoever fixes it can copy them, instead of typing off a screenshot." },
  { title: "Black out for good", text: "Paste a screenshot, drag over the password, done. The hidden part is gone from the file. It isn't a black box on top of something that is still there." },
  { title: "Keep some of it inside", text: "Mark evidence as internal, and it stays with the team. It isn't in the report, and no owner sees it." },
];

usePage({
  title: "Write pentest findings together, with proof",
  description: "Drop in the proof and let AI draft the finding, or write it with several people at once: coloured HTTP requests, screenshots with parts blacked out for good, CVSS, templates and review.",
  name: "Writing findings", under: { name: "Features", path: "/features" }, picture: "finding",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[18ch]">Write it once, with the proof</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">A finding holds everything about one vulnerability: what is affected, what it leads to, how to repeat it and how to close it. The report, the owner and the next tester all read the same one.</p>
    </section>
    <section class="site-wide pb-20 lg:pb-28">
      <LazyAppPicture hydrate-never name="finding" alt="A critical finding in the app: description, steps and a coloured HTTP request, with severity, CVSS score and affected address at the side" />
      <FeatureList first class="mt-12" :items="WRITING" />
    </section>

    <section class="site-wide pb-20 lg:pb-28" aria-labelledby="assistant">
      <h2 id="assistant" class="site-h2 max-w-[22ch]">Drop in the proof, and read the finding</h2>
      <p class="mt-4 max-w-[62ch] text-lead text-ink-2">Two lines about what you did, the request and a screenshot. One press, and the AI assistant has written it up: title, severity, score, what it leads to and how to fix it.</p>
      <ProofToFinding class="mt-10" />
      <FeatureList class="mt-12" :items="ASSISTANT" />
      <p class="mt-9 max-w-[62ch] text-body text-ink-2">In a finding you already have, it can also shorten, explain, translate or continue the text you mark. And it can suggest the severity, CVSS, CWE, OWASP category and tags, each with a reason, for you to pick from.</p>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="proof">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="proof" class="site-h2">Proof that holds up</h2>
        <dl class="mt-8 divide-y divide-line border-y border-line">
          <div v-for="p in PROOF" :key="p.title" class="grid gap-x-10 gap-y-1 py-5 sm:grid-cols-[15rem_1fr]">
            <dt class="site-h3">{{ p.title }}</dt>
            <dd class="max-w-[64ch] text-body text-ink-2">{{ p.text }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <section class="site-wide grid gap-x-14 gap-y-12 py-20 lg:grid-cols-2 lg:py-28">
      <div>
        <h2 class="site-h2">Rated the usual way</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">CVSS 3.1 and 4.0 with a calculator, CWE and the OWASP lists. The score is a suggestion: the severity stays your call.</p>
      </div>
      <div>
        <h2 class="site-h2">Read by someone else first</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">Draft, in review, ready. A colleague approves the finding or sends it back with a comment. Until then no owner sees it, and it isn't in the report.</p>
      </div>
    </section>

    <section class="site-wide grid items-center gap-10 pb-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)] lg:gap-14 lg:pb-28" aria-labelledby="paths">
      <div>
        <h2 id="paths" class="site-h2">Show how findings work together</h2>
        <p class="mt-4 text-body text-ink-2">Two medium findings can be one bad day. An attack path puts them in order, says what each step gives the attacker, and goes into the report. With <NuxtLink to="/plugins/attack" class="site-link">MITRE ATT&CK</NuxtLink> on the findings, the report also says which techniques they stand for.</p>
        <p class="mt-4"><NuxtLink to="/plugins/bloodhound" class="site-link text-body">BloodHound can draw them for you</NuxtLink></p>
      </div>
      <LazyAppPicture hydrate-never name="paths" alt="An attack path in three steps, from an unpaid order to money in the bank, with the findings it uses" />
    </section>
    <FeatureNext />
  </div>
</template>
