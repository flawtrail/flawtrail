<script setup lang="ts">
import { SITE } from "#about";

const CAN = [
  "Read the scope and the known findings of the engagements it is on",
  "Submit a finding, with evidence",
  "Add proof to what is in triage, and to its own findings until QA has them",
  "Write in the journal what it tried",
  "Report something it can't place to the shared inbox",
  "Write in the report, such as the executive summary, if you allow that",
];
const CANT = [
  "Approve a finding, or deliver a report",
  "Show anything to a system owner",
  "Change a finding that has been released",
  "Open an engagement it isn't on",
  "Use the rest of the app",
];
const SKILLS = `claude plugin marketplace add flawtrail/flawtrail
claude plugin install flawtrail@flawtrail`;
const CHOICES = [
  { title: "Which engagements", text: "All you can write in, or only the ones you select. When you lose access to one, so does the tool. Engagements with AI turned off are left out." },
  { title: "What it can do", text: "Read only, or submit too. What it submits waits in triage, under a name of its own. Editing the report is a separate permission, and you see what it wrote before you deliver." },
  { title: "For how long", text: "30 days, 90 days, a year, or until you disconnect it. That takes one click and works at once." },
];

usePage({
  title: "AI pentest agents and scanners, with a person in between",
  description: "Connect AI agents over MCP or REST and import Burp, Nessus, Nuclei, ZAP and SARIF. Everything waits in triage until a person accepts it, and repeats are merged.",
  name: "Scanners and AI agents", under: { name: "Features", path: "/features" }, picture: "triage",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-14 lg:pt-20">
      <h1 class="site-h1 max-w-[18ch]">Machines propose, people decide</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">Scanners and AI agents find more every month, and are wrong often enough. In {{ SITE.name }} they get a place to put what they find, and no way past the person who reads it.</p>
    </section>
    <section class="site-wide pb-20 lg:pb-28">
      <LazyAppPicture hydrate-never name="triage" alt="Triage: four results from AI agents, one marked as a repeat of a finding that is there already" />
      <p class="mt-6 max-w-[68ch] text-body text-ink-2">Accept, merge or dismiss, with the keyboard if you have many. What you dismissed from a scan doesn't come back with the next one. If a finding is there already, the new targets are added to it.</p>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="token">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="token" class="site-h2">What an agent can reach</h2>
        <p class="mt-3 max-w-[62ch] text-body text-ink-2">Each agent has a name and an owner, and you can deactivate it at any time. What it submits and changes is in the audit log.</p>
        <div class="mt-10 grid gap-x-14 gap-y-10 md:grid-cols-2">
          <div v-for="side in [{ title: 'It can', items: CAN, yes: true }, { title: 'It can\'t', items: CANT, yes: false }]" :key="side.title">
            <h3 class="site-h3">{{ side.title }}</h3>
            <ul class="mt-3 divide-y divide-line border-y border-line">
              <li v-for="i in side.items" :key="i" class="flex gap-3 py-3 text-body text-ink-2">
                <span :class="['mt-[0.6rem] size-2 shrink-0 rounded-full', side.yes ? 'bg-success' : 'bg-line-strong']" aria-hidden="true" />{{ i }}
              </li>
            </ul>
          </div>
        </div>
      </div>
    </section>

    <section class="site-wide grid grid-cols-1 items-start gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28" aria-labelledby="mcp">
      <div>
        <h2 id="mcp" class="site-h2">Your AI tool signs in like you do</h2>
        <p class="mt-4 text-body text-ink-2">Give any tool that speaks MCP the address of your {{ SITE.name }}. Your browser opens, you sign in as always, and you choose. There is no API key to copy and none to lose.</p>
        <p class="mt-3 text-body text-ink-2">Scanners and agents that run on their own get an API key instead, for MCP or the REST API. You choose its permissions, such as submitting findings, importing scans or creating engagements, and all engagements or selected ones. For your own scripts you create a key that works as you.</p>
        <p class="mt-4"><NuxtLink to="/docs/agents" class="site-link text-body">Connect an agent, step by step</NuxtLink></p>
      </div>
      <div>
        <AiToolPicker />
        <dl class="mt-6 divide-y divide-line border-y border-line">
          <div v-for="c in CHOICES" :key="c.title" class="grid gap-x-8 gap-y-1 py-4 sm:grid-cols-[11rem_1fr]">
            <dt class="text-body font-semibold text-ink">{{ c.title }}</dt>
            <dd class="text-body text-ink-2">{{ c.text }}</dd>
          </div>
        </dl>
      </div>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="tools">
      <div class="site-wide grid gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28">
        <div>
          <h2 id="tools" class="site-h2">So does your terminal</h2>
          <p class="mt-4 max-w-[48ch] text-body text-ink-2">There is a command line tool for the tests you do yourself, and libraries for the tools you write in Python and Go. They sign in the same way, and nobody pastes a key into them.</p>
          <p class="mt-4"><NuxtLink to="/features/your-own-tools" class="site-link text-body">The command line, Python and Go</NuxtLink></p>
        </div>
        <TerminalLines class="self-start overflow-hidden rounded-xl border border-line" label="A scan that is imported from the terminal" :steps="SCAN.steps" />
      </div>
    </section>

    <section class="site-wide" aria-labelledby="skills">
      <div class="grid grid-cols-1 items-start gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28">
        <div>
          <h2 id="skills" class="site-h2">It knows how a test works</h2>
          <p class="mt-4 text-body text-ink-2">The plugin for Claude Code brings seven skills. One tests with you: it reads the scope first, shows you a plan before it touches a target, proves things with the least harm and writes findings you can use. One does that from the terminal, where the activity log keeps itself. One answers from your asset inventory which hosts a new vulnerability affects. One hunts for bug bounty programmes and gets your reports ready for them. One writes plugins for {{ SITE.name }}. One makes report themes, and one makes a theme out of your own Word template, or a PDF of a report you have.</p>
          <p class="mt-4"><a :href="`${SITE.repository}/tree/main/ai/flawtrail`" class="site-link text-body">Read the skills</a></p>
        </div>
        <CommandBlock :code="SKILLS" label="the commands that install the plugin for Claude Code" />
      </div>
    </section>

    <section class="site-wide border-t border-line py-20 lg:py-28" aria-labelledby="scans">
      <h2 id="scans" class="site-h2">Scans you have already</h2>
      <div class="mt-6 grid gap-x-14 gap-y-6 md:grid-cols-2">
        <p class="max-w-[56ch] text-body text-ink-2">Burp Suite, Nessus, Nuclei, ZAP and anything that writes SARIF are read as they are. Drop the file in triage, look at what is in it, and choose.</p>
        <p class="max-w-[56ch] text-body text-ink-2">Nmap, OpenVAS, Qualys, InsightVM, Acunetix, Nikto, Prowler, PingCastle and others come with <NuxtLink to="/plugins/scanners" class="site-link">a plugin</NuxtLink>, and so does <NuxtLink to="/plugins/bloodhound" class="site-link">BloodHound</NuxtLink>. Reports from a <NuxtLink to="/bug-bounty" class="site-link">bug bounty</NuxtLink> arrive automatically.</p>
      </div>
    </section>
    <FeatureNext />
  </div>
</template>
