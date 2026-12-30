# Flawtrail: architecture and UX

*Flawtrail* is a company-independent penetration testing platform for an
in-house security team. The product name, organisation name, logos and every
identity setting are configuration; nothing company-specific lives in code.

This document records the decisions behind it and how the system fits
together as built.

---

## 1. The decisions that shaped it

| Decision | How it works |
|---|---|
| The finding is the unit of work, not the document | A finding is its own record with a QA state, a remediation status, CVSS 3.1/4.0, CWE, OWASP, affected targets, evidence, versions and discussion. The report is composed from findings, not the other way round. |
| Everyone works in the same system | System owners, consultants and agents have scoped access of their own (section 3), instead of getting a PDF. |
| Narrative is structured content, not Markdown or HTML | ProseMirror JSON plus a Yjs state. HTML only exists as render output. |
| Report components are blocks in the text | First-class ProseMirror nodes (`componentBlock`, `componentInline`) whose props live in node attributes. The preview is the real Vue component, the same one the PDF uses. Report components (severity summary, findings table, finding details, scope table, severity scale) read the engagement's data. |
| Administrators can make components, and none of that code is trusted | A safe Vue-template interpreter (`@flawtrail/renderer/custom`): AST parse, allowlist, its own expression evaluator, budgets. It gets a report scope (`report.findings`, `report.attackPaths`, `report.scope` …) and nothing else. |
| Themes are settings first, code second | Structured, Zod-validated theme tokens edited in a visual designer. A theme can add a code package (`docs/THEME-CODE.md`) run by the same safe interpreter as components, and its settings schema decides what the designer shows. |
| Report sections have an editor each | Findings are written on their own pages, and the finding-details section is generated from the findings that passed QA. |
| Sessions live on the server | They can be revoked, and end when idle or too old. Agents authenticate with hashed bearer tokens instead. |
| Sign-in through the organisation's own provider | Microsoft Entra ID with PKCE + state, nOAuth-safe linking and a pinned tenant, plus a generic OIDC provider. Config in env or Settings, secrets encrypted. |
| Live editing in rooms | Yjs over a Nitro websocket with ticket auth, an awareness heartbeat and reconnects with backoff. A room is `finding:<id>` (a fragment per narrative field) or `report:<engagementId>` (a fragment per section). |
| Several web servers need PostgreSQL and nothing else | They tell each other over `LISTEN` and `NOTIFY`, and count and keep tickets in the database. No Redis to run, secure and back up for that. |
| PDFs come from a browser that can't reach the network | Puppeteer, own origin only, in a separate worker process fed by a PostgreSQL job queue. |
| AI is optional and tied to no provider | Pentest-specific actions (draft impact, draft recommendation, executive summary from findings), proposals as diffs. |
| Every change is in the audit log | Enforced by a test. Agent calls carry the token that made them. |

## 2. Workspace layout

pnpm workspaces + Turborepo. The boundaries are real: the worker must not
load Nuxt, the server must not load Vue node views, Storybook must load the
UI and renderer without the app.

```
apps/
  web/         Nuxt 4 app: UI, Nitro API, agent API (/api/v1) and MCP (/api/mcp),
               collaboration websocket, /print route
  worker/      Node process: PostgreSQL job queue → reports as PDF (Puppeteer) and Word;
               sends webhooks and email; starts plugins; makes backups; locks old
               engagements away; expires risk acceptances
  plugin-host/ Node process: runs plugin code in QuickJS; no database, no secrets
  storybook/   Storybook for @flawtrail/ui and @flawtrail/renderer
  website/     Nuxt: the public website, finished pages and an MCP server for the guides;
               app components with made-up data
  video/       Remotion: the product film, recorded in the app itself
packages/
  core/        Zod schemas + types: security vocabulary (severity, CVSS, CWE, OWASP,
               finding states and transitions, remediation, SLA), scanner parsers
               (@flawtrail/core/imports), report composition, theme tokens, component
               args, permissions, activity vocabulary, custom fields, AI actions
  db/          Prisma 8 schema and client, migrations, access rules, storage, seed
  ui/          Design system: Tailwind v4 tokens + Ark UI behaviour + Lucide icons
  editor/      Tiptap schema (server-safe entry), Vue node views, menus,
               collaboration helpers (@flawtrail/editor/collab)
  renderer/    Vue report renderer: theme → CSS, node renderer, report components,
               cover/TOC/header/footer layouts, paginator, safe custom components
  print/       From a laid out report to a PDF, pictures and a Word file, with Chrome: for the
               worker and the theme kit
  theme-kit/   flawtrail-theme: makes, shows and checks report themes on somebody's own computer
  vscode/      The extension for VS Code: report themes shown, checked and completed by the theme
               kit inside it
  plugin-kit/  The plugin contract: manifest, permissions, API types, results,
               sandbox, package and catalogue formats, test harness, command line
  telemetry/   Traces and metrics over OpenTelemetry; off without an address
  i18n/        The texts of the app and of reports in every language: reads locales,
               checks and syncs them, and puts them into what is built
locales/       A folder for each language, a JSON file for each area. The website has its
               own, in apps/website/locales
plugins/       The official plugins; their built files ship with the web app
themes/        The report themes that come with Flawtrail
ai/            The plugin for Claude Code
deploy/        The Helm chart for Kubernetes
```

Packages ship TypeScript/Vue source (no build step); Vite, Nitro and tsx
compile them. Server code imports only server-safe entries.

## 3. The domain

### Records
- **System**: something that gets tested (key, name, kind, criticality) with
  **owners** (who decide and accept risk) and **technical contacts** (who fix). Both
  can be people or groups.
- **Group**: people who get systems and fixes together, of the organisation or of one
  customer. People are added here, or a sign-in service says who is in it.
- **Customer**: a company the organisation tests for, with its key, contact, notes
  and usual report theme. Systems and engagements belong to one, or to nobody else
  than the organisation, and people can work at one.
- **Engagement**: a test of one or more systems: code (`PT-26-014`), type,
  status (planned → testing → reporting → delivered → closed, or cancelled),
  test window, team, scope items (in and out of scope), checklists, journal,
  report sections, delivered report versions.
- **Finding**: belongs to an engagement and usually a system. Two state
  machines:
  - **QA** (team only): triage → draft → in review → ready, with changes
    requested and dismissed. Triage holds agent and scanner results; a finding
    gets its number (`F-07`) when it leaves triage. Transitions live in
    `STATE_TRANSITIONS` in core and are checked on the server.
  - **Remediation** (after release): open → in progress → ready for retest →
    resolved, or risk accepted (with reason and end date) or false positive.
- **Inbox item**: a report nobody has placed yet, from a person or an agent.
  It is not a finding: lists, statistics, reports and plugins don't see it.
  Accepting it makes a draft in an open engagement, with the next number and in
  the name of whoever reported it, or adds its targets and evidence to a finding
  that isn't released. The engagement is required, because numbering, QA,
  the report and the release all belong to one; the system can wait. Without a
  system no owner gets the finding, so delivery warns about it.
- **Test request** (`packages/db/src/asking.ts`, `server/utils/asking.ts`): somebody asks for a
  test. draft → waiting ⇄ question → planned, declined or withdrawn. It holds the ids of its systems, all of
  one customer, and the names of what isn't in Flawtrail yet. Answers to the organisation's own
  questions are kept with the words of the question. Planning runs `createEngagement` and
  claims the request in the same transaction, so two people make one engagement. `revision` counts
  what whoever asked changes: nobody plans what they haven't read.
- **Evidence**: HTTP request/response, tool output, plain text, screenshots, files. Texts are
  typed into where they stand (`FindingEvidenceText.vue`) and saved when the focus
  leaves. `stripHttp` (`core/src/http-message.ts`) takes cookies and needless headers
  out of a pasted message in the browser, before anything is sent. It leaves a header
  that carries an attack, and the flags of a cookie that is set.
  Evidence can be internal (never shown to owners or printed). A picture can be
  replaced by one with parts blacked out (see *Blacking out a picture*).
- **Retest**: requested by an owner, performed by a tester, who saves the
  result and its proof (screenshots, requests, tool output) in one go; passed resolves the
  finding, failed reopens it.
- **Threads**: on a finding (internal, or shared with owners and fixers) or on a report
  section.
- **Finding versions**: snapshots taken on QA transitions, every hour of live
  editing and on request; any can be restored.

### Release
Delivering a report releases every finding that is *ready*: it gets
`releasedAt`, a remediation status of open and a deadline (`dueAt`) from the
organisation's days per severity. Delivery is refused while findings wait in
QA unless the lead confirms. A ReportVersion pins the theme version and gets
its PDF from the worker, so later theme changes never alter what was
delivered.

