<script setup lang="ts">
import { SITE } from "#about";

const CHOICES = [
  { title: "As it starts", text: "What the tool submits waits in triage, under the tool's name." },
  { title: "Write in my name", text: "Tick this for a tool you work in yourself. A finding is then your own draft, and the activity log says that it was you, with that tool." },
  { title: "Never more than you", text: "It can't approve, release or change settings. When you lose the right to something, the tool loses it at once." },
];
const BURP = [
  { title: "Community and Professional", text: "Both work, from version 2024.12. Professional can also send what its scanner found." },
  { title: "Your activity log", text: "If you turn it on, it sums up what Burp sends to targets in scope: when, where and how many." },
];
const PROMISES = [
  { title: "Your screen stays yours", text: "Colours, questions and exit codes are as before. What a command writes is sent only if you ask for it." },
  { title: "It works without a network", text: "The command runs, and its entry waits on your computer, encrypted. It goes along with the next one that gets through." },
  { title: "It talks to one address", text: "Only to the server you gave it. There are no statistics, and it doesn't look for updates." },
];

usePage({
  title: "A command line tool, a Burp Suite extension, and libraries for Python and Go",
  description: "Run your tools as always and have them in the activity log. Hand in findings and scans from the terminal, Burp Suite, a pipeline, Python or Go. Open source, for Windows, macOS and Linux.",
  name: "Your own tools", under: { name: "Features", path: "/features" }, picture: "log",
});
</script>

<template>
  <div>
    <section class="site-wide pb-10 pt-12 lg:pb-12 lg:pt-20">
      <h1 class="site-h1 max-w-[16ch]">Stay in your terminal</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">Most of a test happens on the command line, and writing down what you did happens in the evening. With <code class="whitespace-nowrap font-mono text-[0.92em] text-ink">flawtrail run --</code> in front of a command, it is written down when it runs.</p>
    </section>
    <section class="site-wide pb-20 lg:pb-28" aria-label="What it does">
      <TerminalTour />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="install">
      <div class="site-wide grid grid-cols-1 items-start gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28">
        <div>
          <h2 id="install" class="site-h2">One program, one line</h2>
          <p class="mt-4 max-w-[48ch] text-body text-ink-2">It is one finished file for Windows, macOS and Linux, on Intel and ARM. It brings no other packages with it.</p>
          <InstallPicker class="mt-7" />
          <p class="mt-3 max-w-[48ch] text-body text-ink-2">Or take the file for your system from <a :href="RELEASES" class="site-link">the releases</a>. GitHub can tell you what each was built from.</p>
        </div>
        <div>
          <h3 class="site-h3">Then the first minute</h3>
          <ol class="mt-3 divide-y divide-line border-y border-line">
            <li v-for="[command, means] in FIRST_MINUTE.split('\n').map((l) => l.split(/ +# /))" :key="command" class="py-3.5">
              <code class="block font-mono text-[0.8125rem] leading-6 text-ink [overflow-wrap:anywhere]">{{ command }}</code>
              <span class="block text-body text-ink-2 first-letter:uppercase">{{ means }}</span>
            </li>
          </ol>
          <p class="mt-4 text-body text-ink-2">It needs version 0.1.0-beta.12 or newer of {{ SITE.name }}, where an administrator has let people connect apps. <NuxtLink to="/docs/command-line" class="site-link">The guide has the rest</NuxtLink></p>
        </div>
      </div>
    </section>

    <section class="site-wide grid grid-cols-1 items-center gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28" aria-labelledby="secrets">
      <div>
        <h2 id="secrets" class="site-h2">Passwords are taken out first</h2>
        <p class="mt-4 max-w-[54ch] text-body text-ink-2">Before a command is sent, passwords and tokens in it are replaced on your own computer. No list knows them all, so you can look first at what would be sent.</p>
        <TermList class="mt-7" narrow :items="PROMISES" />
      </div>
      <TerminalLines
        class="overflow-hidden rounded-xl border border-line"
        label="A command that is only shown, with its password taken out"
        :steps="[HIDDEN]"
      />
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="reach">
      <div class="site-wide grid grid-cols-1 items-center gap-x-14 gap-y-10 py-20 lg:grid-cols-[minmax(0,1fr)_26rem] lg:py-28">
        <div>
          <h2 id="reach" class="site-h2">You decide what it reaches</h2>
          <p class="mt-4 max-w-[56ch] text-body text-ink-2">The first time, it opens your browser. You sign in as always and choose. There is no API key to copy: what it gets goes into the password store of your computer, and you can disconnect it from {{ SITE.name }} at any time.</p>
          <TermList class="mt-7" :items="CHOICES" />
        </div>
        <LazyAppPicture hydrate-never name="connect" alt="The page where you let the command line tool in: which engagements it can reach, whether it may submit, and a box for writing in your name" />
      </div>
    </section>

    <section class="site-wide grid grid-cols-1 items-center gap-x-14 gap-y-10 py-20 lg:grid-cols-2 lg:py-28" aria-labelledby="burp">
      <LazyAppPicture hydrate-never name="burp" :room="600" class="max-lg:order-last" alt="The dialog in Burp Suite: a title, a CVSS vector and the request, where the key in the Authorization header is left out" />
      <div>
        <h2 id="burp" class="site-h2">From a request in Burp to a finding</h2>
        <p class="mt-4 max-w-[56ch] text-body text-ink-2">Right-click a request in Burp Suite and send it: as a new finding, or as proof for one that is there. Cookies and keys are left out first, and you see all of it before it goes.</p>
        <TermList class="mt-7" :items="BURP" />
        <p class="mt-6 max-w-[56ch] text-body text-ink-2">The extension is new, and nobody has used it in a real pentest yet. <a href="https://github.com/flawtrail/flawtrail-burp" class="site-link">Build it from GitHub</a> and tell us how it goes.</p>
      </div>
    </section>

    <section class="border-t border-line" aria-labelledby="pipeline">
      <div class="site-wide grid grid-cols-1 items-start gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28">
        <div>
          <h2 id="pipeline" class="site-h2">Every night, without you</h2>
          <p class="mt-4 max-w-[48ch] text-body text-ink-2">In a pipeline it uses the API key of an agent. The next run adds to the findings that are there and doesn't make them twice, and what somebody dismissed stays dismissed.</p>
          <p class="mt-4"><NuxtLink to="/docs/command-line#in-a-pipeline" class="site-link text-body">Set up a pipeline</NuxtLink></p>
        </div>
        <GuideCode guide="/docs/command-line" language="yaml" />
      </div>
    </section>

    <section class="border-t border-line bg-panel" aria-labelledby="libraries">
      <div class="site-wide grid grid-cols-1 items-start gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:py-28">
        <div>
          <h2 id="libraries" class="site-h2">For the tools you write</h2>
          <p class="mt-4 max-w-[48ch] text-body text-ink-2">Both libraries have every call, with types. They open the browser to sign in, and take secrets out of commands as the command line tool does.</p>
          <p class="mt-3 max-w-[48ch] text-body text-ink-2">In any other language there is <NuxtLink to="/docs/agents#over-rest" class="site-link">the REST API</NuxtLink>, described in the app and as OpenAPI. AI agents connect <NuxtLink to="/features/agents" class="site-link">over MCP</NuxtLink>.</p>
          <p class="mt-3 max-w-[48ch] text-body text-ink-2">The tool and the libraries have the MIT licence, so what you make with them is yours.</p>
        </div>
        <LibraryPicker />
      </div>
    </section>
    <FeatureNext />
  </div>
</template>
