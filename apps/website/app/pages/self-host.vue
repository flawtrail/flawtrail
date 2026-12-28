<script setup lang="ts">
import { CHART, IMAGES, SITE } from "#about";

const DOCKER = [
  { title: "Get the compose file", text: "Into an empty folder. It names every part and the version of it.", code: `curl -LO ${SITE.repository}/releases/latest/download/compose.yaml`, label: "the command that downloads the compose file" },
  { title: "Make the secrets", text: "This writes a file named .env with random keys in it. Keep a copy of SECRETS_KEY somewhere safe: files and backups can't be opened without it.", code: `docker run --rm -v "\${PWD}:/here" ${IMAGES}/tools:latest setup:env`, label: "the command that makes the secrets" },
  { title: "Start it, and sign in", text: "The log has a password for the first sign-in. You choose your own right after, and the one in the log stops working.", code: "docker compose up -d\ndocker compose logs tools", label: "the commands that start it" },
];
const HELM = `kubectl create namespace pentest

kubectl -n pentest create secret generic flawtrail \\
  --from-literal=NUXT_APP_SECRET="$(openssl rand -hex 32)" \\
  --from-literal=SECRETS_KEY="$(openssl rand -hex 32)" \\
  --from-literal=BROWSERLESS_TOKEN="$(openssl rand -hex 32)" \\
  --from-literal=PLUGIN_HOST_TOKEN="$(openssl rand -hex 32)" \\
  --from-literal=POSTGRES_PASSWORD="$(openssl rand -hex 32)"

helm install flawtrail ${CHART} \\
  -n pentest --set secrets.existingSecret=flawtrail`;
const PARTS = [
  { name: "web", does: "The app and its API", reaches: "The database, the files, and what you connect" },
  { name: "worker", does: "PDFs, email, webhooks and backups", reaches: "The database, the files, and what you connect" },
  { name: "PostgreSQL", does: "Everything but the files", reaches: "The app, with no way out" },
  { name: "Chromium", does: "Turns a report into a PDF", reaches: "The app, with no way out" },
  { name: "LanguageTool", does: "Spelling and grammar", reaches: "The app, with no way out" },
  { name: "Plugin host", does: "Runs the code of plugins, one sandbox for each run", reaches: "The app, with no way out. What a plugin may fetch, the app fetches for it" },
];
const KEEPING = [
  { title: "Backups", text: "Every night, encrypted, to a folder or a bucket. The app shows how the last ones went, and one command puts one back." },
  { title: "Updates", text: "Administrators are told when there is a new version. Swap the compose file and start it again: the database is brought up to date first." },
  { title: "Monitoring", text: "A status page inside, and OpenTelemetry for the outside. There is a finished Grafana dashboard, and no finding's text ends up in a trace." },
  { title: "Files in S3", text: "Evidence and reports can live in a bucket instead of on a disk. They are encrypted before they get there." },
  { title: "Your sign-in", text: "Entra ID or any OpenID Connect provider, passkeys, and two-factor authentication you can require for everyone." },
  { title: "Without internet", text: "It works in a closed network. Plugins come with it, or from a folder of your own." },
];

usePage({
  title: "Self-host pentest reports with Docker or Kubernetes",
  description: `Run ${SITE.name} on your own server: three steps with Docker, or a Helm chart for Kubernetes. What it needs, what each part may reach, backups, updates and monitoring.`,
  name: "Self-host",
});
</script>