The **customer letter** (`packages/core/src/letter.ts`) is made from what
`loadLetter` counts. No finding's title or address is in that, so none can end up in
a letter. The browser's preview and the worker's file come from the same function.
`OrgSettings.customerLetter` turns it on, and only whoever may deliver gets it.

**Passwords on PDFs** (`server/utils/pdf-password.ts`). The file from the worker is kept as it
was made, sealed like every upload, and gets its password on the way out. So a changed password
counts for old versions, nobody has to make them again, and the worker never knows it. `asItLeaves`
is the one way out for a PDF of an engagement: `/api/assets/:id`, plugin exports and links use it.
It fails closed: a password that can't be read, or a PDF that belongs to no engagement, is
refused. `@libpdf/core` encrypts (AES-256, revision 6 of PDF 2.0), one file at a time, because
each is in memory as a whole: about 0.1 s for a usual report and over a second for one of 40 MB. The tests
read the result with pdf.js. The password is in a table of its own (`PdfPassword`, encrypted), so
nothing that loads an engagement gets it by accident, and only `pdf-password/show` gives it out,
with a line in the audit log. Word files have none: no library for that is kept well enough.

**A report by link** (`server/utils/report-links.ts`, `packages/core/src/sharing.ts`). The address
is `/shared#<256 random bits>`. A browser doesn't send what is after the `#`, so it is in no
log, no referrer and no link preview; the page posts it. The database has its SHA-256 and a
scrypt hash of the password. `reportLinkState` decides whether a link works each time, from its
dates, the engagement's status, its maker's account and the settings, so nothing has to be
switched off when one of these changes. A link that ended and one that never was get the same answer.
Only wrong tries count against the limits: per network, per link and network, and per link. The two routes
under `/api/shared/` never look at a session.

### Access (`packages/db/src/access.ts`)
Every engagement and finding request goes through one function that answers
*what may this person do here*. The web app asks it for each request
(`apps/web/server/utils/access.ts`) and the worker before each email:

| Who | View | May |
|---|---|---|
| Engagement member (lead, tester, reviewer, agent, observer) | Full | By member role: write, review, manage, deliver |
| `engagements.view_all` (pentester, security lead, admin) | Full | By permission |
| `systems.view_all` (viewer, customer contact) | Released, on every system they can see | Customer contacts remediate and accept risk |
| Owner or technical contact of a system with released findings | Released | Remediate; owners also accept risk and add technical contacts |
| Assignee | Released, that finding | Remediate |

Somebody is one of the last two by name or through a group. Nothing asks a group for its
members on its own: `lookedAfterBy`, `givenTo`, `ownersOf` and `fixersOf` cover both ways, and
every wall below holds for the person, not for the group.

Around all of that are the walls between **customers**. A system and an engagement
belong to one customer, or to the organisation itself, and always to the same one as
each other. `Viewer.customers` says which ones somebody is let in to: null for a
colleague who isn't limited, some for one who is, and one for people who work at a
customer. `letIn` and `wall` ask it first, so neither membership, ownership nor a
right to see everything reaches past it. `viewerOf` also cuts a role down to what
it may mean there: `CUSTOMER_PERMISSIONS` for people at a customer, and nothing of
`EVERYWHERE_PERMISSIONS` for a limited colleague. `e2e/customers.spec.ts` walks
every address of the API with another customer's ids, and expects the same answer as
for ids that don't exist.

Consultants and agents see only engagements they are members of, and a connected
app only those where the person who connected it can still write. Closed and
cancelled engagements are read-only. A released view never contains the QA
state, triage, internal evidence, internal threads, assignees or the source
of a finding, and never mentions unreleased findings, also not in activity
feeds or search.

Who may read a comment is up to its thread, and an internal thread never becomes a
shared one. Sharing an internal comment (`shareComment` in
`server/utils/discussion.ts`) moves it to a shared thread of its own, so nothing
else in the old one has to be kept back. `Comment.answersId` remembers what it
answered. Somebody who can't read that is told that there is one, without its id.

The inbox (`server/utils/inbox.ts`) belongs to no engagement, so it has a
permission of its own: `inbox.triage` sorts it, and only into open engagements
that person sees in full. Everyone else sees only what they reported
themselves, the reason when it was dismissed, and the finding it became if they
can open that. The suggestion of where a report belongs (`matchPlaces` in core)
compares its addresses and words with systems and scopes, and is shown only to
people who sort.

A test request has three sides (`requireAsk`). Whoever asked reads all of it and, until it is
decided, changes it. The technical contact sees it once it is planned, without what
somebody is worried about, the answers and the questions back. The team is whoever manages
engagements and is let in to that customer, and never sees a draft. Everybody else gets the
answer for a request that doesn't exist. `askScope` says which systems somebody can ask about.

Files follow the same rules. Evidence is readable by whoever may read its
finding (internal evidence only by the team), and by whoever may open a
delivered report that shows it, also after the finding got another picture.
Browsers ask again each time before they show their own copy of it, so what was
deleted or taken away stops opening. Images placed in report
sections or finding text are stored with their engagement and readable only
by people who can open that engagement, or by the PDF worker's print token
for it, so a link to one doesn't leak outside the engagement.

### Blacking out a picture
`PictureEditor` in `packages/ui` covers parts of a screenshot, adds boxes and
arrows, or crops it. Everything happens in the browser, and the result is a new
flat picture drawn from pixels: no layers, none of the metadata, and nothing of
what a crop left out.
- **Black out** is the first tool. It paints whole pixels, so no half
  transparent edge is left.
- **Blur** is not a real blur, which can be undone or matched against likely
  passwords. The area becomes at most 4 × 4 averages, each over 96 pixels or
  more unless the area is smaller, rounded to 16 steps, and only those are
  smoothed (`picture/blur.ts`). The rough colour is left, so bold and thin
  writing can still differ. The editor says to use black out for passwords.
- **Before an upload**: a screenshot for a finding, a retest or the inbox, or
  one on its way into a text, can be blacked out first. Then the original never
  leaves the browser. Several screenshots dropped on a finding at once are
  uploaded as they are.
- **On a finding**, the new picture takes the place of the original on every
  finding and inbox report where that person may change it, and the original is
  deleted (`POST /api/evidence/:id/picture`). Whoever saves is told first where
  it stays: a delivered version is frozen and keeps it, with its PDF. A PDF or
  Word file of the unfinished report, an export, a backup, or a copy somebody saved isn't
  changed either.
- A picture that is already in a text can't be blacked out there. Earlier
  versions of the text would still show the original. Remove it and insert it
  again, and treat the secret in it as known.

