<script setup lang="ts">
import type { TokenRight } from "@flawtrail/core";

// How agents and scripts talk to Flawtrail: the REST API and the MCP server,
// described from the schemas the server validates with.

useHead({ title: "API reference" });

interface Schema {
  type?: string;
  description?: string;
  enum?: string[];
  default?: unknown;
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  anyOf?: Schema[];
  maxLength?: number;
  maxItems?: number;
}
interface Endpoint {
  id: string;
  method: "get" | "post" | "patch" | "delete";
  path: string;
  summary: string;
  description: string;
  needs: "read" | TokenRight;
  params: { name: string; in: "path" | "query"; description: string; schema: Schema; required?: true }[];
  body: Schema | null;
  /** The body goes along with a file, as JSON in this field of a form. */
  form?: string;
  /** The body is a file and nothing else. */
  upload?: true;
  status: number;
  example: unknown;
}
const { data } = mustLoad(await useFetch<{ endpoints: Endpoint[]; scopes: Record<string, string>; needs: Record<Endpoint["needs"], string>; errors: { status: number; meaning: string }[]; tools: { name: string; title: string; description: string }[] }>("/api/api-reference"));
const origin = useRequestURL().origin;

interface Row {
  name: string;
  depth: number;
  type: string;
  required: boolean;
  text: string;
}
function typeOf(s: Schema): string {
  if (s.enum) return s.enum.join(" | ");
  if (s.anyOf) return [...new Set(s.anyOf.map(typeOf))].join(" or ");
  if (s.type === "array") return `list of ${s.items?.properties ? "objects" : typeOf(s.items ?? {})}`;
  return s.type ?? "any";
}
const limit = (s: Schema) => (s.maxLength ? `Up to ${s.maxLength.toLocaleString("en")} characters.` : s.maxItems ? `Up to ${s.maxItems}.` : "");
/** A body schema as flat rows; the fields of a listed object follow it, indented. */
function rows(s: Schema, depth = 0): Row[] {
  return Object.entries(s.properties ?? {}).flatMap(([name, p]) => [
    { name, depth, type: typeOf(p), required: !!s.required?.includes(name), text: [p.description, p.description?.startsWith("Up to") ? "" : limit(p)].filter(Boolean).join(" ") },
    ...(depth < 2 && p.items?.properties ? rows(p.items, depth + 1) : []),
  ]);
}
const fields = (e: Endpoint): Row[] => [
  ...e.params.map((p) => ({ name: p.name, depth: 0, type: `${p.in === "path" ? "in the address" : "in the query"}, ${typeOf(p.schema)}`, required: p.in === "path" || !!p.required, text: p.description })),
  ...(e.body ? rows(e.body) : []),
];

const SAMPLE: Record<string, unknown> = {
  "create-engagement": { title: "Customer portal, spring release", type: "web_app", startDate: "2027-02-01", endDate: "2027-02-12", scope: [{ kind: "url", value: "https://portal.example.com" }] },
  "submit-finding": { title: "SQL injection in order search", severity: "critical", affected: ["https://api.example.com/orders?q="], description: "The q parameter reaches the database unescaped.", fingerprint: "sqli:orders:q" },
  "add-evidence": { evidence: [{ kind: "http", caption: "The database error", request: "GET /orders?q=%27 HTTP/1.1", response: "HTTP/1.1 500 Internal Server Error" }] },
  "update-evidence": { caption: "The database error, with the name of the table" },
  "add-lead": { text: "The staging API answers OPTIONS on /internal/billing with 200. Look at what is behind it." },
  "update-lead": { done: true, outcome: "Only a generic error page." },
  "log-note": { body: "Tested rate limiting on the login endpoint. No findings." },
  "import-scan": { fileName: "scan.jsonl", content: "…" },
  "add-screenshot": { caption: "The sign-in page", url: "https://portal.aster.example/login", service: "443" },
  "report-assets": { run: { id: "nightly-2026-12-04", tool: "nmap" }, customer: "ASTER", network: "Internal", assets: [{ type: "ip", value: "10.42.16.24", hostname: "portal-01", services: [{ port: 443, name: "https", product: "nginx", version: "1.29" }] }] },
};
function curl(e: Endpoint): string {
  const lines = [`curl ${e.method === "get" ? "" : `-X ${e.method.toUpperCase()} `}"${origin}${e.path.replace(/\{(\w+)\}/g, (_, p: string) => p.replace(/[A-Z]/g, "_$&").toUpperCase())}${e.upload ? "?name=scan.xml" : ""}"`, `-H "Authorization: Bearer $FLAWTRAIL_TOKEN"`];
  if (e.upload) lines.push(`--data-binary @scan.xml`);
  else if (e.form) lines.push(`-F "file=@screenshot.png"`, `--form-string '${e.form}=${JSON.stringify(SAMPLE[e.id] ?? {}, null, 2)}'`);
  else if (e.body) lines.push(`-H "Content-Type: application/json"`, `-d '${JSON.stringify(SAMPLE[e.id] ?? {}, null, 2)}'`);
  return lines.join(" \\\n  ");
}
const json = (v: unknown) => JSON.stringify(v, null, 2);

