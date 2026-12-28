<script setup lang="ts">
import { SITE } from "#about";

const SEES = [
  { who: "Administrator, security lead", what: "Everything" },
  { who: "Pentester, consultant", what: "The engagements they are on, in full" },
  { who: "AI agent", what: "The engagements it is on, through the API only. It can propose, not decide" },
  { who: "System owner", what: "Released findings for their systems, and the reports" },
  { who: "Viewer", what: "Delivered reports, and the numbers" },
];
const KEPT = [
  { title: "Evidence and reports", text: "Every file is encrypted with AES-256-GCM before it is stored, on a disk or in S3. The key stays with you. Downloads always go through the app, which asks each time whether you may." },
  { title: "Backups", text: `Encrypted before they leave the server. Give ${SITE.name} a bucket that keeps old versions for a month and a key that can't delete them, and not even somebody who has taken over the server can wipe them.` },
  { title: "Passwords for other systems", text: "Tokens for Jira, GitHub, mail and AI are encrypted, never shown again, and tied to the address they were given for." },
  { title: "The database", text: "Isn't encrypted by the app. Give it an encrypted disk, or a managed database that does it." },
];
const SIGN_IN = [
  { title: "Passkeys", text: "Nothing to type on a fake page. They work beside a password or instead of one." },
  { title: "Your own provider", text: "Entra ID, or anything that speaks OpenID Connect." },
  { title: "Two-factor authentication", text: "Codes from an app for whoever uses a password. You can require it for everyone." },
];
const HOSTILE = [
  { title: "Plugins", text: "Run in a sandbox, in a container without internet, files or a key to anything. What they fetch, the app fetches for them, from addresses you allowed." },
  { title: "Reports and themes", text: "The browser that prints them can reach the app and nothing else. Theme code can't run scripts or load anything from outside." },
  { title: "Imports and findings", text: "Are text, and stay text. What a scanner or an attacker wrote is never run." },
  { title: "Addresses people type in", text: "Webhooks, plugins and repositories can't be pointed at your internal network, unless you say so." },
];

usePage({
  title: "How your findings are protected",
  description: `What ${SITE.name} does to keep a list of open vulnerabilities safe: who sees what, encryption, passkeys, sandboxed plugins, signed releases, an audit log, and what it doesn't protect.`,
  name: "Security",
});
</script>

<template>
  <div>
    <section class="site-wide pb-16 pt-12 lg:pb-24 lg:pt-20">
      <h1 class="site-h1 max-w-[20ch]">A list of every way in, kept safe</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">Nothing you own is more useful to an attacker than your open findings. So this page says what {{ SITE.name }} does about that, and where it stops.</p>
    </section>

    <section class="site-wide grid gap-x-14 gap-y-8 py-14 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-20" aria-labelledby="who">
      <div>
        <h2 id="who" class="site-h2">Who sees what</h2>
        <p class="mt-4 max-w-[46ch] text-body text-ink-2">One place in the code decides this, for pages, files, search, email and plugins alike. What you may not see isn't there, not even as a number.</p>
      </div>
      <dl class="divide-y divide-line border-y border-line">
        <div v-for="s in SEES" :key="s.who" class="grid gap-x-8 gap-y-0.5 py-3.5 sm:grid-cols-[15rem_1fr]">
          <dt class="text-body font-semibold text-ink">{{ s.who }}</dt>
          <dd class="text-body text-ink-2">{{ s.what }}</dd>
        </div>
      </dl>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="kept">
      <div class="site-wide py-20 lg:py-28">
        <h2 id="kept" class="site-h2">How it is stored</h2>
        <div class="mt-8 grid gap-x-14 gap-y-9 sm:grid-cols-2">
          <div v-for="k in KEPT" :key="k.title">
            <h3 class="site-h3">{{ k.title }}</h3>
            <p class="mt-1.5 max-w-[58ch] text-body text-ink-2">{{ k.text }}</p>
          </div>
        </div>
        <p class="mt-10"><NuxtLink to="/docs/operations#back-up" class="site-link text-body">Set up backups nobody can wipe</NuxtLink></p>
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="hostile">
      <h2 id="hostile" class="site-h2 max-w-[26ch]">Half of what it reads was written by an attacker, or about one</h2>
      <p class="mt-3 max-w-[62ch] text-body text-ink-2">Payloads, scanner output, screenshots, other people's code. The parts that touch them have the least to hold on to.</p>
      <dl class="mt-8 divide-y divide-line border-y border-line">
        <div v-for="h in HOSTILE" :key="h.title" class="grid gap-x-10 gap-y-1 py-5 sm:grid-cols-[15rem_1fr]">
          <dt class="site-h3">{{ h.title }}</dt>
          <dd class="max-w-[66ch] text-body text-ink-2">{{ h.text }}</dd>
        </div>
      </dl>
    </section>

    <section class="site-wide pb-20 lg:pb-28" aria-labelledby="signin">
      <h2 id="signin" class="site-h2">Signing in</h2>
      <FeatureList class="mt-8" :items="SIGN_IN" />
    </section>

    <section class="border-t border-line bg-panel" aria-labelledby="check">
      <div class="site-wide grid gap-x-14 gap-y-12 py-20 lg:grid-cols-2 lg:py-28">
        <div>
          <h2 id="check" class="site-h2">Don't take our word for it</h2>
          <p class="mt-4 max-w-[56ch] text-body text-ink-2">The code is open, and the images come with a list of what is in them and signed proof of where they were built. Every change people and agents make is in the audit log. The app has no tracking and phones nobody: it only asks GitHub whether there is a newer version, and you can turn that off.</p>
          <p class="mt-4"><NuxtLink to="/docs/architecture#access-packagesdbsrcaccessts" class="site-link text-body">How access is decided</NuxtLink></p>
        </div>
        <div>
          <h2 class="site-h2">Where it stops</h2>
          <p class="mt-4 max-w-[56ch] text-body text-ink-2">Whoever runs the server can read everything on it. Whoever may change settings is as powerful as an administrator. A plugin that you let read findings can pass them on if it is dishonest. And no outside firm has tested it yet. If you find a vulnerability, please tell us in private first.</p>
          <p class="mt-4"><NuxtLink to="/docs/security" class="site-link text-body">Report a vulnerability</NuxtLink></p>
        </div>
      </div>
    </section>
  </div>
</template>