### Found before
`similarity` in core compares a finding with earlier ones: the words of the title
(with the organisation's synonyms as one word), CWE, system and template. The query
starts from `fullScope`, so nobody is told of an engagement they can't open, and an
owner never sees any of it. Description, impact and recommendation can be used again.
Steps, addresses, rating, evidence, comments and pictures stay with the test they
belong to. The activity feed says that an earlier text was used, not which one.

### Agents and imports
- An agent is a `User` with `kind: "agent"`, an owner, and API keys: bearer tokens, `ApiToken` in the
  database (`sk_` + 32 random bytes; only a SHA-256 hash is stored). They work only
  on `/api/v1/**` and `/api/mcp`, have an optional expiry, are rate limited, and their
  permissions are capped to `agent.submit` and `imports.run` whatever role the agent has.
- What a key may do besides reading is a list (`TOKEN_RIGHTS` in core): `findings`, `report`, `log`,
  `imports`, `engagements`, `themes`, `inventory`, `inventory_read`. A connected app gets the same list from what the person chose
  (`rightsOf`). Every operation asks `assertAgentMay` for the one it needs, and each route and
  each MCP tool names it, so the API reference and `tools/list` say the same.
- `callerOfKey` in `server/utils/auth.ts` turns the row into who is asking, at every request, and is
  the only place that does. Where the key works is one of these:
  - *Selected engagements* is `onlyIn` on the viewer, which every scope in `packages/db/src/access.ts`
    adds to the teams the agent is on. It can only take away. An engagement that such a key creates is
    added to its list in the same transaction.
  - *All engagements* (`followsOwner`) is what the owner can write in now, through the same `actsFor` as a
    [connected app](#connected-apps-signing-in-from-a-tool) that got everything: nothing with AI
    turned off, no team needed, and the agent joins one with the first thing it does there. Only the
    owner, or somebody who opens at least as much, can create one (`mayFollow`) or make somebody the
    owner of an agent that has one.
  - `everywhere` is every team the agent is on. Only keys from before there was *All engagements* have it.
- `engagements` creates them with the rights of the agent's owner, who leads them. The owner is looked up
  at each use (`plannerFor`), not kept with the key.
- `themes` belongs to the organisation and to no engagement, so where the key works says nothing about it. It hangs on
  who gave it (`agentMay` in `server/utils/agent-rights.ts`), who has to manage themes at every use. Nobody
  from a consultancy or a customer, or with only some customers, can give it.
- `inventory` and `inventory_read` hang on whose inventory instead: `inventoryOf` on the key or the connection has ids of customers,
  `own`, or `*`. Each use asks both that and what whoever gave it may do now (`customersOf` in `server/utils/agent-inventory.ts`). An agent is a
  source of its own there (`agent:<its id>`), which starts with the customers of its key and lets new assets wait. A key without
  `inventory_read` is told only what was wrong in what it sent, never what became of the rest (`told`). A large file waits for the worker,
  which asks the web app whether the key still works before it reads it.
- What an agent writes in a theme is its draft, never a version. `Theme.agentChange` keeps the draft from before the first
  change that no person has published or undone, and a revision (a hash of the draft) stands for what the writer
  read. `server/utils/theme-drafts.ts` turns a draft into the files of its folder and back. In place of a stored
  picture or font a file only names it, and only what the theme has already can be named, so nobody gets a file by
  guessing its id.
- `preview_theme` is a job (`theme-sheet`) of a lane of its own: the worker opens the print view with a token for that theme
  and that revision, and the picture goes when the agent has it.
- A **key of a person** is the same row on a human `User`, made in `server/utils/own-keys.ts`. Its caller
  is an agent in all but name: the capped permissions above, so no page's right comes along, and
  `actsFor` is the person themselves with `direct`, so it writes as a tool that
  [writes in their name](#connected-apps-signing-in-from-a-tool). The same rule decides who may have one
  (`mayHaveKeys`), looked up at every request. It is refused at `/api/mcp`. No page and nothing a page asks
  takes a key, so a key can't create a key.
- Agent findings always arrive in triage; the agent never decides severity
  for the report. `log_note` writes to the engagement journal, `log_activity` to its
  activity log, and `add_comment` to the discussion of a finding, always internal.
- With the `report` right it writes in the report too (`agent-edit.ts` for findings, `agent-report.ts` for
  the sections). Both go through `collabRooms.change`: in one transaction that holds the row, the live
  document is saved, compared with the revision that the agent read, changed and saved again, and only then
  do the people who have it open see it. Each change leaves a version from before and one from after.
  `assertSeen` and `assertSectionsKnown` stop a decision or a delivery about a text that the person wasn't shown.
- Text from an agent is Markdown (`agent-text.ts`). What Markdown can't say, such as a component, is a
  `{{keep n}}` line, and a block that comes back unchanged keeps the node it had, with its comments.
- An agent can add evidence to a finding until it is released. Once it went to QA, what comes
  in is internal, so what somebody checked stays as it was until a person puts it in.
- What an agent can't place goes to the shared inbox. The answer never says
  whether the system it named exists, so reporting can't be used to look up
  systems. One agent can have 200 reports waiting.
- Scanner parsers (Burp XML, Nessus, Nuclei JSONL, ZAP, SARIF) are pure
  functions in core. Instances of the same rule are grouped into one issue
  (per host, or across hosts where that reads better) with a fingerprint of
  tool, rule and group; an import adds new targets to an existing finding
  with the same fingerprint instead of duplicating it, and skips
  informational issues unless asked.
- Findings people wrote elsewhere don't go through triage: whoever brings them
  in has read them, and they become drafts of theirs. Every format has a reader
  in core: `readFindings` for Markdown, `finding-tools/` for the exports of
  SysReptor and Ghostwriter. They only gather what is written; `composeFinding`
  makes the finding of it, so the preview, the pictures and the import are the
  same for all. `writeFinding` does the opposite, for the download. The browser
  opens the archives, within limits, and shows the result; the server gets
  findings or templates like any others and never unpacks anything.
- The MCP endpoint speaks JSON-RPC over HTTP (`initialize`, `tools/list`,
  `tools/call`) with the same tool schemas the REST API validates.
- Plugins add tools to both (`utils/plugins/tools.ts`). A tool runs with the agent's
  rights and within its level: one that reads can't write, and neither that nor one
  that writes can send anything but a `GET` elsewhere (`refusedAt` in the plugin kit,
  asked for every call). One that asks first makes a `PluginRequest`
  (`utils/plugins/requests.ts`). Whoever may edit the finding approves exactly the text
  they were shown: the approval names its version, and only one can claim it. The tool
  then runs as that person. An agent that takes its request back has to win the same
  claim, so a yes and a cancel never both get through. A run that was cut off is put back
  with a warning, because what it sent may have arrived.

### Connected apps: signing in from a tool
The MCP authorization specification: OAuth 2.1 with public clients, the code flow and
PKCE. The REST API uses the same. `server/utils/oauth.ts` has the protocol, without a
database, and `server/utils/connections.ts` what is stored. The page is
`pages/oauth/authorize.vue`.
- **An app finds the way in.** `/api/mcp` answers `401` with the address of
  `/.well-known/oauth-protected-resource/api/mcp`, and `/api/v1` with its own. Both lead to
  `/.well-known/oauth-authorization-server`. All addresses come from
  `NUXT_PUBLIC_ORIGIN`; without it there is only the way with an API key.
- **A key opens one of the two.** `AgentConnection.resource` says which, and it is checked for
  the code, at every renewal and at every request. A server that somebody was tricked into
  using for one can't use what it got at the other.
- **Writing as the person** (`AgentConnection.direct`) exists only for `/api/v1`, when the app
  asked for `scope=direct`, the person ticked it and may write findings. The answer to the
  token request says what was given, and what is asked for at a renewal is never read. At every
  request `actsFor.direct` is worked out again from what the person may do then. A finding is
  then written by the same code as in the browser, with the person's rights. The audit log
  has the person, and the connection beside them.
- **What keeps AI out keeps every app out**, because the name of an app is what it says about
  itself. Only a connection that writes as the person gets past `aiMayRead`: they were told so
  on the page, and it does nothing they can't do themselves.
- **Clients aren't stored.** Anybody may register, so the `client_id` is what the
  app said about itself, signed with a key made from `SECRETS_KEY`. Changing that key
  makes apps register again. The server doesn't read client descriptions from
  addresses (Client ID Metadata Documents): it would have to fetch what strangers
  name, and clients that see the feature don't fall back to registering on a closed
  network.
- **It acts as an agent, with the limit of a person.** `AgentConnection` joins an
  agent account, made for that app and that person, and the person. The caller
  carries the person along (`actsFor`), and `teamScope` in
  `packages/db/src/access.ts` lets it reach an engagement only when it was chosen on
  the page, the agent is on the team, and the person may write there now. One that was
  let in to everything (`everywhere`) needs only the last of these, and joins a team with
  the first thing it does there. Nothing has to be cleaned up when they leave. Their account, their right to connect apps and
  the agent are looked up at every request too. Such an agent can't get `sk_` keys,
  which wouldn't have that limit.
- **Files** come to `PUT /api/uploads/<name>` with a pass from `get_upload_address` or `import_scan`:
  signed, for ten minutes, good for nothing else. It names the token or connection that asked,
  which is looked up again when the file comes. A file is the agent's own until it is on a finding.
- **It makes engagements**, over MCP and REST, only when it was let in to everything, may
  submit, and the person plans engagements. `createEngagement` runs with the person's rights,
  and they lead it. The agent can't change it afterwards, and can't pick a classification:
  when new ones get one that AI is turned off for, it is refused.
- **Tokens** are random, stored as SHA-256 hashes, and work only at the address they were
  asked for: a code for a minute, an access token for an hour, a refresh token once. A code or refresh
  token that comes back ends the connection. Only a refresh token has half a minute more, for an
  answer that got lost on the way: that gives other tokens and spends the first ones. Losing the
  right to connect only stops it, so nothing is used up and it goes on when the right comes back.
- **An app outlives the session**, so an open session isn't enough to let one in:
  more than ten minutes after signing in it takes the password, or a new sign-in
  (`confirmUnlessRecent`). A new password, and signing somebody out everywhere, end all
  their connections and revoke the keys they made for themselves (`endConnectionsOf`).
- **The page can't be talked into anything.** It isn't shown in a frame, chooses
  no engagement beforehand, and offers everything first only to somebody who has none to
  choose. Only a `POST` from our own origin with a session counts. The
  whole request is read again then. A request that is wrong never sends the
  browser on by itself, because anybody can register an address to be sent to:
  the person sees what is wrong, and a link.
- The page asks for `resource`, the address the token is for. Without it, somebody
  else's MCP server could name this one as its sign-in and be handed the token.
- Registering, tokens and `/api/mcp` look at no cookie, so programs in a browser may call
  them from any site (`middleware/01.security.ts`). `/api/v1` isn't open to other sites.
- Connections aren't in backups. A restored one could bring back what was ended.

### The activity log
`LogEntry`: what somebody ran, from where, against what and when. The journal's notes
(`EngagementNote`) say what was found out, the log what was done. [The guide](ACTIVITY-LOG.md).
- **Who sees it** is who has the full view of the engagement (`scope: "full"`): its team and
  the people who lead security. Never owners, customers or plugins. An agent reads what the
  engagement's team can, and changes only its own.
- `server/utils/activity-log.ts` has everything that reads and writes it, and
  `packages/core/src/activity-log.ts` what needs no database: cleaning up text, reading a CSV
  file, and the answer to *Was this us?*. That answer says what the log has and never that it
  wasn't us, because a log can miss something.
- **Sending twice is harmless.** An entry can have a `key`. It is stored as a hash of the
  sender and the key, unique in the engagement. An imported file makes its own keys from what
  a row says, so the same file adds nothing the second time.
- **Passwords in a command** are looked for (`withoutSecrets` in core), and people and agents
  are told. Nothing is taken out before somebody says so, because the log is what they
  compare with a customer's logs.
- **It grows fast**, so there are limits: 200 entries in a call, 5,000 rows in a file, 20,000 in
  an engagement. The list is read a page at a time by `(engagementId, startedAt, id)`.
- Adding and changing entries is in the audit log, without what they say. It isn't in the news
  on the overview, nor in a webhook for *All events* (`QUIET_ACTIONS` in core): an agent can do
  it a hundred times a day.
- **In the report** it is a component, `activity-log`. The entries go with the report's data only
  while a section has it, with only what it shows, so a delivered version holds no commands that
  weren't printed.

## 4. Key decisions

### UI foundation — no Reka UI, no Nuxt UI
Nuxt UI is built on Reka UI, so both are out. Behaviour comes from **Ark UI**
(Zag.js state machines — accessible, maintained, with the primitives this
product needs: Combobox, Menu, Popover, Dialog, Tooltip, Tabs, Select,
Splitter, ColorPicker, NumberInput, SegmentGroup, FileUpload, Toast). The look
is ours: `@flawtrail/ui` wraps Ark in styled components built with Tailwind v4
and Lucide icons, documented in Storybook.

### Narrative model
- Narrative is ProseMirror JSON (Tiptap schema from `@flawtrail/editor`).
- A finding's four narrative fields (description, impact, steps to reproduce,
  recommendation) are four `XmlFragment`s in one Yjs document, so one socket
  serves the whole finding and several editors share one awareness. A report
  is one Yjs document with a fragment per section.
- What isn't in the document (facts, state, evidence, comments, section names)
  is saved through the API. `recordActivity` then sends the rooms of that
  finding and engagement one "changed" message, and open pages fetch again.
- The server persists the Yjs update plus a JSON projection per field or
  section, which search, rendering, AI and versions read.
- Components are nodes (`componentBlock` / `componentInline`, attrs
  `{ name, props }`), props typed by the component's arg schema.

### Several web servers
Any request can go to any of them. What they have to agree on is in the database.
- **A text that is open on two servers** has a room on each (`server/utils/collab.ts`).
  They send each other edits and cursors, a few times a second at most
  (`collab-servers.ts`, over the channel in `packages/db/src/channel.ts`). Messages are
  numbered: whoever missed one compares what both have, and asks for the rest.
- **None of them is in charge.** Whoever saves locks the row, puts what is in the
  database together with what it has, and writes that (`collab-store.ts`). Two that save
  at the same moment both end up in it, and when one dies the others save what it told
  them.
- **The JSON gets into a document once.** When it is newer than the Yjs state, after a
  write from the API for example, the server that saves turns it into edits, and uses them
  itself only when they are in the database. Two servers that did this by themselves would
  have every paragraph twice.
- **When they can't hear each other,** each looks in the database every three seconds.
- `Counter` (rate limits), `LiveTicket` (the way into a room) and `LiveMessage` (what is
  too long for `NOTIFY`) live for minutes. They are `UNLOGGED`: fast, empty after a crash,
  and in no backup. One statement counts an attempt and decides about it, so attempts at
  the same moment can't get past a limit together.

### One renderer, Vue all the way
`@flawtrail/renderer` renders a composed report (sections + generated finding
details + engagement data + theme version) with Vue: cover → table of
contents → body → per-page header, footer and watermark.
- `composeReport` in core turns sections and findings into one document; the
  report components read `ctx.report` (findings, scope, team, dates, attack
  paths). A step of an attack path loses its finding when that finding
  isn't in the report, so a report never names one it leaves out.
- **Live preview** runs the paginator in the browser on the live sections.
- **PDF**: the worker opens `/print/<engagementId>` (authorised by a
  short-lived signed token that also unlocks that engagement's evidence
  images) in Chromium, which runs the same paginator, then `page.pdf()`.
- **Pictures in a file**: screenshots go in without loss, and only photos as JPEGs. One with
  more pixels than paper shows is drawn again with fewer, still without loss, when that makes
  it lighter. If all of them together wouldn't fit in the largest file that can be kept, the
  largest get fewer pixels first, down to 1920 × 1080, then become JPEGs, and lose more pixels
  only when that isn't enough (`report-pictures.ts` in core). The print view
  (`packages/renderer/src/print`) and the maker of Word files (`packages/print/src/word.ts`) share that. They
  differ in what a picture weighs: Chromium writes a JPEG into a PDF as it is, and of any other
  picture the colours of every pixel, compressed.
- **On screen** the pages are laid out with empty pictures of the right size, and each
  real one is fetched when it is nearly in view (`composables/useNearPictures.ts`).
- **Word** (`packages/renderer/src/docx`): the worker asks `/api/print/<engagementId>`
  with the same token, so what may be in a report is decided once for both. It builds
  the file from the content with the `docx` package, not from the PDF or its HTML. The
  built-in components have their logic in `components/views.ts`; the `.vue` files and
  `docx/components.ts` each draw that. Custom components and theme code are rendered to
  Vue nodes, which `docx/nodes.ts` walks. Everything in a report counts as hostile: text
  is only ever text, the only fields are ours, links go to http, https and mailto, and
  pictures come from uploads. Chromium draws the ones Word can't show again as PNG or JPEG.

### Pagination (own implementation)
Paged.js is unmaintained, so Flawtrail has a small block-level paginator: blocks
are appended to fixed-size pages until the content box overflows, then split
by type — paragraphs at word boundaries, tables by rows with repeated
headers, lists by items, code by lines, callouts by child blocks. Figures are
atomic, and so are components unless they are marked `data-flow`. Headings keep
with the next block. The TOC is laid out first with fixed-width number slots,
then filled in, so it never shifts.

On the screen (`live`) this happens in steps of a few milliseconds, with room for the
browser in between, and the first pages show while the rest is laid out. A newer text
drops a layout that isn't finished. Blocks are drawn one at a time (`layout/blocks.ts`), and
pages whose blocks came out the same as before stay the elements they were, so writing
makes a page or two. Pages out of sight stay in the document but aren't drawn
(`content-visibility`), so each page starts its own count of figures. The PDF is laid
out in one go, with every page drawn.

### Themes and immutability
A theme has a draft (what the designer edits) and immutable numbered
versions. Live reports render with the theme's latest version; a delivered
ReportVersion pins the version it was delivered with. Themes import and
export as JSON with assets embedded. How the app itself looks and the report
theme are independent.

An engagement can stay on a version (`Engagement.themeVersionId`). Everything that draws
or checks a report asks for its theme with both, `themeId` and `themeVersionId`
(`ThemeChoice`), so the preview, `/print`, the letter, the labels and the fields on
findings always agree. A change of theme clears it.

A theme can ask for more on each finding (`findingFields` in its tokens). Which
fields a finding has is worked out in one place, `findingFieldsFor` in
`packages/db/src/finding-fields.ts`: the organisation's own first, then what the
published version of the engagement's theme asks for. The values are all in
`Finding.fields`, by key, so another theme loses none. Only what the theme asks
for goes into a report's data; the organisation's own fields stay out.

### How the app looks
Colours, sizes and the simple parts (button, field, badge, notice, a choice of a few)
are plain CSS in `packages/design`, which uses nothing else of ours, so a page outside
the app can look the same: its `README.md` says how. `packages/ui` has the components,
and gives Tailwind the same names.

`packages/design/src/look.ts` turns the organisation's choices (colour, greys,
menu, corners, typeface) into CSS variables, and `app.vue` puts what differs
from the usual look in the head. A value is always one of a fixed set, or made
from a checked colour, so nothing a person typed becomes CSS. Text is moved
lighter or darker until it reads at least as well as in the usual look; the
tests go through every tone and a range of colours. The usual values stand in
`packages/design/src/styles/tokens.css` too, and a test keeps the two the same.

What each person chose (text size, spacing, contrast) is an attribute on
`<html>` from the server's first byte, and the style sheet does the rest. Text
and spacing are therefore in `rem`, corners are `--sk-radius-*`, and a new
component should use those rather than pixels. A report is the exception: its
sheet in the editor, the preview and `/print` follow the theme only.

Light or dark belongs to the device. The organisation decides what people start
with; `useAppearance` remembers whether someone chose for themselves.

A shared theme (`packages/plugin-kit/src/theme.ts`) is one JSON file on the
same signed list as plugins. `packages/core/src/theme-share.ts` puts an
invented company in and notes which values those are. Adding the theme puts the
organisation's own there and keeps what came in as `Theme.origin`. An update
compares three ways, came in, new and now: what someone here changed wins, and
the result goes into the draft. Trust is shown but nothing is refused for it,
because a theme can't run or send anything. See `docs/THEMES.md`.

The themes that come with Flawtrail are the same kind of file, built from
`themes/<id>/` by `plugins/build.ts` into `plugins/dist/themes` and signed onto the
same list. `themes/versions.json` holds the SHA-256 of every version, so a version
can't change. `server/utils/theme-sources.ts` puts the list and the files on board
together: the newest of both is offered, and without a list the ones on board are.
A new installation adds them from there (`packages/db/src/setup/themes.ts`).

What changes on the pages is worked out in the browser (`ThemeCompare.vue`): both
versions are paginated by the usual paginator, pages are matched by their text, and
two are the same when their boxes, text, colours and pictures are
(`app/utils/compare-pages.ts`).

A theme can be written as code: templates, CSS and a settings schema stored
in its tokens, so all of the above applies to them. `packages/renderer/src/theme`
interprets them and hands the paginator the same marked-up parts
(`data-sheet`, `data-flow-src`) as the built-in layout. `program.ts` has no
Vue components in it, so the server runs the designer's full check before
publishing. The built-in layout also exists as templates; tests hold the two
to identical output. See `docs/THEME-CODE.md`.

`packages/theme-kit` shows and checks a folder with a theme without the app. It lays reports out with
the same `PrintView` and makes files with the same `packages/print`, so its pages are those of the
app. Its own page answers only this computer (`src/server.ts` checks the Host), and its Chrome reaches
nothing but that page. `check --visual` measures in the page (`page/inspect.ts`), and contrast from a
picture without the text. `build.mjs` makes one npm package without dependencies. See `docs/THEME-KIT.md`.

**Inspect** rests on `packages/renderer/src/trace.ts`. With a trace in the render context, the templates leave the file, line and
instance on each element (`data-trace`), which survives the paginator's clones, and `paginate.ts` notes every
decision where it takes it: what was measured, what remained, and which rule won. Without a trace, as in the app and in every
exported file, nothing of that is there, and tests hold the pages to the same HTML. `page/inspector` in the kit makes one
model of a selection out of it (`src/inspection.ts`), which the page, the panel in VS Code and the MCP server all show. None of them
measures a second time or works a reason out of positions.

`flawtrail-theme mcp` answers agents over stdio. To find an open preview, `dev` leaves a small file with its port and a key in a
folder that only the same user can read (`src/mcp/previews.ts`), and it goes when the preview does, also when it is killed.
Without a preview it lays the pages out itself. It has no tool that changes a file.

`packages/vscode` is that kit in VS Code. It knows nothing about themes itself: every answer comes from the kit's
`--json`, run with VS Code's own Node (`src/kit.ts`), so nobody has to install anything else. The kit ends when VS Code
lets go of it, however that happens (`src/start-kit.mjs`). The preview is the kit's page in a sandboxed frame, and the
inspector's panel is a view of its own. Between them go only the messages that `src/inspection.ts` in the kit describes. Both
sides check the frame, the origin, the session and the shape of each, and a file is only opened when the kit knows it in that theme.

### Uploads
`packages/db/src/storage.ts` is the only way to a file, for the web app and the
worker. An `Asset` row describes the original (type read from the bytes, size,
SHA-256), and its path is `kind/ab/<sha256>.<ending>`, so the same file is kept
once. `files/seal.ts` encrypts it with AES-256-GCM before it goes anywhere: a key
derived from `SECRETS_KEY` for files alone, a random nonce, the path as
authenticated data, and in front a marker, a format version and which key it was.
`files/places.ts` is where it goes: the folder `UPLOADS_DIR`, or an S3 bucket
(`files/s3.ts`, signed with `aws4fetch`). With a bucket, a file that isn't there
is looked for in the folder. Nobody gets an address in the bucket: downloads go
through `/api/assets/[id]` and its checks.

A file that isn't encrypted is refused, so nobody can put one in by way of the
storage. `pnpm files:move` (`files/move.ts`) moves what is still in the folder to the
bucket. A file is deleted under a lock on its path, because somebody else may upload
the same one at that moment. A PDF or Word file whose pictures couldn't be read fails
and is tried again, rather than coming out without them. Only whoever asked for a Word
file can fetch it, as long as their role has `reports.word`, and it is deleted
after a day. What this doesn't protect is in
`docs/OPERATIONS.md`.

**Light copies.** People look at a copy of a large picture that is at most 1600 pixels wide,
without loss (`files/light.ts`). Pages ask for it with `/api/assets/<id>?w=1600`, which has the same checks as the
original and answers with the original until there is a copy. Opening a picture large, downloading,
printing, agents and the API never ask for it. The worker draws it in Chromium (`worker/src/light.ts`),
soon after an upload, or after the first look at a picture that was there before. There is one
job for all of them, so it draws one at a time however many workers there are. A picture gets no copy when it is
small, moves, or wouldn't be at least 30 % smaller. The copy lies beside the original as
`<sha256>.light`, encrypted the same way, and is deleted with it, under the same lock. Backups and locked
engagements leave it out, because it can be made again. What the worker knows about each is in `LightCopy`.

### Backups
`packages/db/src/backup/`, run by the worker and by `setup/backup.ts` on the
command line. The web app only asks for one and shows how they went: it doesn't
get the settings, and learns from the `BackupPlan` row what the worker is set up
to do.

```
daily|weekly|before-restore/<when>/data.0001 …   the rows, compressed, in parts
daily|weekly|before-restore/<when>/contents      what is in it, written last
uploads/<which key>/<path>                       each upload once, for all backups
```

The rows come from `COPY … TO STDOUT` for every table in one read-only
transaction, so they are of one moment, and nothing but PostgreSQL itself is
needed. Everything is sealed with `files/seal.ts`, under a key derived for backups
alone, with its own place as authenticated data: a part can't be swapped with
another. Without `contents` a backup was never finished. After it is written it is
read back, and only then does it count.

A restore reads all of it before it changes anything. Then, in one transaction,
it drops our tables, runs the migrations the backup knew, fills them and puts the
foreign keys back; newer migrations come after that. So a backup holds data and
no commands that would be run. `LEFT_OUT` in `make.ts` names the tables that aren't
in one, with the reason; a test fails when a new table is in neither.

### Locking away
`packages/db/src/lock/`, run by the worker one at a time. Everything secret about a delivered
engagement becomes one encrypted file, and what it was made from is deleted. Losing somebody's
findings is the worst thing this could do, so the order is fixed:

1. **Key.** The server makes a passphrase, shows it once and forgets it. What it keeps is the
   salt and a public key (X25519) made from the passphrase with scrypt. The person types the
   passphrase back, the server makes the public key again and compares. Nothing is locked before that.
2. **Stop.** The engagement gets the state `locking`: it can be read, and nobody can change it.
   Open editors are saved and closed. The job starts ten seconds later.
3. **Write.** The worker removes what an attempt before this one left. In one read-only transaction
   it writes the rows and then the files into the locked file, in parts. A part is an upload
   like any other: its record first, then the file.
4. **Check.** It reads all of it back from the storage, opens it, compares every table and every file
   with what it wrote down, and unlocks it once for real in a schema of its own, which it throws away.
5. **Delete.** One transaction: it holds the engagement and its rows, reads them once more, and goes back to
   step 3 when anything is different from what is in the file. Otherwise it deletes the
   rows, empties the columns, keeps a mark for each finding, writes down which files have to go
   (`RemovedFile`), and sets the state `locked`. Before the commit nothing is gone. After it nothing is left to decide.
6. **Tidy.** It deletes those files, and a row in `RemovedFile` once the storage has let go of its file.

Stopped anywhere, it starts again at step 3 or goes on with step 6. A clock in the worker looks for
engagements nobody works on any more, so a lost job doesn't matter either. When it fails for good before
step 5, the engagement is as it was and says why.

The file has a marker, a version and a header that anybody can read, and then segments of 1 MB, each
AES-256-GCM with a counted nonce, so none can be changed, moved, repeated or left out. Every file has a key of its own, in a
box that only the private key opens (X25519, HKDF-SHA256, AES-256-GCM). All of it is Node's own cryptography. The passphrase has 28
random letters out of 31, about 138 bits. A large quantum computer could get the private key from the public one, which is in the
header: the parts of the file are encrypted with `SECRETS_KEY` too, as every upload is.

There is no splitting of the passphrase so that two of three people can open it. The audited library we found for that in
JavaScript is at version 0.0.4 and had its last release in January 2025. Nobody should lose their
findings over it. Keep the passphrase in two places instead.

Unlocking: the server makes the private key from the passphrase, opens the key of this one file with it
and hands that to the worker, encrypted with `SECRETS_KEY`. The worker reads and checks the whole
file, puts the files back, and then in one transaction the rows and the state. For
reading only, the old file stays until it is locked again, which needs no passphrase: the public key is
enough. That is an ordinary lock, so what happened meanwhile isn't lost.

`TABLES` in `lock/tables.ts` says for every table whether its rows go into the file, stay without
their text, stay, or are deleted. A test reads the Prisma schema and fails when a table isn't in it, or
when a column that points at an engagement, a finding, a report version or an upload isn't accounted
for. The database helps too: a trigger refuses new rows for an engagement that is locked, and a check
refuses text in its own row, so a request that was already on its way can't put anything back.

The file says which migrations its rows are from. A newer Flawtrail makes those tables in a
schema of its own, fills them, runs the newer migrations over them and takes the rows from there.
So **a migration has to work when only the rows of one engagement are there**. A file of a newer version is refused.

**Deleting after a time** (`lock/clean-up.ts`) uses the same list: `cleanUp` says with what a table goes.
The worker asks for each delivered engagement what its customer's time, or else the organisation's, means
for it (`cleanUpFor` in core). It announces that at least 30 days before, reminds 7 days before, and asks the same
question once more in the transaction that deletes. So a setting that was changed, a new delivery or somebody who
keeps the engagement longer always counts, also at the last moment.

### Background processing
A `Job` table consumed with `SELECT … FOR UPDATE SKIP LOCKED`, no Redis
(`apps/worker/src/queue.ts`). Workers claim job types they know, heartbeat
while busy, retry with a growing delay, and take over jobs whose worker died.
On `SIGTERM` a worker hands its job back. Chromium runs with network access
limited to the app's own origin. A timer in the worker looks for pictures that wait for
their light copy, and reopens findings whose
risk acceptance has ended and records it in the audit log.

Webhooks (`packages/db/src/webhooks.ts`, `docs/WEBHOOKS.md`) hang off the
audit log: whoever writes an `ActivityEvent` queues it for the webhooks that
want it, and the worker delivers in lanes of their own, so a slow receiver
never delays a PDF. The payload is built field by field and leaves finding
titles and text out. `packages/db/src/outbound.ts` decides where requests may
go: public addresses only, unless the operator allows a host, checked on the
same DNS answer the connection uses.

Email (`packages/db/src/email.ts`) hangs off the audit log too. Whoever writes
an event adds a row to `Email` for each person something now waits for: a kind
and ids, never text. Deadlines, and systems that are due to be tested again, have no event, so the worker looks for them every
five minutes, and a unique key makes each one told once. Two minutes after a
person's first row, one job per person gathers them all, so a delivery with
twenty findings is one email. `apps/worker/src/email.ts` then asks again whether
the person is active, wants this kind, may still open the finding and still has
something to do there; the rest is skipped. A row is marked as being sent before
the message is handed over. If the connection or the worker dies after that,
nobody knows whether it arrived, and it is closed as failed instead of being
sent twice. `composeEmail` in core writes the text. It gets a finding's title
only when the organisation allows it, and nothing people wrote can become a link.

### Plugins
What they are for and where the line with core goes is in
`docs/CORE-OR-PLUGIN.md`; how to run and write them in `docs/PLUGINS.md` and
`docs/PLUGIN-DEVELOPMENT.md`.

- **One file, approved by its hash.** A plugin is a JSON file with the
  manifest, the bundled code, screens and report components. An administrator
  approves exactly the permissions and hosts in it (`utils/plugins/manage.ts`).
  Its SHA-256 is checked each time it is read from the database.
- **Code runs elsewhere.** The web app opens a connection to `apps/plugin-host`
  and sends the code and the input; the plugin's calls come back on that same
  connection (`utils/plugins/host.ts`). So the host needs no address of, key to
  or route to Flawtrail, and a break-out lands in a container with nothing in it.
  Inside, every run gets a fresh QuickJS context in a worker thread, with
  limits on code time, total time, memory and calls
  (`packages/plugin-kit/src/sandbox`).
- **Three checks on every call** (`utils/plugins/calls.ts`): the plugin's
  permission, the rights of the person who started it (through `access.ts`, as
  everywhere), and that the engagement isn't kept away from plugins. Without
  `read:drafts` a plugin sees only released findings.
- **A plugin's findings wait for a person**, in triage or in the shared inbox
  (`utils/plugins/inbox.ts`). Each is kept with the plugin's own name for it, so
  it comes once, whatever people did with it since.
- **Secrets stay in Flawtrail.** A plugin names a secret; the web app adds it to
  the request, only for the hosts it is bound to, and removes it from the
  answer. Requests use the same `outbound.ts` rules as webhooks.
- **Events and schedules** hang off the audit log and the `Job` table like
  webhooks. The worker takes the job and asks the web app to run it, so there
  is one place that runs plugins. A plugin doesn't hear about what it did.
- **Screens** are frames without an origin: `sandbox="allow-scripts"` and a
  content policy that allows one script, by hash, and loads nothing. Flawtrail's
  part and the plugin's are that one script, so the plugin's can't run without
  the lock-down in front of it. They talk to the page over a message channel
  (`components/plugin/PluginView.vue`). Panels, widgets, buttons and settings
  forms are drawn by Flawtrail from data.
- **Reports show values, not plugins.** What a plugin stores under a key that its
  `report` names goes into the report's data (`pluginValues` in
  `packages/db/src/report.ts`), so it is frozen with a version. Changing it takes
  the right to write in the engagement (`forReport` in `calls.ts`), and is audited.
