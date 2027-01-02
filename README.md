<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/social/github-readme-dark.png">
  <img src="brand/social/github-readme-light.png" alt="Flawtrail">
</picture>

# Flawtrail: open source pentest reporting

Flawtrail is an open source penetration testing report tool you host yourself. It
keeps the scope, the findings and the evidence of a pentest, makes the report
(PDF or Word) out of them, and follows each finding until somebody has tested the fix.
Pentesters, hired consultants, AI agents and system owners work on the same
findings.

**It is new.** It can be used for real work, and its data comes along with every new version. But
few people have used it yet, and no outside firm has tested its security. Keep
[backups](docs/OPERATIONS.md#back-up), and [tell us](https://github.com/flawtrail/flawtrail/issues/new/choose) what doesn't work.

- Look around in the [demo](https://demo.flawtrail.com), or [try it yourself with example data](#getting-started)
- Install it with [Docker](docs/OPERATIONS.md) or on [Kubernetes](docs/KUBERNETES.md),
  then follow the [first steps](docs/FIRST-STEPS.md)
- [Bring your findings](docs/IMPORTING.md) from SysReptor or Ghostwriter, or
  [connect an AI agent](docs/AGENTS.md) or [your terminal](docs/COMMAND-LINE.md)
- The same guides, with a search, are on [flawtrail.com](https://flawtrail.com/docs)
- Glad it exists? [Light a window](#sponsors)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/finding-dark.png">
  <img src="docs/images/finding.png" alt="A finding with its severity, affected targets, description and HTTP evidence, beside its remediation status">
</picture>

Flawtrail is not a word processor. The unit of work is the **finding**, not the
page:

- **Engagements** hold the scope, the team, the test window, methodology
  checklists, a journal, the findings and the report. An **activity log** has who ran
  what, from where and when, and answers whether an alert was you
  ([guide](docs/ACTIVITY-LOG.md)).
- **Findings** are written once, with CVSS 3.1 or 4.0, CWE, OWASP category,
  affected targets, HTTP evidence and screenshots. A finding goes through QA
  (draft → in review → ready) before anyone outside the team sees it. Several
  people can write the same finding at once.
- **Findings written elsewhere** come in from Markdown files, a folder or a ZIP,
  screenshots included, and go out the same way
  ([guide](docs/MARKDOWN-FINDINGS.md)). Moving from SysReptor or Ghostwriter?
  Findings and finding templates come along ([guide](docs/IMPORTING.md)).
- **Screenshots** can be blacked out and marked up in the app, before or after
  they are uploaded. What you hide is gone from the picture, not covered.
- **The inbox** takes findings nobody can place yet. People and agents report
  them without an engagement or a system; whoever triages the inbox puts each one
  where it belongs, and from then on it is a finding like any other.
- **Agents and scanners** are members with their own identity. Agents submit
  findings, evidence and notes over a REST API or MCP; Burp, Nessus, Nuclei,
  ZAP and SARIF files can be imported, and with the plugin *More scanners* those of
  Nmap, Qualys, OpenVAS and others, or any CSV file. Everything they produce lands in
  **triage**, where a person accepts, merges or dismisses it, and what they do is in
  the audit log. An MCP tool such as Claude Code connects by signing in, and there
  is a plugin for it with skills for testing, bug bounties, writing plugins and
  making report themes, also from your Word template ([guide](docs/AGENTS.md)).
- **Your terminal and your own code:** with `flawtrail run --` in front of a command it is
  in the activity log. The tool also submits findings and imports scans, and there are libraries for
  Python and Go ([guide](docs/COMMAND-LINE.md)).
- **Reports from anyone:** [Flawtrail VDP](https://github.com/flawtrail/vdp) is a page of your
  own where people outside the company can report a vulnerability, without an account and
  encrypted in their browser. The plugin Letterbox brings the reports into the inbox, and you
  reply from Flawtrail. It is new: nobody outside the project has reviewed the encryption
  yet ([guide](docs/VDP.md)).
- **The report** is composed from the findings that passed QA, plus the
  sections the team writes (executive summary, scope, methodology). Delivery
  freezes a numbered version with its theme and renders the PDF. It can be
  downloaded as a Word file too, with real headings, tables and a table of contents.
  The PDF can have [a password](docs/FIRST-STEPS.md#a-password-on-the-pdf), and somebody
  without an account can get it [by link](docs/FIRST-STEPS.md#a-report-by-link).
- **System owners** see the findings released for their systems. They assign
  someone to fix each one, track deadlines set by severity, request a retest,
  accept a risk with a reason and an end date, and discuss findings with the
  testers. Internal comments, triage and evidence marked internal stay with
  the team.
- **Test requests**: system owners and customers say what they need tested, and
  the security team asks back and plans it. When a system is due again, its owner is
  reminded, and the form is filled in from the last test ([guide](docs/ASKING.md)).
- **Customers** each have systems, engagements and people of their own, with a wall
  around them. A consultancy works across all of them, and the customer's people sign
  in and see what was delivered to them, nothing else. A freelancer can be let in to
  some customers only ([guide](docs/CUSTOMERS.md)).
- **Insights** show open risk by severity and system, deadlines met and
  missed, time to fix, findings by source (people, agents, scanners) and
  retest results, with CSV exports.
- **Plugins** connect Flawtrail to other systems and add scanner formats, exports
  and tools. They run closed off, and reach only the data and hosts an
  administrator allowed for that exact version ([guide](docs/PLUGINS.md)). With
  the ones for HackerOne and Bugcrowd, accepted bug bounty reports arrive in the
  inbox, and the finding shows where its report stands. If you hunt yourself, the Bug
  bounty plugin follows your own reports. Tickets in Jira, Azure DevOps, ServiceNow
  and GitHub keep step with the fix, and a finding can show the code and the pull
  request it is about, or its MITRE ATT&CK techniques.
- **Around the work**: spelling and grammar checks while writing, passkeys,
  two-factor authentication, encrypted uploads, email about what waits for you,
  signed webhooks, search that knows synonyms, and a status page.

The organisation name, logos, report themes, fix deadlines, roles and sign-in
providers are configuration. Nothing company-specific lives in code.

| The report, composed from the findings that passed QA | What a system owner sees |
|---|---|
| ![The report workspace: sections on the left, the printed page on the right](docs/images/report.png) | ![A system owner's home: open findings for their systems with deadlines](docs/images/owner.png) |

## Sponsors

Flawtrail is free, with nothing held back for those who pay. It is built in spare time, and
sponsors pay for more hours of work on it. Every sponsor lights a window:

<a href="https://flawtrail.com/sponsors"><img src="https://flawtrail.com/sponsors.svg" alt="The sponsors of Flawtrail, above them houses by a fjord with a lit window for each one"></a>

[Sponsor on GitHub](https://github.com/sponsors/BobTheShoplifter) from $2 a month, or
[see who does](https://flawtrail.com/sponsors).

## Who does what

| Role | Sees | Does |
|---|---|---|
| Admin | Everything | Everything, including people, sign-in, plugins and settings |
| Security lead | Everything | Plans engagements, triages the inbox, reviews findings, delivers reports, manages the library, report themes and agents |
| Pentester | Every engagement | Writes findings, imports scans, works triage and records retests in the engagements they are on |
| External consultant | Only the engagements they are on | Same as a pentester, inside those engagements |
| AI agent | Only its engagements, through the API | Submits findings (to triage, or to the inbox when it can't place them), evidence and log notes; imports scans; writes in the report if its key can |
| System owner | Released findings for their systems, delivered reports | Asks people and groups to fix them, tracks deadlines, requests retests, accepts risk, discusses |
| Developer | Released findings they were asked to fix, and those on systems they work on | Works on the fixes, requests retests, discusses |
| Customer contact | Everything delivered to their company | Asks people and groups to fix findings, requests retests, accepts risk, discusses |
| Viewer | Delivered reports and insights | Reads |

Roles are permission sets; administrators can edit them or add more. Agent
API keys are capped to submitting and importing, whatever role the agent has.

## Requirements

- Node.js 24 and pnpm 11 (`corepack enable` provides the pinned pnpm)
- Docker, for PostgreSQL (or a PostgreSQL server of your own, version 15 or newer)
- For PDFs in development: `pnpm install` downloads a Chrome for Puppeteer, or
  set `PUPPETEER_EXECUTABLE_PATH` to an installed Chrome

## Getting started

To run it for your team, use [Docker](#running-everything-in-docker). To try it
or work on it:

```sh
corepack enable
pnpm install
pnpm setup:env           # .env, with random secrets
pnpm db:up               # PostgreSQL in Docker, on localhost:5442
pnpm db:seed             # example data; prints the password everyone in it shares
pnpm dev                 # the app on http://localhost:3000, the PDF worker and the plugin host
```

For an empty installation instead, run `pnpm db:setup` in place of `pnpm db:seed`.
It prints a one-time password for the first administrator, who chooses their own
at the first sign-in.

The example data is *Nordlys Energi*, a fictional energy company, with a security
team, a hired consultancy (*Fjord Security*), system owners and two AI agents.
The administrator is `admin@flawtrail.local`. The others:

| Person | Role |
|---|---|
| `ingrid.solberg@nordlys.example` | Security lead |
| `jonas.berg@nordlys.example`, `aisha.rahman@nordlys.example` | Pentesters |
| `lars.eriksen@fjordsecurity.example` | External consultant (Fjord Security) |
| `maria.haugen@nordlys.example` | System owner: customer portal and mobile app |
| `erik.dahl@nordlys.example` | System owner: payments API |
| `kari.vik@fjellnett.example` | Customer contact: works at Fjellnett, one of the customers |
| `ole.strand@nordlys.example` | Viewer (CISO) |

Open a second browser as a system owner to see what they see, or as a second
tester to write a finding together.

The nine engagements cover the whole life cycle:

| Engagement | Status | Shows |
|---|---|---|
| PT-26-011 Customer portal | Delivered | Released findings with fixes in progress, a retest waiting, a risk accepted |
| PT-26-014 Payments API | Reporting | Tested by the consultancy; findings in QA, a Nuclei import in triage, the report being written |
| PT-26-016 Smart meter backend and mobile app | Testing | Two agents in the team and their findings waiting in triage |
| PT-26-008 SCADA historian | Delivered | An OT assessment: a fix in progress and a risk accepted until a vendor upgrade |
| PT-26-003 Intranet | Closed | Everything fixed and retested |
| FJELL-26-001 Customer pages | Delivered | For a customer, whose own IT manager follows the fixes |
| KYST-26-001 Outage API | Testing | For another customer, with a consultant who sees nothing else |
| ASTER-26-001 Portal and data centre | Testing | Targets and findings that are linked to the customer's asset inventory |
| PT-27-001 Remote access VPN | Planned | Scope and checklists ready, testing not started |

Three customers have an [asset inventory](docs/INVENTORY.md): 700 addresses and domains,
with what runs on them, who looks after them and what waits for an answer.

`pnpm storybook` opens the design system and the report renderer in
Storybook.

`pnpm demo:stop` stops the app, the worker and PostgreSQL again, including
processes left running by a closed or background terminal.
[docs/DEMO.md](docs/DEMO.md) is a hands-on guide for testing the demo: who
to sign in as, what to try, the automated tests, and resetting the data.

## Agents and scanners

Create an agent under **Settings → Agents and API keys**. The same dialog creates its API key: you
choose its permissions, all engagements or selected ones, and when it expires. The key is shown
once. For your own scripts you can [create a key without an agent](docs/AGENTS.md#create-an-api-key-of-your-own),
which works as you with the REST API.

- **MCP**: point an MCP client at `<origin>/api/mcp` with the header
  `Authorization: Bearer <API key>`. Tools: `list_engagements`,
  `get_engagement`, `list_findings`, `get_finding`, `submit_finding`, `add_evidence`,
  `add_comment`, `log_note`, `log_activity`, `get_upload_address`, `import_scan`, `report_to_inbox`,
  `list_my_reports`, and [those of plugins](docs/AGENTS.md#tools-of-plugins), with
  `list_my_requests` and `cancel_request` for what they ask people first.
  Or sign in from the tool, [without a key](docs/AGENTS.md#sign-in-from-your-tool). It
  can create engagements too, with `create_engagement`, when
  [its key has that permission](docs/AGENTS.md#when-it-creates-engagements), or when you can create
  them yourself and gave the tool all engagements. With another permission it
  [writes report themes](docs/AGENTS.md#when-it-makes-report-themes), as drafts that a person publishes.
- **REST**: the same operations under `<origin>/api/v1`
  (`/me`, `/engagements`, `/engagements/:id`, `/engagements/:id/findings`,
  `/findings/:id`, `/findings/:id/evidence`, `/findings/:id/comments`, `/engagements/:id/notes`,
  `/engagements/:id/log`, `/engagements/:id/imports`, `/uploads`, `/inbox`,
  `/themes`, `/requests`, `/tools`). A tool you work in can
  [sign in with the browser](docs/AGENTS.md#in-a-tool-that-uses-the-rest-api) too, as
  [the extension for Burp Suite](https://github.com/flawtrail/flawtrail-burp) does.
- **On the command line, in Python and in Go**: a [tool and two libraries](docs/COMMAND-LINE.md)
  that do the REST calls for you.

**Settings → API reference** describes every call with its fields and an
example, and offers the same as an OpenAPI file (`/api/openapi`, which agents
can read with their token).

Findings from agents and imports arrive in the engagement's **Triage** tab
with the agent or tool named as the source. An import recognises findings the
engagement already has (by fingerprint) and adds the new targets to them
instead of creating duplicates. People import files from the same tab.

An agent that finds something outside its engagements, or can't tell which
system it is, reports it to the shared **Inbox**. It can read back what came
of its own reports, with the reason when one was dismissed.

## Running everything in Docker

A release has a `compose.yaml` to download. In an empty folder with that file:

```sh
docker run --rm -v "${PWD}:/here" ghcr.io/flawtrail/flawtrail/tools:VERSION setup:env    # writes .env with random secrets
docker compose up -d                           # PostgreSQL, setup, web, worker, Chromium, LanguageTool, plugins
docker compose logs tools                      # the first administrator's one-time password
```

To build it from this repository instead:

```sh
node scripts/setup-env.mjs                     # writes .env with random secrets
docker compose --profile app up -d --build
docker compose logs tools
```

Sign in with that password right away: you choose your own, and the one in the log stops
working. **[Installing, updating and backing up](docs/OPERATIONS.md)** has the rest,
including what to do when nobody can sign in.

On Kubernetes there is a Helm chart: **[On Kubernetes](docs/KUBERNETES.md)**.

To run the finished app without Docker, also on Windows, see
[Without Docker](docs/OPERATIONS.md#without-docker).

Compose starts the services in order: PostgreSQL; then `tools`, which brings
the database up to date and exits; then `web` once that succeeded; then the
`worker` once web (`/api/health`) and `chromium` are healthy. Uploads, evidence
and generated PDFs live encrypted in the `uploads` volume, the database in
`pgdata`. An [S3 bucket](docs/OPERATIONS.md#in-an-s3-bucket) for uploads is an option.

- Ports are published on localhost only. Put a TLS reverse proxy in front and
  set `TRUST_PROXY=true`, see
  [Behind a reverse proxy](docs/OPERATIONS.md#behind-a-reverse-proxy). Set
  `NUXT_PUBLIC_ORIGIN` to the public URL; passkeys are bound to its host
  name, so they stay off without it and stop working when it changes. `WEB_BIND=0.0.0.0` publishes the
  port on every interface. `WEB_PORT` and `POSTGRES_PORT` change the host
  ports.
- Set `TZ` (for example `Europe/Oslo`) for the time zone of a visitor's first
  page load and of PDFs. After the first page, each browser uses its own zone.
- PDFs render in `chromium`, a [browserless](https://github.com/browserless/browserless)
  container without internet, database access or secrets. It needs
  `BROWSERLESS_TOKEN` in `.env`; without one it stays
  unhealthy and the worker doesn't start.
- `languagetool` checks spelling and grammar in the editors
  ([LanguageTool](https://languagetool.org), about 1 GB of memory). It has no
  internet or database access either.
- `plugin-host` runs the code of plugins. It has no internet, no database, a
  read-only disk and only the token it shares with `web`: `PLUGIN_HOST_TOKEN`
  in `.env`. Without it Flawtrail works, but plugins don't.
- The `web` image holds only the built server, and `worker` only the worker. The
  `tools` image has the migrations and the commands an administrator needs, such
  as `docker compose run --rm tools admin:password`.

## Configuration

Everything company-specific is set in the app, or in `.env` for deployments
that want it in code (see `.env.example`):

| What | Where |
|---|---|
| Organisation name, fix deadlines per severity, longest risk acceptance | Settings → Organisation and SLAs |
| The language of new reports, and of Flawtrail itself | Settings → Organisation and SLAs; each person's own under Settings → Your account ([guide](docs/TRANSLATING.md)) |
| How Flawtrail itself looks: colour, greys, menu, corners, typeface, light or dark to start with, its name and logo, the sign-in page | Settings → Appearance |
| Each person's own text size, spacing and contrast | Settings → Display, for everyone |
| Customers, their people, and colleagues who work for some of them only | Settings → Customers and Settings → People ([guide](docs/CUSTOMERS.md)) |
| Who can request a test, what they are asked, and how often systems are tested | Settings → Test requests; off unless you turn it on ([guide](docs/ASKING.md)) |
| Whether people can add holidays, conferences and training, so nobody books them for a test | Settings → Organisation and SLAs; off unless you turn it on. A plugin can bring it from an HR system ([guide](docs/PLUGIN-DEVELOPMENT.md#what-flawtrail-offers)) |
| Passwords on the PDFs of reports | Settings → Organisation and SLAs, for everybody or for each engagement ([guide](docs/FIRST-STEPS.md#a-password-on-the-pdf)) |
| Reports by link, and a letter about a test that a customer can show to others | Settings → Organisation and SLAs; off unless you turn them on ([guide](docs/FIRST-STEPS.md#a-letter-the-customer-can-show-to-others)) |
| Report themes, fonts, logos, labels, severity colours | Settings → Report themes. **Browse** has themes others made ([guide](docs/THEMES.md)) |
| A report layout of your own, as Vue-style templates and CSS | Settings → Report themes → a theme → Edit as code ([guide](docs/THEME-CODE.md)), or in your own editor ([guide](docs/THEME-KIT.md)) |
| People, groups, consultancies, agents and API keys, roles | Settings → People, Groups, Consultancies, Agents and API keys, Roles |
| Microsoft Entra ID, OpenID Connect, and [groups from them](docs/GROUPS.md) | Settings → Sign-in, or `NUXT_OAUTH_*`. Register `<origin>/api/auth/oauth/microsoft` (or `/oidc`) as the redirect URL; the page shows the exact value. |
| AI provider and privacy | Settings → AI assistant, or `ANTHROPIC_API_KEY`, `OPENAI_*`, `AZURE_OPENAI_*` |
| Where uploads are kept | In a folder, `UPLOADS_DIR`, unless you choose a bucket with the `S3_` settings ([guide](docs/OPERATIONS.md#where-uploads-are-kept)) |
| Data retention: lock old engagements with a passphrase, and delete evidence after a time | Settings → Data retention; off unless you turn it on ([guide](docs/OLD-ENGAGEMENTS.md)) |
| Encrypted backups every night, to a folder or a bucket | `BACKUP_DIR` or the `BACKUP_S3_` settings ([guide](docs/OPERATIONS.md#back-up)); Settings → Backups shows how they went |
| Two-factor authentication, for yourself or for everyone | Settings → Your account; Settings → Sign-in |
| Finding templates, checklists, snippets, search synonyms, report components, custom fields | Library |
| Whether the database, storage, worker, PDF browser and backups are fine, and how they did over 30 days | Settings → Status |
| Traces and metrics for Grafana, Datadog and others, over OpenTelemetry | `OTEL_EXPORTER_OTLP_ENDPOINT` ([guide](docs/MONITORING.md)) |
| Whether administrators are told about new versions | Settings → Status |
| Email: the mail server, the sender, and whether an email names findings | Settings → Email; needs `NUXT_PUBLIC_ORIGIN` |
| What each person gets email about | Settings → Notifications, for everyone |
| Webhooks to chat, SIEM or ticketing | Settings → Webhooks ([guide](docs/WEBHOOKS.md)); `WEBHOOK_ALLOWED_HOSTS` for receivers on your own network |
| Plugins, what each may do, and which ones may be installed | Settings → Plugins ([guide](docs/PLUGINS.md)); `PLUGIN_ALLOWED_HOSTS` for systems on your own network, `PLUGIN_FOLDER` for plugins of your own |
| Whether it looks for new versions of plugins, and for plugins and report themes that others share | Settings → Plugins → Sources; `PLUGIN_CATALOG_URL` and `PLUGIN_CATALOG_KEYS` for a [list of your own](docs/PLUGINS.md#running-a-catalogue) |
| The link to the source code under "About Flawtrail" | `NUXT_PUBLIC_SOURCE_URL`. Set it when you run a version you have changed: the [licence](#licence) asks for it. |
| Spelling and grammar checks in the editors | `LANGUAGETOOL_URL`: a LanguageTool server you run. Texts in a language it doesn't know, such as Norwegian, use the browser's spell checker. Each person can turn it off under "More actions" on a finding or report. |

Secrets entered in Settings (OAuth client secrets, AI keys, plugins' tokens, the
mail server's password)
and webhook signing secrets are encrypted with `SECRETS_KEY` and never shown again once
set. Uploaded files are encrypted with it too, so a lost `SECRETS_KEY` means lost
evidence. API keys are stored as hashes.

The optional AI assistant drafts impact and recommendation text, an executive
summary from the findings, and improves, shortens, explains or translates a
selection. Every proposal is shown as a diff first and nothing changes until
you accept it. It can also read an advisory and find the affected hosts in the
[asset inventory](docs/INVENTORY.md#which-assets-does-a-new-vulnerability-affect), of which nothing is sent. Administrators decide whether nearby text may be sent and
which classifications never leave the organisation; single engagements can
be excluded. With Anthropic it uses `claude-opus-5-5` unless you pick another
model. If the model declines a request, Anthropic's server-side fallback runs
it on another model within the same call; this is switched off automatically
when you route through your own gateway (a custom base URL). Claude Opus 5.6
can be picked too; it requires that Anthropic may keep requests for 30 days.

Testers can also have a finding drafted (**New finding → Draft with AI**): say
what you found and drop in requests, tool output and screenshots. You read
the draft, with a list of what to check, before anything is saved; the proof
becomes its evidence. Passwords, tokens and cookies that are recognised in
text are shortened before it is sent. Screenshots go as they are.

On a finding that exists, **Suggest facts with AI** at the top of its details
reads the finding and the text of its evidence, and suggests a severity, a
CVSS vector, a CWE, an OWASP category, affected targets, links and tags. Each
one stands next to what is there now, with the reason, and you tick the ones
to use. Internal evidence and screenshots aren't sent.

People who manage themes or components can also describe what they want
(**Design assistant** in the theme and component designers). The assistant writes the
code, the same compiler that checks hand-written code checks it, and you see
the result before you keep it. They can add a logo to use, or a screenshot or
PDF of a document to follow. Only the theme or component and those files are
sent.

## Tests

```sh
pnpm test                                # unit tests (Vitest) in every package
pnpm typecheck
E2E_CHANNEL=chrome pnpm test:e2e         # Playwright, desktop and phone, using your installed Chrome
```

- Without `E2E_CHANNEL`, Playwright uses its own Chromium: run
  `pnpm --filter @flawtrail/web exec playwright install chromium` once.
- The end-to-end suite starts the web app (without the worker) when nothing
  runs on port 3000. Set `E2E_BASE_URL` to run it against another server,
  such as the Docker stack.
- The worker's tests make a database of their own next to the one in
  `DATABASE_URL`, and are partly skipped without one.
- A unit test fails when an API route that changes data forgets to write to
  the audit log.

## Project layout

```
apps/web           Nuxt 4: the app, its API (Nitro), the agent API and MCP endpoint,
                   the collaboration socket, /print
apps/worker        PDF worker and timers: PostgreSQL job queue → Chromium → stored PDF;
                   sends email and webhooks, makes backups, expires risk acceptances
apps/plugin-host   Runs plugins, each run in a sandbox of its own
apps/storybook     Storybook for the design system and the renderer
apps/website       The website of the project, made of the same components
apps/video         The product film on it, made with Remotion
packages/core      Security vocabulary (severity, CVSS, CWE, OWASP, finding states,
                   remediation), scanner parsers, permissions, schemas (Zod)
packages/db        Prisma schema, client, storage and seed
packages/design    How everything looks: colours, sizes and simple parts as plain CSS,
                   for pages outside the app too
packages/ui        The components: Tailwind, Ark UI behaviour, Lucide icons
packages/editor    Tiptap schema, node views, menus, live editing helpers
packages/renderer  Vue report renderer, paginator, themes, report components,
                   safe custom components
packages/plugin-kit  What plugins are: manifest, API, sandbox, packaging, tests,
                   and the `pnpm plugin` command
packages/telemetry Traces and metrics over OpenTelemetry
packages/i18n      The texts of the app and of reports in every language
plugins            The official plugins, built into the web app but off until
                   someone installs them
themes             The report themes that come with Flawtrail
locales            A folder for each language, a JSON file for each area
ai/flawtrail       The plugin for Claude Code, with its skills
deploy/chart       The Helm chart for Kubernetes
```

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how the pieces fit
together and why. [docs/CORE-OR-PLUGIN.md](docs/CORE-OR-PLUGIN.md) says what
belongs in Flawtrail and what in a plugin, and
[docs/PLUGIN-DEVELOPMENT.md](docs/PLUGIN-DEVELOPMENT.md) how to write one.

## Known limitations and next steps

- A new version stops the app for a moment, also with
  [several web servers](docs/OPERATIONS.md#several-web-servers).
- Ticket systems: Jira, Azure DevOps, ServiceNow and GitHub Issues, through their
  plugins. For others the ticket on a finding is a reference typed by the owner.
- Uploaded files are encrypted, the database isn't: use an encrypted disk or a
  managed database with encryption. `SECRETS_KEY` can't be changed without losing
  the files.
- The page count shown beside a delivered report comes from the browser's
  layout of the preview; the printed PDF can come out a page shorter or longer.
- The people picker searches the first 50 matches; type more of the name to
  narrow it in a large organisation.
- In the report editor, sub-headings inside a section aren't numbered until
  the preview and the PDF; a section renamed by a colleague shows the new
  title once you come back to the tab.
- On phones, the systems table scrolls sideways and the template editor hides
  its side panel; both are meant for larger screens.

## Taking part

[CONTRIBUTING.md](CONTRIBUTING.md) gets you started. Found a security vulnerability? Please
report it privately: [SECURITY.md](SECURITY.md).

## Licence

Flawtrail is free software under the [GNU Affero General Public License,
version 3](LICENSE). If you change it and let others use it over a network,
you have to offer them the source of your version.

The plugin kit (`packages/plugin-kit`), the official plugins (`plugins`), the report
themes (`themes`) and the plugin for Claude Code (`ai/flawtrail`) are under the
[MIT licence](packages/plugin-kit/LICENSE), so your own plugin can have any licence
you like.