<template>
  <div>
    <section class="site-wide pb-14 pt-12 lg:pb-20 lg:pt-20">
      <h1 class="site-h1 max-w-[20ch]">Run it on your own server</h1>
      <p class="mt-6 max-w-[60ch] text-lead text-ink-2">You need Docker, or a Kubernetes cluster, and about 4 GB of memory. Intel and ARM both work. The database, the PDF maker and the spelling checker come along.</p>
    </section>

    <section class="site-wide grid grid-cols-1 gap-x-14 gap-y-8 pb-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:pb-28" aria-labelledby="docker">
      <div>
        <BrandLogo name="simple-icons:docker" size="40" class="mb-4 text-[#1d7fd6]" aria-hidden="true" />
        <h2 id="docker" class="site-h2">With Docker</h2>
        <p class="mt-4 max-w-[46ch] text-body text-ink-2">For a team, on one machine. The app then answers on port 3000 of that machine only. Put a proxy with TLS in front before you let others in.</p>
        <p class="mt-4"><NuxtLink to="/docs/operations" class="site-link text-body">The whole guide</NuxtLink></p>
      </div>
      <ol class="flex flex-col gap-9">
        <li v-for="(s, i) in DOCKER" :key="s.title" class="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-4">
          <span class="grid size-8 place-items-center rounded-full bg-accent-soft text-sm font-semibold tabular-nums text-accent" aria-hidden="true">{{ i + 1 }}</span>
          <div>
            <h3 class="site-h3">{{ s.title }}</h3>
            <p class="mb-3 mt-1 max-w-[64ch] text-body text-ink-2">{{ s.text }}</p>
            <CommandBlock :code="s.code" :label="s.label" />
          </div>
        </li>
      </ol>
    </section>

    <section class="border-y border-line bg-panel" aria-labelledby="kubernetes">
      <div class="site-wide grid grid-cols-1 gap-x-14 gap-y-8 py-20 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:py-28">
        <div>
          <BrandLogo name="simple-icons:kubernetes" size="40" class="mb-4 text-[#326ce5] dark:text-[#6b98f2]" aria-hidden="true" />
          <h2 id="kubernetes" class="site-h2">On Kubernetes</h2>
          <p class="mt-4 max-w-[46ch] text-body text-ink-2">The Helm chart starts the same parts, and network policies close them off. It makes the database and a place for the uploads too, unless you bring your own.</p>
          <p class="mt-3 max-w-[46ch] text-body text-ink-2">It works with an Ingress or the Gateway API, and with secrets you already keep in the cluster.</p>
          <p class="mt-3 max-w-[46ch] text-body text-ink-2">Two web servers are one setting. When one fails, people go on writing together on the other. They need PostgreSQL between them, and nothing else.</p>
          <p class="mt-4"><NuxtLink to="/docs/kubernetes" class="site-link text-body">The guide for Kubernetes</NuxtLink></p>
        </div>
        <CommandBlock :code="HELM" label="the commands that install it on Kubernetes" class="self-start" />
      </div>
    </section>

    <section class="site-wide py-20 lg:py-28" aria-labelledby="parts">
      <h2 id="parts" class="site-h2">What runs, and what it may reach</h2>
      <p class="mt-3 max-w-[62ch] text-body text-ink-2">The parts that read what others wrote are the ones with the least to hold on to.</p>
      <div class="sk-scroll mt-8 overflow-x-auto" tabindex="0" role="region" aria-labelledby="parts">
        <table class="w-full min-w-[40rem] border-collapse text-left">
          <thead>
            <tr class="border-b border-line-strong">
              <th v-for="c in ['Part', 'What it does', 'What it can reach']" :key="c" scope="col" class="py-3 pr-6 text-sm font-semibold text-muted">{{ c }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in PARTS" :key="p.name" class="border-b border-line align-top">
              <th scope="row" class="w-[20%] py-3.5 pr-6 text-body font-semibold text-ink">{{ p.name }}</th>
              <td class="w-[40%] py-3.5 pr-6 text-body text-ink-2">{{ p.does }}</td>
              <td class="py-3.5 pr-6 text-body text-ink-2">{{ p.reaches }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="mt-5 max-w-[68ch] text-body text-ink-2">Files are encrypted, the database isn't: give it an encrypted disk.</p>
    </section>

    <section class="site-wide pb-24 lg:pb-32" aria-labelledby="keeping">
      <h2 id="keeping" class="site-h2">After the first day</h2>
      <FeatureList class="mt-10" :items="KEEPING" />
    </section>

    <LazyClosingBand hydrate-never title="Just looking?" text="Example data takes one command more. Or play through a finding right here.">
      <GoTo to="/docs/demo" variant="primary">Start the demo</GoTo>
      <GoTo to="/docs/demo">What is in the example data</GoTo>
    </LazyClosingBand>
  </div>
</template>