- **The record outlives the plugin.** Report versions keep a copy of the
  components they use, and what a plugin wrote stays under its account when it
  is removed.
- **The catalogue** is a list signed with Ed25519. Its address and public key are in the code
  (`PUBLIC_CATALOG`), so new versions of plugins don't wait for a release. Trust is given to
  one hash, and a version can say which Flawtrail it needs (`minFlawtrail`).
  Older lists than the newest one seen are refused, and withdrawn versions stop
  by themselves (`utils/plugins/catalog.ts`).
- **Untrusted repositories** are read with a small git client of our own
  (`utils/plugins/git.ts`): one commit, the plugin files in it, limits on every
  size, no git program and nothing on disk. A plugin belongs to the repository
  it came from. That is part of who it is, so a new version has to come from
  the same place, and no other source can take over its settings.

### Auth and permissions
nuxt-auth-utils sealed cookie + server-side `UserSession` rows (revocable,
idle and absolute timeouts, role always read from the database). The page says so two minutes
before the idle limit and five before the absolute one (`SessionEnd.vue`). It asks
`GET /api/auth/session` how long is left, the one request that doesn't count as activity. Sign-in:
email/password, passkeys, Microsoft Entra ID, generic OIDC. The sign-in form works
before JavaScript loads (a real `POST`), so credentials never end up in a
URL. Sign-in is rate limited. Roles are permission sets (built in: admin,
security lead, pentester, consultant, system owner, developer, customer contact, agent,
viewer).
State-changing browser requests must come from the app's own origin; bearer
tokens are accepted only on the agent API. Where somebody was going when they were
asked to sign in is kept over every way of doing it, as a path in this app
(`safePath`); at another provider it waits in a cookie (`rememberNext`).

