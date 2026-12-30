// The guides on the website are the Markdown files of the repository. This says which,
// in what order and under what name; the text itself is written in one place only.

export interface Guide {
  /** From the root of the repository. Its address follows from its name. */
  file: string;
  label: string;
  /** One of the kit's. */
  icon: string;
  /** In the list of guides, the logo of what it is about: a name from Simple Icons in full, which is how the build finds it, and its colour. */
  logo?: string;
  colour?: string;
  /** For the list of guides, and for search engines. */
  says: string;
}
export const GUIDES: { title: string; guides: Guide[] }[] = [
  {
    title: "Get started",
    guides: [
      { file: "docs/FIRST-STEPS.md", label: "First steps", icon: "route", says: "From an empty installation to the first report a system owner can act on." },
      { file: "docs/ASKING.md", label: "Ask for a test", icon: "clipboard", says: "System owners and customers say what they need tested, and the security team plans it." },
      { file: "docs/CUSTOMERS.md", label: "Testing for customers", icon: "building-2", says: "Many customers in one place, each behind its own wall, with their own people signed in." },
      { file: "docs/GROUPS.md", label: "Groups, and who fixes what", icon: "users-round", says: "Ask people or a group to fix a finding, and let Entra ID or OpenID Connect say who is in it." },
      { file: "docs/OLD-ENGAGEMENTS.md", label: "Data retention", icon: "lock-keyhole", says: "Lock an engagement with a passphrase, and delete evidence after a time you choose." },
      { file: "docs/OPERATIONS.md", label: "Install, update and back up", icon: "server", logo: "simple-icons:docker", colour: "text-[#1d7fd6]", says: "Run it with Docker or without, behind a proxy, with email, backups and safe updates." },
      { file: "docs/KUBERNETES.md", label: "On Kubernetes", icon: "ship", logo: "simple-icons:kubernetes", colour: "text-[#326ce5] dark:text-[#6b98f2]", says: "The Helm chart: secrets, Ingress or Gateway API, storage, a PostgreSQL of your own, Argo CD and Flux." },
      { file: "docs/MONITORING.md", label: "Monitoring", icon: "activity", logo: "simple-icons:grafana", colour: "text-[#e8620c]", says: "Traces and metrics over OpenTelemetry, a Grafana dashboard, and what is worth an alert." },
      { file: "docs/DEMO.md", label: "Look around in the example data", icon: "eye", says: "A made-up energy company with eight engagements: who to sign in as, and what to try." },
    ],
  },
  {
    title: "Findings in and out",
    guides: [
      { file: "docs/AGENTS.md", label: "Connect an AI agent", icon: "bot", logo: "simple-icons:modelcontextprotocol", says: "Let an agent submit findings over MCP or REST, with an API key that can do nothing more." },
      { file: "docs/COMMAND-LINE.md", label: "The command line and your own code", icon: "square-terminal", says: "Log what you run and submit findings from your terminal, a pipeline, Python or Go." },
      { file: "docs/VDP.md", label: "A page for vulnerability reports", icon: "globe", says: "A VDP page of your own, where anyone can report a vulnerability and only you can read it." },
      { file: "docs/MARKDOWN-FINDINGS.md", label: "Findings as Markdown", icon: "file-down", logo: "simple-icons:markdown", says: "Write findings as Markdown files with pictures, bring them in, and take them out again." },
      { file: "docs/IMPORTING.md", label: "Move from SysReptor or Ghostwriter", icon: "file-input", says: "Bring findings and finding templates along, with their pictures." },
      { file: "docs/INVENTORY.md", label: "The asset inventory", icon: "network", says: "Addresses, hosts and domains of each customer: who owns them, what runs there, and where each value comes from." },
      { file: "docs/INVENTORY-FORMAT.md", label: "Files for the inventory", icon: "table", says: "Bring in Nmap, Masscan, Naabu and other scans, or your own list as JSON or CSV." },
      { file: "docs/ACTIVITY-LOG.md", label: "The activity log", icon: "scroll-text", says: "Who ran what, from where and when, and an answer when a customer asks whether an alert was you." },
      { file: "docs/WEBHOOKS.md", label: "Webhooks", icon: "webhook", says: "Signed messages to your own systems when something happens to a finding or a report." },
    ],
  },
  {
    title: "Reports",
    guides: [
      { file: "docs/THEMES.md", label: "Report themes", icon: "palette", says: "Browse, add and share the look of a report." },
      { file: "docs/THEME-CODE.md", label: "Themes as code", icon: "square-code", logo: "simple-icons:css", colour: "text-[#663399] dark:text-[#a884d4]", says: "Write a whole report layout with templates and CSS, and see what it may not do." },
      { file: "docs/THEME-KIT.md", label: "Make a theme on your computer", icon: "monitor", says: "See a theme on real pages while you write it, find what is wrong with it, and make the PDF and the Word file." },
    ],
  },
  {
    title: "Plugins",
    guides: [
      { file: "docs/PLUGINS.md", label: "Install and trust plugins", icon: "blocks", says: "The official plugins, plugins of others, and what each one is allowed to reach." },
      { file: "docs/PLUGIN-DEVELOPMENT.md", label: "Write a plugin", icon: "terminal", logo: "simple-icons:typescript", colour: "text-[#3178c6] dark:text-[#5a9be0]", says: "Backend, screens, importers and panels in TypeScript, with a test kit and a sandbox." },
    ],
  },
  {
    title: "The project",
    guides: [
      { file: "CONTRIBUTING.md", label: "Take part", icon: "handshake", says: "Get the source running, change it, and send the change." },
      { file: "docs/TRANSLATING.md", label: "Translate it", icon: "languages", says: "Add a language for reports or for Flawtrail itself, or put a word right." },
      { file: "docs/ARCHITECTURE.md", label: "How it is built", icon: "layers", says: "The parts, the records, who may see what, and the decisions behind them." },
      { file: "docs/CORE-OR-PLUGIN.md", label: "Core or plugin?", icon: "scale", says: "Where a new feature belongs." },
      { file: "docs/RELEASING.md", label: "Release a version", icon: "tag", says: "What a maintainer does, and what happens by itself." },
      { file: "SECURITY.md", label: "Report a vulnerability", icon: "shield-alert", says: "How to tell us about a security vulnerability in private, and what happens then." },
    ],
  },
];
export const CHANGELOG = "CHANGELOG.md";

const known = new Set(GUIDES.flatMap((g) => g.guides.map((d) => d.file)));

/** Where a file of the repository is on this website, if it is. */
export function pathOf(file: string): string | undefined {
  if (file === CHANGELOG) return "/changelog";
  if (known.has(file)) return `/docs/${file.slice(file.lastIndexOf("/") + 1, -".md".length).toLowerCase()}`;
  const plugin = /^plugins\/([\w-]+)\/README\.md$/.exec(file)?.[1];
  if (plugin) return `/plugins/${plugin}`;
  // Pictures are served from where the texts have them (see nuxt.config.ts).
  if (/^(docs\/images|plugins\/[\w-]+\/screenshots)\/[\w-]+\.png$/.test(file)) return `/${file}`;
}