const copy = (text: string) => copyText(text, "Command copied");
</script>

<template>
  <AppPage title="API reference" description="For AI agents, scanners and scripts. What they submit goes to triage, where a person reviews it before it reaches a report.">
    <template #actions>
        <Button as="a" variant="secondary" icon="download" href="/api/openapi" download="openapi.json">OpenAPI file</Button>
    </template>

    <div v-if="data" class="grid gap-8 xl:grid-cols-[11.25rem_minmax(0,1fr)]">
      <nav aria-label="On this page" class="hidden xl:block">
        <ul class="sk-scroll sticky top-6 -ml-2 flex max-h-[calc(100dvh-7rem)] flex-col gap-0.5 overflow-y-auto text-sm">
          <li><a href="#connect" class="block rounded-xs px-2 py-1 text-ink-2 hover:bg-hover">Connect</a></li>
          <li v-for="e in data.endpoints" :key="e.id"><a :href="`#${e.id}`" class="block rounded-xs px-2 py-1 text-ink-2 hover:bg-hover">{{ e.summary }}</a></li>
          <li><a href="#errors" class="block rounded-xs px-2 py-1 text-ink-2 hover:bg-hover">Errors</a></li>
          <li><a href="#mcp" class="block rounded-xs px-2 py-1 text-ink-2 hover:bg-hover">MCP server</a></li>
        </ul>
      </nav>

      <div class="flex min-w-0 flex-col gap-10">
        <section id="connect" class="scroll-mt-6">
          <h2 class="sk-card-title">Connect</h2>
          <p class="mt-1.5 max-w-prose text-sm text-ink-2">
            Create an API key: your own under <NuxtLink to="/settings/account" class="sk-link">Your account</NuxtLink>, or one for an agent under <NuxtLink to="/settings/agents" class="sk-link">Agents and API keys</NuxtLink>. You choose its permissions, its engagements and whose asset inventory it opens there. Send the key with every request:
          </p>
          <CodeSample class="mt-3">Authorization: Bearer sk_…</CodeSample>
          <p class="mt-3 max-w-prose text-sm text-ink-2">A key opens all engagements its owner can write in, or only selected ones. What an agent submits waits in triage. What you submit with your own key becomes your drafts. Every key can read. Any other permission a request needs is shown next to it.</p>
          <p class="mt-3 max-w-prose text-sm text-ink-2">
            A tool that people work in themselves can let them sign in through the browser instead of using an API key. It uses OAuth with PKCE and asks for <code class="font-mono text-xs [overflow-wrap:anywhere]">resource={{ origin }}/api/v1</code>. The addresses are at
            <code class="font-mono text-xs [overflow-wrap:anywhere]">/.well-known/oauth-protected-resource/api/v1</code>. These are the scopes:
          </p>
          <dl class="mt-3 divide-y divide-line border-y border-line text-sm">
            <div v-for="(meaning, scope) in data.scopes" :key="scope" class="grid gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[minmax(0,120px)_minmax(0,1fr)]">
              <dt class="font-mono text-xs leading-5 text-ink">{{ scope }}</dt>
              <dd class="text-ink-2">{{ meaning }}</dd>
            </div>
          </dl>
        </section>

        <section v-for="e in data.endpoints" :id="e.id" :key="e.id" class="scroll-mt-6">
          <h2 class="sk-card-title">{{ e.summary }}</h2>
          <p class="mt-1.5 flex flex-wrap items-center gap-2 font-mono text-xs text-ink">
            <Badge :tone="e.method === 'get' ? 'info' : 'accent'">{{ e.method.toUpperCase() }}</Badge>
            <span class="[overflow-wrap:anywhere]">{{ e.path }}</span>
          </p>
          <p v-if="e.needs !== 'read'" class="mt-1.5 text-xs text-muted">{{ data.needs[e.needs] }}</p>
          <p class="mt-2 max-w-prose text-sm text-ink-2">{{ e.description }}</p>

          <dl v-if="fields(e).length" class="mt-4 divide-y divide-line border-y border-line text-sm">
            <div v-for="(f, i) in fields(e)" :key="i" class="grid gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)]" :style="{ paddingLeft: `${f.depth * 16}px` }">
              <dt class="font-mono text-xs leading-5 text-ink [overflow-wrap:anywhere]">{{ f.name }}<span v-if="f.required" class="ml-1.5 font-sans text-danger">required</span></dt>
              <dd class="min-w-0">
                <p class="text-xs leading-5 text-muted [overflow-wrap:anywhere]">{{ f.type }}</p>
                <p v-if="f.text" class="text-ink-2 [overflow-wrap:anywhere]">{{ f.text }}</p>
              </dd>
            </div>
          </dl>

          <div class="mt-4 grid gap-3 lg:grid-cols-2">
            <div class="min-w-0">
              <div class="mb-1 flex h-7 items-center justify-between text-xs text-muted">
                Request <Button size="xs" variant="ghost" icon="copy" :aria-label="`Copy the command for ${e.summary.toLowerCase()}`" @click="copy(curl(e))">Copy</Button>
              </div>
              <CodeSample class="max-h-80">{{ curl(e) }}</CodeSample>
            </div>
            <div class="min-w-0">
              <p class="mb-1 flex h-7 items-center text-xs text-muted">Response, {{ e.status }}</p>
              <CodeSample class="max-h-80">{{ json(e.example) }}</CodeSample>
            </div>
          </div>
        </section>

        <section id="errors" class="scroll-mt-6">
          <h2 class="sk-card-title">Errors</h2>
          <p class="mt-1.5 text-sm text-ink-2">A failed request returns JSON. <code class="font-mono text-xs">statusMessage</code> says what went wrong.</p>
          <dl class="mt-3 divide-y divide-line border-y border-line text-sm">
            <div v-for="x in data.errors" :key="x.status" class="flex gap-4 py-2">
              <dt class="w-10 shrink-0 font-mono text-xs leading-5 text-ink">{{ x.status }}</dt>
              <dd class="text-ink-2">{{ x.meaning }}</dd>
            </div>
          </dl>
        </section>

        <section id="mcp" class="scroll-mt-6">
          <h2 class="sk-card-title">MCP server</h2>
          <p class="mt-1.5 max-w-prose text-sm text-ink-2">AI agents that support the Model Context Protocol get the same functions as tools, over HTTP. They use an agent's API key, or sign in from the app. A person's own API key doesn't work here.</p>
          <CodeSample class="mt-3">{{ origin }}/api/mcp</CodeSample>
          <dl class="mt-3 divide-y divide-line border-y border-line text-sm">
            <div v-for="t in data.tools" :key="t.name" class="grid gap-x-4 gap-y-0.5 py-2 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)]">
              <dt class="font-mono text-xs leading-5 text-ink">{{ t.name }}</dt>
              <dd class="text-ink-2">{{ t.description }}</dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  </AppPage>
</template>