A group with a `source` follows one at the sign-in service (`server/utils/groups.ts`). What
the service says is read in `server/utils/remote-groups.ts` when somebody signs in, kept with
their `OAuthIdentity`, and turned into memberships. A missing or partial answer is `null` and
changes nothing; only a complete one takes somebody out of a group. Microsoft is asked for one
fixed tenant only, since in another tenant anybody can make a group with any ID they like to
claim. [Groups](GROUPS.md) says how to set it up.

`users.manage` reaches as far as the person who has it (`assertWithinReach` in
`server/utils/admin.ts`): they can't give a role or make one that may do something
they may not. An account they can change (`assertPersonWithinReach`) also works on
nothing they can't see: no engagement, system or fix. The same goes for who is in a group
(`assertGroupWithinReach`). How to reach somebody
(`api/people/[id].get.ts`) is for who shares work with them (`contactScope` in
`access.ts`): an email address isn't shown to everybody who sees a name. The page
about them lists only the engagements, findings and systems that whoever looks can
open (`api/people/[id]/work.get.ts`). `settings.manage` and
`plugins.manage` are as powerful as an administrator, because settings and plugins
decide what the server does. Give them to few people.

Limits per address use `clientIp` (`server/utils/client-ip.ts`), which believes
`X-Forwarded-For` only as far as `TRUST_PROXY` says. `middleware/02.body-size.ts`
refuses bodies that are too large before a route reads them.

Passkeys (`server/utils/passkeys.ts`) work without a username and with password
sign-in turned off. They belong to the host in `NUXT_PUBLIC_ORIGIN`, never to a
request's `Host` header; only development falls back to localhost. Challenges are
stored on the server, tied to one browser, purpose and (when adding) person,
last five minutes and are deleted before the answer is checked. Adding a
passkey asks for the password again, or a sign-in within the last ten minutes
for people without one; setting a first password has the same rule. Changing a
password leaves passkeys alone. Deactivating someone blocks their passkeys, and
reactivating them brings the passkeys back; administrators can remove them
under People. Nobody can remove their own last way to sign in. Settings → Sign-in
turns passkeys off for everyone: they are kept, but the server refuses to use or
add them.

**Two-factor authentication** (`server/utils/second-step.ts`, `totp.ts`) follows the password,
never a passkey or single sign-on: a code from an authenticator app (RFC 6238,
SHA-1, six digits, 30 seconds, one step of drift each way) or one of ten recovery
codes. People turn it on themselves; Settings → Sign-in can ask everyone who signs
in with a password.

- After the password, the session row says what is left (`UserSession.waitsFor`).
  `sessions.ts` treats such a session as signed out, so every route does, the
  ones for live editing, streams and plugins too. Only the routes under
  `api/auth/` that finish a sign-in ask for it (`unfinishedSignIn`). It lasts 10
  minutes for a code and 30 for setting one up, and is replaced by a session with
  a new secret. `signed_in` is recorded only then.
- What is left comes in a fixed order: the code, then a password of their own
  after a one-time one, then setting up two-factor authentication. A session that began with
  a password alone never counts for someone who has it, however old it is.
- A time step and a recovery code each work once. A conditional update in the
  database decides between two requests at the same moment.
- Guesses count per address and per person: 10 in half an hour and 50 a day.
  Giving the password again doesn't reset them. Recovery codes have a count of their
  own, so somebody guessing codes doesn't lock the owner out. The counts are in
  the database, like the other rate limits.
- The secret is encrypted with `SECRETS_KEY` and shown only while setting up, a
  new one each time. Recovery codes are kept as sha256: with 79 random bits they
  need no slow hash.
- Turning it on, off or making new codes asks for the password again. Turning it
  on or off ends every other session, and ending sessions closes their live editing.
- Only an administrator who has given a code, or signs in without a password, can
  ask everyone for one. It proves that codes work on this server (its clock is
  right), so nobody can lock everybody out.

What it doesn't cover: a fake sign-in page can ask for the code too and use it at
once; only passkeys stop that. Until someone has set theirs up, whoever knows their
password can do it in their place. It protects signing in, not a session that is
already open on a stolen computer. Agents use API keys and have no two-factor authentication. And
whoever has `users.manage` can remove it for people within their reach, which is
recorded.

Every request that changes something writes an `ActivityEvent`;
`apps/web/test/audit.test.ts` fails when a new route doesn't.

### AI (optional)
Providers: Anthropic (official SDK, `claude-opus-5-5` by default, with
server-side refusal fallback unless a private gateway is configured),
OpenAI-compatible and Azure OpenAI. Organisation settings gate it (enabled,
provider, whether nearby text may be sent, classifications that never
leave); engagements can be excluded. The server enforces these rules. Text is
sent inside tags with an instruction to treat it as data. Proposals stream
in and are shown as a diff; accepting applies one transaction, so one undo
reverts it. The audit log records that the assistant was used, never the
text.

A finding from proof (`core/src/ai-finding.ts`, `findings/draft.post.ts`): the
proof goes out in tags with a random ending, so text captured from a target
can't close them, and `maskSecrets` shortens credentials first. The answer is
cleaned up before anyone sees it: the CVSS vector must be complete and decides
the severity, OWASP ids come from the catalogue, and the only link is
one we build from the CWE. Nothing is stored until the tester creates the
finding, with source `ai`.

The facts of a finding that exists (`core/src/ai-facts.ts`, `ai/facts.post.ts`)
work the same way, from its text and evidence. Internal evidence and that of
retests stay here, and `stripHttp` takes the cookies out of requests. What
doesn't check out is dropped: a vector that isn't complete or of another
version than the finding's, a CWE or OWASP id that isn't in our lists, a target
that isn't in what was sent. Links come from our own list
(`security/catalog.ts`). The route stores nothing: what the tester ticks goes
through `findings/[id]/index.patch.ts`, like a fact they set by hand.

In the asset inventory (`core/src/ai-inventory.ts`, `server/utils/inventory/assistant.ts`) the
model never sees an asset and never searches. It turns an advisory into software and
versions (`ai/advisory.post.ts`), or a question into our own search language
(`ai/inventory-search.post.ts`). A version that doesn't stand in the text is dropped, and a
search goes through the parser that reads what people write. The browser then asks the
inventory with it, with the rights of whoever sits there.

Theme and component code (`server/utils/ai/code.ts`): the model answers with
whole files and exact edits in tags, which works the same with every
provider. They are applied to a copy and go through `checkThemeCode` or
`compileCustomTemplate`; mistakes go back to the model at most twice, and code
that still fails is thrown away. What comes out is a proposal in the browser.
It can do no more than code a person writes, because templates are
interpreted (see `docs/THEME-CODE.md`).

### Search synonyms
`SynonymGroup` rows hold terms that mean the same. `searchVariants` in core
turns a search into at most 12 variants; the server and the lists filtered in
the browser use the same function. Stored text never changes. The web app adds
the usual security terms once, the first time it starts.

### Status and API reference
The web app checks the database, storage, spelling and, while a plugin is on,
the plugin host once a minute. The worker checks itself, its browser, the
backups and, while email is on, the mail server (`ServiceCheck`, kept for 30
days). For storage it writes, reads and deletes a
tiny file; in a bucket, where requests cost something, every ten minutes, with
one read a minute in between. A
service without a reading for three minutes counts as not reporting, so a
dead worker shows. Errors are stored in our own words, never the raw message.
`server/utils/api-reference.ts` describes `/api/v1` from the schemas the
routes validate with; a test fails when a route is missing.

### Monitoring (optional)
`packages/telemetry` sends traces and metrics over OpenTelemetry, and only runs
what it is given until an address is set: the packages that do the work are
imported then. Code names what it does with `step`, `timed`, `outgoing` or `set`,
never with OpenTelemetry itself, so there is one place that decides what leaves.
What leaves goes to a system more people can see, so there is no way to hand it an
error message, a title or a full address, and a test sends secrets through it and
looks for them. `server/plugins/01.telemetry.ts` wraps every request and names it
after its route, which for a page only the router knows
(`app/plugins/page-name.server.ts`). OpenTelemetry's automatic instrumentation isn't
used: it sends addresses as they are, and works by changing modules as they load,
which a bundled server doesn't do. [Monitoring](MONITORING.md) is the guide.

### Spelling and grammar (optional)
The editor sends changed text blocks to `/api/spelling`, which asks the
operator's LanguageTool server (`LANGUAGETOOL_URL`) and returns a small,
validated list of issues. The browser never chooses or sees that address, and
the text is never logged. `packages/editor/src/spelling-text.ts` blanks out
code, links, addresses, component output and identifiers before anything is
sent. The marks are ProseMirror decorations, so they never enter the document
or the Yjs state; results are kept per block text, because a remote edit
replaces the whole document. Security terms that a dictionary doesn't know are
listed in `apps/web/server/utils/pentest-vocabulary.ts`. English is checked as
en-GB, which also accepts "-ize". Texts in a language LanguageTool doesn't know,
such as Norwegian, and all text while the server is down, keep the browser's own
spell checker.

### TODOs in the text
A TODO is ordinary text, not a node, so typing, agents, imports and exports need nothing
special. `packages/core/src/todos.ts` is the only place that finds them, for the editor's
decorations, the lists, the checks before QA and delivery, agents and the renderer. The words
are `OrgSettings.todoWords`. `Finding.todos` is the count for lists, written with the text
in `collab-store.ts`. Null means not counted yet: the worker counts those
(`packages/db/src/todos.ts`), which is how findings from before got theirs. Changing the words counts
all again. Report sections have no stored count, since the report page has their texts
anyway. A released view gets neither the count nor the words. The renderer highlights only
what it is given words for: the live report, never a delivered version.

### Languages (`locales`, `packages/i18n`)
Every text people read is in `locales/en`, one JSON file for each area, and a language
is a folder beside it: no code names one. [TRANSLATING.md](TRANSLATING.md) is the guide
for translators. The texts of most pages are still in the code; `apps/web/texts-left.txt`
lists the files, and a test only lets that list get shorter.

- **Our own, and not vue-i18n.** Reports, emails, the server and the app need the same
  texts, and one small function (`text` in `packages/i18n/src/index.ts`) serves all of
  them. Plural forms come from `Intl.PluralRules`, while vue-i18n wants a function in the
  code for every language with other rules than English, and has a plural notation that
  translation tools don't read. What we would have used beyond that are addresses with a
  language in them, and those we don't want: a link to a finding is the same for everybody.
- **The files are i18next JSON v4**: nested names, `{{value}}`, and `_one`, `_other` and
  so on for plural forms. The only markup is `<name>words</name>`, which a component gives
  its meaning (`TextParts`), so a translation can't bring HTML along.
- **Names are checked by TypeScript**, from the English files. `pnpm i18n:check` compares
  values, plural forms, markup and addresses in every translation, and fails for a mistake
  but never for a text that isn't translated.
- **A page is in one language as long as it is open.** Choosing another loads it again. The
  server draws it in the language of the person, of the organisation, or on the sign-in
  page of the browser, and says in the payload which files it used. The browser fetches
  those before it takes over, so nothing flashes and nothing differs. A Vite plugin adds to
  each file with texts which areas it needs, so an area comes with the code that shows it,
  and only in the language in use.
- **The website has its texts in `apps/website/locales`**, in the same format and looked
  after by the same tool. The app never reads that folder, so neither carries the texts of
  the other. There the language is in the address, for search engines: a list of languages
  (`apps/website/app/utils/languages.ts`) has the address of each page in each of them, and
  a Nuxt module makes the pages from one file and gives each only its own texts.
- **What the server refuses with** has a name (`sayError`): the page shows it in its own
  language. The sentence in the answer is English, for scripts, agents and logs.
- **Emails** are in the language of whoever gets them, else in the organisation's.
- **Reports** have a language of their own, whatever the app is in. Only one that is
  translated completely can be chosen. The app itself is offered from 80% on; the rest is
  in English, and a page whose texts are still in the code is marked as English for
  screen readers.

### Rendering on the server and in the browser
Pages render on the server and hydrate in the browser, and both must produce
the same markup: dates use one shared clock (`plugins/clock.ts`) until
hydration; width-dependent layout uses a cookie with the last known width;
ids come from `useId`; `<html data-hydrated>` marks the interactive moment
for the e2e tests.

## 5. UX direction

**Feel**: a fast, calm work tool for security people. Dense where people
scan (finding lists, triage, scope), roomy where they write (the finding).
Severity is the one strong colour system (critical, high, medium, low, info,
in light and dark); everything else is quiet: one accent (violet, or the organisation's own colour), hairline borders instead of cards,
6–14 px radii, shadows only on floating surfaces, 120–200 ms motion that
respects `prefers-reduced-motion`. Severity is never colour alone: every mark
also carries its name or letter.

Each severity has five tokens (`--sk-sev-<name>` plus `-soft`, `-ink`,
`-solid` and `-on`, as Tailwind `sev-<name>…` colours): the base colour for
marks (bars, dots, chart columns), a tint for backgrounds, a text colour that
keeps 4.5:1 contrast on the tint and the page, and the fill and label of a
solid badge. That fill is deeper than the mark, so its label can be white;
only medium keeps a dark one. The four hues were checked for colour-vision deficiency
separation and contrast in both modes; medium (amber) is the one mark below
3:1 on white, which is why every mark is labelled. Report themes start from
the same base colours, and the renderer picks a light or dark label for each
solid severity colour a theme chooses (`labelOn`).

**Type**: UI in *Schibsted Grotesk*. *JetBrains Mono* only for identifiers
and technical text: finding and engagement references, hosts and URLs, CVSS
vectors, HTTP evidence.

**Where people work**
- **Home** is an inbox by role: reviews waiting, changes requested, retests
  to do for testers; open findings by deadline and expiring risk acceptances
  for owners. It is made of widgets: everybody starts with the standard view of
  their kind of work (`packages/core/src/dashboard.ts`) and can arrange their
  own, and plugins can add some.
- **The engagement** is one header (code, title, status, the next step) with
  tabs: overview, findings, triage, report, attack paths, scope, checklists,
  journal, settings. Owners get overview, findings and report. One button on a
  screen is filled: on the overview and the report that is the engagement's next
  step, on the other tabs what one does there (New finding, Send to QA, Accept).
- **The finding** is a writing column (the four narrative fields, live, then
  evidence) and a rail of facts and workflow (severity and CVSS calculator,
  CWE, OWASP, system, targets, assignee, QA actions; after release the
  remediation panel), with discussion and history beside it.
- **Triage** is a list and a preview with single-key actions (accept,
  dismiss, merge).
- **The report** is sections on the left, the section editors in the middle
  and the live paged preview on the right. The text and the preview share the
  room: a divider between them moves it, the preview can be hidden, and the
  browser remembers both (`apps/web/app/utils/report-layout.ts`). Delivering
  opens a dialog that says exactly what will be released.
- `Ctrl+K` searches findings, engagements, systems and templates and runs
  commands; `G` then a letter jumps between areas; `?` lists the shortcuts.

## 6. Deployment

- `Dockerfile` builds four images: `web` (the Nuxt output only), `worker` (the
  worker, bundled into one file by `scripts/bundle.mjs`), `plugin-host` (its
  sources and the plugin kit, run by Node itself) and `tools` (the commands for
  an administrator, bundled the same way). The
  first two and `tools` carry `THIRD-PARTY-LICENSES.txt`. A fifth, `website`, is
  flawtrail.com, which nobody needs to run Flawtrail.
- They are built on Debian and run on Alpine, without npm. `scripts/scan-images.mjs`
  stops a release when an update would fix a known vulnerability in one of them, and
  `vulnerabilities.yml` looks again every week.
- The build installs dependencies with pnpm's hoisted layout: Nitro's server
  bundle must find every package by its plain name. `@ark-ui/vue` is bundled
  into the server build for the same reason.
- `docker-compose.yml` orders startup through health checks: PostgreSQL →
  `tools` (`db:setup`, then exits) → `web` (`/api/health` checks the database) and
  `chromium` → `worker`.
- The database follows the migrations in `packages/db/prisma/migrations`: plain SQL,
  each one transaction together with the row that says it was done, so one that fails
  leaves nothing. `db:setup` (`packages/db/src/setup/migrate.ts`) applies them, one setup
  at a time. A restore and the unlocking of an engagement run the same files. Prisma only
  writes the next one, from the difference between them and the schema. A test checks that
  the two agree.
- An empty installation gets its first administrator from `db:setup`, with a
  random password that is printed once. `User.passwordOnce` marks it: a session
  opened with it counts as signed out everywhere except where people choose
  their own (`leftToDo` in `server/utils/sessions.ts`).
- PDFs render in `chromium`, a pinned browserless container. A report or theme
  that breaks out of Chrome lands where there is no database, no uploads, no
  secrets and no internet: it shares one internal network with `web` and
  `worker` only, needs a token, and has no Linux capabilities. Each PDF gets a
  browser session of its own. In production the worker refuses to start without
  it, unless `PUPPETEER_EXECUTABLE_PATH` names a local Chrome.
- `languagetool` reads report text, so it is closed off the same way, on an
  internal network with `web` only. Nothing depends on it to start.
- `plugin-host` runs other people's code, so it gets the least: no `env_file`,
  no internet, a read-only disk, no capabilities, limits on memory and
  processes, and a network with `web` only. Nothing depends on it either.

## 7. Verification

- Unit tests (Vitest) in core (CVSS, transitions, scanner parsers, report
  composition), editor, renderer, web (access rules, agent tools, the audit
  rule, plugin trust) and worker (the queue, against PostgreSQL). The plugin kit
  is tested with hostile code, and each official plugin in the real sandbox.
- Playwright end-to-end tests on a desktop and a phone profile. Any console
  error, Vue warning or hydration mismatch fails a test, as does sideways
  overflow on a phone. `accessibility.spec.ts` holds every page, and what opens on it,
  against WCAG 2.2 AA with axe, and new pages are in it by themselves.
- Visual checks in light and dark mode, on desktop and phone widths.

Next steps are listed in the README under
[Known limitations and next steps](../README.md#known-limitations-and-next-steps).
