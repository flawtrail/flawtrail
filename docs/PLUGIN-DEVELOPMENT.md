# Writing plugins

A plugin adds buttons, panels, widgets, screens, scanner formats, exports,
checks and background work to Flawtrail. It is one file that an administrator installs in
**Settings → Plugins**, without a rebuild or a restart.

`plugins/example` uses most features once. Read it next to this page. For
[values in reports](#what-reports-show) look at `plugins/attack`, and for
[a screen in Settings](#a-screen-in-settings) at `plugins/scanners`. How
administrators install and trust plugins is in [PLUGINS.md](PLUGINS.md), and
what belongs in a plugin rather than in Flawtrail is in
[CORE-OR-PLUGIN.md](CORE-OR-PLUGIN.md). Claude Code can write one with you: there is
[a skill for it](AGENTS.md#with-the-plugin-for-claude-code).

## Quick start

```sh
pnpm plugin new plugins/my-plugin       # makes the folder below
pnpm plugin check plugins/my-plugin     # checks it and shows what it asks for
pnpm plugin build plugins/my-plugin     # writes my-plugin-0.1.0.flawtrail-plugin.json
```

```
my-plugin/
  plugin.json        what it is, what it asks for, where it appears
  src/server.ts      the backend
  views/<id>.html    a screen of its own, with <id>.ts and <id>.css beside it
  components/<name>.html  the template of a report component, with <name>.css beside it
  test/              tests, run with vitest
  icon.svg           its own icon, if you like
  README.md          administrators read this before they install it
  screenshots/       pictures for the README, if you like
```

To try it in a running Flawtrail, turn on **Allow your own plugins** under
**Settings → Plugins → Rules**. Then choose **Install from a file**, or let
Flawtrail look in a folder: set `PLUGIN_FOLDER=./my-plugins` in `.env`, and build
into it with `--out my-plugins --watch`. The file is made again on every
change, and Flawtrail offers the new one. Raise the version before others get it:
a version is one file for good.

## How it runs

- **The backend** runs in QuickJS, a small JavaScript engine, inside a
  separate process that has no database, no secrets and no internet. Every run
  starts from nothing: variables don't survive between runs, so use
  `flawtrail.storage`.
- **It is not Node.** There is no `fs`, `http`, `crypto`, `Buffer`,
  `TextEncoder`, `Intl`, `setTimeout` or global `fetch`. There is the
  JavaScript language itself, `URL`, `URLSearchParams`, `atob`, `btoa`,
  `console` and the `flawtrail` object. npm packages work when they are plain
  JavaScript; they are bundled into the file.
- **Everything goes through `flawtrail`**, the second argument of every handler.
  Flawtrail checks each call three times: the plugin has the permission, the
  person who started it has the right, and plugins aren't turned off for the
  engagement.
- **Errors are for people.** Throw an `Error` with a sentence that says what
  to do. The person who pressed the button sees it, and it is in the plugin's
  recent runs.

### Limits for one run

| Started by | Code time | Total time | Memory | Calls |
|---|---|---|---|---|
| Button, panel, widget, screen, agent, form of a tool, incoming call | 3 s | 30 s (panel, widget, form 15 s) | 64 MB | 200 |
| Check before QA or delivery | 3 s | 10 s | 64 MB | 200 |
| Event, schedule | 10 s | 2 min | 128 MB | 1,000 |
| Import, export | 60 s | 2 min | 768 MB | 2,000 |

Code time is the time your code computes, without waiting. A run can send at
most 200 web requests, and each answer can be 5 MB, or 64 MB [as bytes](#files-and-bytes).
A request waits 15 seconds, or up to 30 with `timeout` (100 for bytes). An incoming call can bring 1 MB. A stored value can
be 64 kB, and a plugin can store 20,000 of them. Classic plugins can be 4 MiB. See [browser applications](#browser-applications) for larger bundles.

## plugin.json

```json
{
  "id": "my-plugin",
  "name": "My plugin",
  "version": "1.0.0",
  "api": 1,
  "description": "What it does, in one sentence.",
  "publisher": "Your name",
  "license": "MIT",
  "homepage": "https://example.com",
  "source": "https://github.com/you/my-plugin",
  "icon": "ticket",
  "category": "tickets",
  "permissions": ["read:findings", "write:remediation"],
  "hosts": ["{site}"],
  "settings": []
}
```

- `id`: small letters, digits and dashes. It can't change later. Choose one
  that no other plugin has: Flawtrail refuses a second plugin with the same id.
- `category`: `tickets`, `messages`, `scanners`, `bounty`, `export`,
  `intelligence`, `tools` or `other`.
- Ids of everything else (buttons, settings, screens) start with a small
  letter and have only letters and digits: `createTicket`. The ids of tools have
  small letters, digits and `_`: `find_ticket`.
- `minFlawtrail`: the oldest Flawtrail it works in, such as `"0.3.0"`. Leave it out
  until you need it, and [raise it](#when-it-needs-a-newer-flawtrail) when you do.
- `license`: any you like. The kit is under the MIT licence, so it doesn't
  decide the licence of your plugin.
- `icon`: the name of a [Lucide](https://lucide.dev) icon that Flawtrail carries.
  The list is in `packages/ui/src/icons.ts`. Another name shows a puzzle piece.
  It is on buttons, in menus and everywhere else with one colour, and stands in
  for the plugin when it has no icon of its own.

An administrator approves exactly what is in this file. The code can't go
beyond it, and an update that asks for more needs a new approval. Ask for as
little as you can: people read it.

### When it needs a newer Flawtrail

People get new versions of a plugin without a new Flawtrail, so yours can reach a
Flawtrail that is older than the one you tried it in. When it uses something new, such as
a permission, a kind of panel, a field in `plugin.json` or a method on `flawtrail`, say
since when that is there:

```json
"minFlawtrail": "0.3.0"
```

The [changelog](../CHANGELOG.md) says which version brought what. A trial version counts as
older than the finished one: `0.3.0-beta.2` comes before `0.3.0`. Somebody with an older
Flawtrail reads *1.4.0 needs Flawtrail 0.3.0*, keeps the version they have, and is offered
the newest one that does work. Without the line, they would install it and see it fail.

### An icon of its own

Put a drawing called `icon.svg` beside `plugin.json`. People see it in the list
of plugins, on the plugin's page, before they install it, above its panels and
beside its buttons in a menu.

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect width="64" height="64" rx="15" fill="#0b6aa8"/>
  <path d="M18 33l9 9 19-20" fill="none" stroke="#fff" stroke-width="6"/>
</svg>
```

- Flawtrail shows it just as it is, 18 to 48 pixels wide, on light and on dark
  pages. So give it a background with rounded corners, like the one above.
- It is square, says so with a `viewBox`, and is at most 8 kB.
- It can have shapes, groups, gradients, masks and a `<style>` with colours.
  Turn letters into shapes: people don't all have the same fonts.
- It can't have scripts, event attributes, animations, pictures, links, `&…;`, or
  anything from outside the file. `url()` and `href` can only point at its own
  parts, such as `url(#a)`, at most 20 times, and not from a `<style>`.

`check` and `build` say what is wrong with it. Flawtrail checks it again when
somebody installs the plugin. It is part of the plugin file, so of its hash: a
new icon needs a new version.

### The README

`README.md` is shown on the plugin's page and before someone installs it. It
can have headings, lists, tables, code, quotes, links and pictures:

```md
![The panel beside a finding](screenshots/panel.png "Everyone who can read the finding sees it")
```

A picture stands on a line of its own and is a PNG, JPEG, WebP or GIF inside
the plugin's folder, at most 1 MB each and 20 in all. The build puts them in
the plugin file's 4 MiB allowance for code and listing material. Flawtrail doesn't load pictures from the
internet, so nobody outside learns who looks at a plugin; `check` and `build`
say so when the README has one. Use made-up data in screenshots.

Say first what the plugin does and what leaves Flawtrail. Those are the two
things people want to know.

### Permissions

| Permission | Allows |
|---|---|
| `read:customers` | Customer placement and customer-owned documents |
| `read:documents` | Documents in the plugin's own declared collections, subject to the owner's read permission |
| `write:documents` | Create, edit and delete those documents where the person may edit |
| `read:document-links` | System names and image filenames for linking, where permitted |
| `read:engagements` | Scope, team, dates, status and which customer it is for |
| `read:people` | Names, roles and consultancies of the people who work here |
| `read:away` | When people are on holiday, at a conference or in training. Needs `read:people`. |
| `read:systems` | Systems and their owners' names |
| `read:findings` | Released findings |
| `read:drafts` | Also findings in triage or QA. Needs `read:findings`. |
| `read:evidence` | Requests, responses, tool output and plain text; screenshots by name. Needs `read:findings`. |
| `read:report` | The text of delivered reports, and with `read:drafts` also before that. Needs `read:engagements`. |
| `write:remediation` | Tickets, open/in progress, asking for a retest. Needs `read:findings`. |
| `write:comments` | Comments on findings. Needs `read:findings`. |
| `write:notes` | The journal of an engagement |
| `write:engagements` | Making an engagement, for a person who may plan them |
| `write:scope` | Keeping targets in the scope of an engagement up to date. What people wrote there stays theirs. |
| `write:triage` | New findings in triage |
| `write:accept` | Taking findings out of triage, so nobody has to accept them. Needs `read:findings` and `read:drafts`. |
| `write:inbox` | Reports in the shared inbox, for people to sort, and following, adding to or dismissing the plugin's own ones |
| `write:templates` | New finding templates |
| `write:away` | Bringing that from another system, for people it knows by email address |
| `read:inventory` | Which public addresses and domains in the asset inventory it may look up, for the customers an administrator chose. Never notes, people, screenshots or private addresses. |
| `write:inventory` | Telling the asset inventory of those customers what it found, as far as its rules there allow |

There is no permission to change a finding's text or severity, to release or
deliver, to change who is on a team, or to read e-mail addresses. A screen can
open Flawtrail's own window for a team, see `flawtrail.assign`.

### Hosts

Where it may send requests:

- `api.example.com`: exactly this host.
- `*.example.com`: every host under it, but not `example.com` itself.
- `{site}`: the address someone types into the setting `site` (type `url`).

Only https on the normal port, except for an address someone typed. Addresses
on a private network also have to be allowed by the operator
(`PLUGIN_ALLOWED_HOSTS`).

### Settings

Flawtrail draws the form. Every setting has `key`, `label`, `type`, and
optionally `help` and `placeholder`.

| Type | Extra | In `flawtrail.settings` |
|---|---|---|
| `text` | `required`, `default`, `env` | text |
| `textarea` | `required`, `default` | text |
| `url` | `required`, `default` | the address without a slash at the end |
| `number` | `required`, `default`, `min`, `max` | a number or `null` |
| `boolean` | `default` | `true` or `false` |
| `select` | `options: [{ value, label }]`, `default` | the value |
| `secret` | `required`, `hosts`, `env` | not there |
| `secretUrl` | `required`, `hosts` | not there |
| `keys` | | not there: see [Keys](#keys) |

A plugin can't be turned on while something `required` is empty.

**Your code never sees a secret.** It names the secret, and Flawtrail puts it
into the request on the way out, only to the secret's `hosts`:

```ts
await flawtrail.fetch(`${site}/api/me`, { auth: { bearer: "token" } });
await flawtrail.fetch(`${site}/api/me`, { auth: { basic: [String(email), "token"] } });   // the name is plain text, the secret by its key
await flawtrail.fetch(`${site}/api/me`, { auth: { header: ["X-Api-Key", "token"] } });
await flawtrail.fetch(`${site}/api/me`, { auth: { header: ["Authorization", "token", "Token flawtrail:"] } });   // with text in front of the secret
await flawtrail.fetch(`${site}/api/me?full=1`, { auth: { query: ["key", "token"] } });    // …/api/me?full=1&key=s3cret
await flawtrail.fetch({ secret: "webhook" }, { method: "POST", body });                   // secretUrl: the address is the secret
```

When someone changes the address a secret belongs to, Flawtrail forgets the
secret, so a changed address can't collect it. Give one that only checks
signatures `"hosts": []`: it is never sent.

Use `query` only for a system that takes its key nowhere else: an address ends up in more
logs on their side than a header does. Flawtrail doesn't write it down, takes the key out
of the answer if it is repeated there, and doesn't follow redirects.

## The backend

```ts
import { definePlugin } from "@flawtrail/plugin-kit";

export default definePlugin({
  actions: {
    async createTicket({ findingId }, flawtrail) {
      const finding = await flawtrail.findings.get(findingId!);
      // …
      return { message: `Created ${key}`, href: address };
    },
  },
});
```

Every id in the code also has to be in `plugin.json`, and the other way round.

| In plugin.json | In code | Gets | Returns |
|---|---|---|---|
| `events: ["released_finding"]` | `events.released_finding` | what happened (below) | nothing |
| `schedules: [{ id, label, every }]` | `schedules.<id>` | `{ last }`, when it last ran | nothing |
| `actions: [{ id, label, places, assets, who, confirm }]` | `actions.<id>` | `{ findingId, engagementId, assetId }` | `{ message, href }` |
| `panels: [{ id, title, place, audience }]` | `panels.<id>` | `{ findingId, engagementId }` | `{ blocks, actions }`, or `null` to stay away |
| `widgets: [{ id, title, about, icon, column, audience, standard }]` | `widgets.<id>` | `{}` | `{ blocks, actions, href }`, or `null` when there is nothing now |
| `checks: [{ id, label, at }]` | `checks.<id>` | `{ engagementId, findingId }` | `[{ message, tone, href }]` |
| `importers: [{ id, label, accepts, extensions, detect, archive, formats, gives }]` | `importers.<id>` | `{ fileName, text, files, includeInformational, format }` | `{ issues, attackPaths, skipped, warnings }`, or `{ issues: [], assets }` |
| `exporters: [{ id, label, description }]` | `exporters.<id>` | `{ engagementId }` | `{ fileName, files }` |
| `hooks: [{ id, label, help, methods }]` | `hooks.<id>` | `{ method, query, headers, body }` | `{ status, type, body }` |
| `tools: [{ id, title, description, level, input }]` | `tools.<id>` | the fields it takes | any JSON |
| `calls: ["search"]` | `calls.<id>` | `{ input, findingId, engagementId }` | any JSON |
| `settingsCalls: ["save"]` | `calls.<id>` | the same, only from a [screen in Settings](#a-screen-in-settings) | any JSON |

The exact shapes are types in `packages/plugin-kit/src/api.ts` and
`results.ts`. Flawtrail checks every answer against them, so a wrong one fails
with a message instead of breaking a page.

### Events

An event says what happened and to which record: `{ id, event, time, actor,
engagementId, findingId, systemId, details }`. Read the record itself with
`flawtrail`. The names are in `packages/plugin-kit/src/events.ts` and each needs
the permission to read what it is about.

- Events run in the background, usually within a few seconds.
- **The same event can arrive twice**, because a run that failed is tried
  again. Remember what you did, for example with
  `flawtrail.storage.set("ticket", key, { finding })`.
- What a plugin changes itself doesn't start its own events.

`schedules` run every 5 minutes (`"5m"`) at the most often, and every 31 days
at the least.

### Buttons

- `places`: `finding`, `engagement`, `palette` (Ctrl+K) and `asset` (below). Leave it out for a
  button that only makes sense under your own panel or widget (below).
- `asset` is the page of an asset in the inventory. The button is there only while the plugin may
  look that asset up, so never for a private address or a customer it wasn't given. With
  `"assets": ["ip"]` it is only there for addresses, with `["domain"]` only for domains. It needs
  `read:inventory`. Only people who may change assets see it, whatever `who` says.
- `who`: `view` (everyone who sees the record), `edit` (who may write it) or
  `remediate` (who may track the fix: system owners, assignees and leads. Not every
  tester; Flawtrail would refuse their `findings.update`).
- `confirm`: a question people answer first. Use it when something leaves
  Flawtrail.

What a button changes is recorded under the person's name, with the plugin
beside it. What an event or schedule changes is recorded under the plugin's.

### Panels

Flawtrail draws panels from words and numbers, so they fit in and work on a
phone. `place` is `finding` or `engagement`. Blocks: `facts` (label and value),
`numbers` (a few large ones with what they count), `bars` (one for each line, to
compare), `text`, `note`, `list` and `table`, with `tone` and `href` where it
helps. A table cell is text, or `{ text, href, tone }`. `actions` puts your own
buttons under it. A panel loads after the page, so it never holds the page up.

`audience: "everyone"` also shows it to system owners, for what they may see.
The default, `team`, is people who can open the engagement in full.

### Widgets

A widget stands on the home page. People find it under **Edit → Add widgets**,
with its `title`, `about` and `icon`, put it where they want it, and take it
away again. It is made of the same blocks and buttons as a panel.

```ts
widgets: {
  async overdue(_input, flawtrail) {
    const { items } = await flawtrail.findings.list({ status: ["open"], limit: 200 });
    const late = items.filter((f) => f.dueAt && f.dueAt < new Date().toISOString());
    if (!late.length) return null;
    return {
      blocks: [
        { type: "numbers", items: [{ value: late.length, label: "Overdue", tone: "danger" }] },
        { type: "list", items: late.slice(0, 5).map((f) => ({ text: f.title, href: `/findings/${f.id}` })) },
      ],
      href: "/findings",
    };
  },
},
```

- It shows what the person looking at it may see: everything you read is read
  with their rights, so two people can get different numbers.
- It runs each time somebody opens their home page, at most every 30 seconds.
  Do the slow part in a schedule, store the result with the findings or
  engagements it is about, and read that here. `storage.list(prefix)` gives a
  person only what is stored with what they can open.
- `null` says that there is nothing now. The widget stays where it is and says so.
- `href` is where the rest is. It becomes **View all** beside the title.
- `column` is where it lands when somebody adds it: `side` (the default) or
  `main`, the wide one. They can move it.
- `standard: true` puts it on the home page of everybody who never arranged
  theirs. Use it only for a plugin that is made for one organisation.
- `audience` is the same as for panels.

### Tools for AI agents

What agents can use over MCP and REST, beside Flawtrail's own tools. An agent calls
yours by the plugin's id and the tool's: `jira_find_ticket`. So the id of a plugin with
tools can't start with a word of Flawtrail's own, such as `list` or `submit`. The whole name
can have 48 characters.

```json
"tools": [
  {
    "id": "find_ticket",
    "title": "Find the ticket of a finding",
    "description": "Says which Jira issue follows a finding, where it stands and who has it. Use it before you say that nobody works on something.",
    "level": "read",
    "input": [{ "key": "finding", "label": "Finding", "type": "finding", "description": "The finding to look up." }]
  },
  {
    "id": "comment",
    "title": "Comment on the ticket",
    "description": "Writes on the Jira issue of a finding.",
    "level": "ask",
    "button": "Send",
    "input": [
      { "key": "finding", "label": "Finding", "type": "finding", "description": "Whose ticket to write on." },
      { "key": "text", "label": "Comment", "type": "text", "long": true, "description": "What to write. Plain text." }
    ]
  }
]
```

```ts
tools: {
  find_ticket: async ({ finding }, flawtrail) => ticketOf(flawtrail, finding),
  async comment({ finding, text }, flawtrail) {
    await write(flawtrail, finding, text);
    return { message: "Written in Jira" };
  },
},
```

**The level** says what a tool may do, and Flawtrail holds the code to it:

| Level | It may | Use it for |
|---|---|---|
| `read` | Read in Flawtrail, and fetch with `GET` elsewhere | Looking something up |
| `write` | Also change what is in Flawtrail | Keeping what an agent found out |
| `ask` | Everything the plugin may, once a person has said yes | Whatever leaves Flawtrail, or can't be undone |

When an agent uses a tool of level `ask`, your code doesn't run. The agent hears that a
person decides. Whoever may edit the finding or engagement sees the request on their home
page, under **Requests** and in your panel on the finding. They read all of it, change what
they like and press your `button`, and only then the tool runs: with what they had in front of
them, and as them. `list_my_requests` tells the agent what came of it, and with
`cancel_request` it takes a request back that still waits. With
`"who": "remediate"` the ones to ask are those who fix the finding. Without a finding or
engagement it is the agent's owner.

An agent that asks again about the same finding or engagement replaces what it asked before. With
`keep_earlier: true` in the input it wants an answer to both. Flawtrail adds that field to every tool
that asks and takes it out again, so your code never sees it. It can't clash with one of yours: the key
of a field has only letters and digits.

- With a `button`, **people can start a tool too**, also one that only writes in Flawtrail. They
  get the same window (below).
- **Fields** are `text` (with `long` and `max`), `number`, `boolean`, `choice`, `list`, `date`,
  `finding` and `engagement`. Flawtrail checks them before your code runs, and refuses
  anything else. A `finding` or `engagement` is one the agent can open. With `"filled": true` the
  agent may leave a field out and your `reviews` fills it in; nothing is sent without it.
- **The description is for a model.** Say what the tool does, when to use it and what comes
  back. Administrators read it too, before they allow it.
- **The answer** is any JSON up to 256 kB. Somebody pays for every word of it, so leave out
  what no agent needs. A tool that asks first answers like a button: `{ message, href }`.
- **Text from elsewhere is data.** Flawtrail tells agents so, with every answer. Don't put
  instructions in there yourself.
- `flawtrail.person` is the agent, with `agent: true`. Its reads and writes are held to the
  engagements it is on.
- An administrator approves the tools like permissions. When a new version adds one, or gives
  one another level, they are asked again. They can also keep agents from a plugin altogether.

**The form** can say more than what it sends, and be filled in already. `reviews.<id>` runs
when an agent uses the tool and whenever somebody opens the window, and changes nothing:

```ts
reviews: {
  async comment({ finding, text }, flawtrail) {
    const ticket = await ticketOf(flawtrail, finding);
    if (!ticket) throw new Error("This finding has no ticket yet.");
    return {
      input: { text: text ?? "This is fixed. Can you close it?" },
      button: "Send to Jira",
      notes: [{ tone: "warning", text: `Everybody in ${ticket.project} can read this.` }],
    };
  },
},
```

What it throws goes to the agent at once, so nobody has to read a request that can't be done.
The agent gets the notes as well. Somebody who opens an agent's request sees it as it was
asked, with new notes.

Where no program can send it, answer with `byHand: { copy: "text", open: "https://…" }`. The
button then copies that field and opens the page to paste it on, and Flawtrail asks whether it
was sent. After a yes the tool runs, to remember that it was.

Pictures and files often have to be added by hand too. Give their ids in `files`, from
`evidence.list()` of the finding the tool is about, and the window shows each one with *Copy* and
*Save*. It needs `read:evidence`. A field that holds nothing but those ids isn't shown beside them.

**A button for it.** One that answers `{ review: { tool: "comment",
input: { finding } } }` opens that window with your text in it, and so does
`flawtrail.review()` in a screen. `flawtrail.requests.list()` has what agents asked for, and
`{ review: { request: id } }` opens one of those.

### Importers

Return one issue per finding: `{ rule, title, severity, cvss, cwe, affected,
description, impact, recommendation, references, evidence, group, confidence }`.

- `rule` and the target decide what counts as the same finding, so the same
  scan twice doesn't make copies. Use the scanner's own rule id.
- Issues with the same rule on several hosts become one finding with several
  targets. Set `group` to keep them apart.
- `detect` lets Flawtrail recognise a file: `root` lists root elements of XML,
  `contains` lists text near the start.
- `description`, `impact` and `recommendation` are Markdown. Put text from the
  scanner through `escapeMarkdown`, or `*.example.com and *.test.com` turns
  italic. Titles, targets and evidence are shown as they are.
- Leave out informational issues unless `includeInformational` is on, and
  count them in `skipped`.

**Several files in a ZIP.** Some tools write one file per kind of record. With
`"archive": true` and `.zip` among the `extensions`, people can choose the ZIP
as it is. `text` is then empty, and `files` lists what is in it with one of
your endings (or the one file, when it wasn't a ZIP). Read one at a time, and
keep only what you need of it before you read the next:

```ts
for (const { name } of files) {
  const users = JSON.parse(await flawtrail.files.text(name));
}
```

A ZIP can be 25 MB, a file in it 150 MB unpacked and all of them together 300 MB.

**Tables.** `csvRows(text, separator)` reads a CSV file row by row, with quotes and line breaks in
cells. `csvHeader(text, columns)` finds the line with these names in the first 20, and the
separator. The text you get is right for files in UTF-8, UTF-16 and, for tables, the
Windows-1252 that Excel writes. In a screen, `decodeText(bytes)` does the same with a file that
somebody chose.

**Formats that people make.** Nobody can write an importer for every tool. With `formats`, people
describe a file themselves in a screen of your plugin, and Flawtrail offers each description as a
format of its own:

```json
"importers": [{ "id": "csv", "label": "CSV", "accepts": "A CSV file", "extensions": [".csv"], "formats": "format" }],
"views": [{ "id": "formats", "title": "Formats", "place": "settings" }],
"settingsCalls": ["save"]
```

```ts
await flawtrail.storage.set("format:our-tool", { label: "Our tool", columns: ["Title", "Risk"], off: false, ...rest });
```

- The key is your word, a colon and an id. Flawtrail reads `label`, `columns` and `off`. Everything
  else in the value is yours.
- A file with all of the `columns`, in any order, is recognised. When two formats fit, the one that
  knows more of the columns is used. If that doesn't settle it, people read which ones fit and choose.
- Your handler gets the id as `format`, and reads the rest from the storage.
- The importer itself isn't in the list of scanners, only the formats that are on.
- Only people who may manage plugins can change these values, and every change is in the audit log.
  Everybody who starts a run can read them. A plugin can have 200.

[More scanners](../plugins/scanners) does all of this, with a preview in the screen.

**Files about assets.** With `"gives": "assets"` an importer is offered where files go into the asset
inventory, and not among the scans. It answers `{ issues: [], assets }`, up to 50,000 of the same
`InventoryAsset` as above, and Flawtrail shows what will change before anything does. It needs
`write:inventory`.

**Attack paths.** `attackPaths` proposes how the issues work together:
`{ title, severity, outcome, steps: [{ title, text, issue: { rule, group } }] }`.
`issue` points at one of the issues you return. They wait under Attack paths of
the engagement and stay out of the report until someone puts them in. The same
path isn't added twice. All of it is plain text, not Markdown.

For XML use `flawtrail.xml(text)`. Elements are always lists, attributes start
with `@`:

```ts
import { xmlAttr, xmlChildren, xmlText } from "@flawtrail/plugin-kit";

const [run] = flawtrail.xml(text).nmaprun ?? [];
for (const host of xmlChildren(run, "host")) {
  const address = xmlAttr(xmlChildren(host, "address")[0], "addr");
}
```

### Exporters

`files` is a list of `{ path, text }`, or `{ path, evidence: id }` for a
screenshot or file that Flawtrail puts in itself. One file is sent as it is, more
become a ZIP. It holds only what the person who asked may see.

### Checks

`at: "qa"` runs when someone sends a finding to QA or approves it, and
`at: "delivery"` when someone delivers a report. A check gives advice. It
can't stop anyone, and when it fails nobody is held up.

### Incoming webhooks

A hook gets an address with a random part, shown under the plugin's settings.
Anyone who knows it can call it, so check a signature when the other side has
one: `await flawtrail.secrets.verify("hookSecret", body, signature)` compares an
HMAC-SHA256 in hex. Some systems send the secret itself in a header instead:
`await flawtrail.secrets.matches("hookSecret", given)` says whether it is the right one.

### What `flawtrail` offers

| Call | For |
|---|---|
| `flawtrail.findings.list / get / update / requestRetest` | Findings. With `get`, `canEdit` and `canRemediate` say whether whoever started the run may change the write-up, or follow the fix, and `fixers` are the people and groups who were asked to fix it |
| `flawtrail.engagements.list / get`, `flawtrail.systems.list / get` | Engagements and systems. `customer` is the name of the customer an engagement is for, or `null`. `list({ team: true })` brings the people along, `canManage` says whether whoever started the run may change the team and dates, and `canWrite` whether they may add findings |
| `flawtrail.engagements.create` | Making an engagement when somebody presses a button for it. They lead it. Only for people where `person.canPlan` is true, so not in a schedule or for an agent |
| `flawtrail.engagements.syncScope / leaveScope` | Keeping the scope of an engagement up to date from somewhere else (below) |
| `flawtrail.people.list` | The people who work here, not those at a customer, and what they can do: `canTest`, `canPlan`. Organisations make roles of their own, so go by these and not by the role's name |
| `flawtrail.people.away`, `flawtrail.people.syncAway` | When people can't be booked for a test, and keeping that up to date from another system (below) |
| `flawtrail.files.text(name)` | What someone is importing, for an importer with `archive` |
| `flawtrail.evidence.list(findingId)`, `flawtrail.report.get(engagementId)` | Evidence, report text |
| `flawtrail.comments.add`, `flawtrail.notes.add`, `flawtrail.triage.add`, `flawtrail.templates.add` | Writing. A comment can come from a discussion somewhere else (below) |
| `flawtrail.triage.accept` | Taking findings out of triage (below) |
| `flawtrail.requests.list` | What agents asked your tools for that a person has to say yes to. Each is `waiting`, `done`, `refused` or `cancelled`, which means that the agent withdrew it |
| `flawtrail.schedules.start(id)` | Running one of your own schedules now, for a "Fetch now" button. Flawtrail starts it as always, at most once a minute. Called sooner, it runs once more when that minute is over |
| `flawtrail.inventory.source / targets / report` | The asset inventory (below) |
| `flawtrail.inbox.add / attach / dismiss / list` | Findings nobody has placed yet, and what became of them (below) |
| `flawtrail.storage.get / set / add / delete / list` | Remembering things. `add` stores only when nothing is there and says whether it did: use it for what may happen once. `list(prefix, "shared")` has only what belongs to no finding or engagement |
| `flawtrail.secrets.has / matches / sign / verify` | Using a secret without seeing it |
| `flawtrail.keys.public / sign / verify / encrypt / decrypt` | [Keys](#keys) that Flawtrail keeps for the plugin |
| `flawtrail.bytes.from / join / slice / read / drop` | [Files and other bytes](#files-and-bytes) |
| `flawtrail.fetch(url, options)` | Web requests |
| `flawtrail.cvss(vector)` | The score and severity of a CVSS 3.1 or 4.0 vector, or `null` when it isn't a whole one |
| `flawtrail.xml`, `flawtrail.sha256`, `flawtrail.uuid`, `flawtrail.sleep`, `flawtrail.log` | Tools |
| `flawtrail.settings`, `flawtrail.person`, `flawtrail.organisation`, `flawtrail.url(path)` | Where it runs. `person.canPlan` says whether they can make engagements, `person.canTriage` whether they triage the shared inbox, and `person.managesPlugins` whether they may change the plugin's settings |

Lists come in pages of up to 200: pass `next` back as `after` until it is
`null`.

**Time away from an HR system.** An organisation can turn on time away under
**Settings → Organisation and SLAs**. `syncAway` then takes it from wherever it is kept, for
up to 200 people at a time:

```ts
import { definePlugin } from "@flawtrail/plugin-kit";

interface Employee { email: string; leave: { type: string; from: string; to: string }[] }

export default definePlugin({
  schedules: {
    async away(_, flawtrail) {
      const res = await flawtrail.fetch(`${flawtrail.settings.site}/api/employees`, { auth: { bearer: "token" } });
      if (!res.ok) throw new Error(`The HR system answered ${res.status}.`);
      // Everybody, also with nothing left, so that a holiday that was cancelled goes away.
      const people = res.json<Employee[]>().map(({ email, leave }) => ({
        email,
        away: leave.filter((l) => l.type === "vacation").map((l) => ({ kind: "holiday" as const, startDate: l.from, endDate: l.to })),
      }));
      for (let i = 0; i < people.length; i += 200) await flawtrail.people.syncAway(people.slice(i, i + 200));
    },
  },
});
```

- `kind` is `holiday`, `conference` or `training`. The last two can have a
  `name`, like "DEF CON". Days are written `2027-07-05`, the last day included.
- What you give for somebody **takes the place of** what your plugin gave for
  them before, so send all of it each time, and an empty list when nothing is
  left. Whoever isn't on the list keeps what they had.
- What people added themselves stays. They can't change what comes from a plugin,
  and see which one it is from.
- People are found by their email address. `skipped` has the addresses of
  whoever doesn't work here or can't be booked for tests, so you can send
  everybody. The plugin gets no addresses from Flawtrail.
- **Leave out sick leave and every other kind of absence.** In many countries
  that is health information. There is no kind for it and no field for a reason,
  and anything else that is sent along is refused.
- While time away is turned off, it throws `conflict`.
- When the plugin is removed, what it brought goes with it.

A system that can call out itself is faster: give it the address of a
[hook](#incoming-webhooks) and call `syncAway` there.

**The scope of an engagement.** When another system knows what may be tested,
`syncScope` brings it into the engagement and follows when it changes:

```ts
import { definePlugin } from "@flawtrail/plugin-kit";

interface Asset { host: string; owner: string; tested: boolean }

export default definePlugin({
  schedules: {
    async scope(_, flawtrail) {
      const { items } = await flawtrail.engagements.list({ limit: 200 });
      for (const { id, code, status } of items) {
        if (status !== "active") continue;
        const res = await flawtrail.fetch(`${flawtrail.settings.site}/api/tests/${code}/assets`);
        if (!res.ok) throw new Error(`The list of assets answered ${res.status}.`);
        const assets = res.json<Asset[]>();
        // An empty list takes everything away, and is more likely a mistake.
        if (!assets.length) throw new Error(`There are no assets for ${code}.`);
        await flawtrail.engagements.syncScope(id, assets.map((a) => ({ kind: "host", value: a.host, notes: `Owner: ${a.owner}`, inScope: a.tested })));
      }
    },
  },
});
```

- `kind` is `url`, `domain`, `host`, `ip_range`, `api`, `mobile_app`,
  `repository`, `cloud_account` or `other`. A wildcard like `*.example.com` is a
  `domain`. With `inScope: false` nobody may test it.
- What you give **takes the place of** what your plugin gave for the engagement
  before, so send all of it each time, up to 1,000 targets. An empty list takes
  all of it away, so never send one because the other system didn't answer. When
  nothing is different, nothing happens.
- What people wrote stays. A target that they have on the same side isn't added
  again. When they have it out of scope and you say in scope, both are there, and
  the page says so.
- People see which targets are from your plugin, and can only choose the system
  for them. A target keeps its system when you send it again, also when it moves
  to the other side. A plugin with a button for `engagement` gets a link to it
  there, so let people stop the updates behind it.
- When somebody turns the updates off, call `leaveScope` once: the targets stay,
  and people can change them. The ones they left as they were are your plugin's
  again with the next `syncScope`. When the plugin is removed, all of them stay
  and are people's.
- What came and went is in the activity of the engagement. The answer has the
  numbers: `added`, `removed` and `changed`.
- A schedule can do it, and a person who can change the scope themselves, but no
  agent. It throws `conflict` in an engagement that is delivered or closed.

**The asset inventory.** `targets` says what the plugin may look up somewhere else, and `report`
brings back what it found:

```ts
import { definePlugin, type InventoryAsset } from "@flawtrail/plugin-kit";

interface Answer { asn: number; holder: string; country: string }

export default definePlugin({
  schedules: {
    async look(_, flawtrail) {
      const { everyMinutes } = await flawtrail.inventory.source();
      const last = (await flawtrail.storage.get<number>("last")) ?? 0;
      // 0: nobody wants it to look by itself.
      if (!everyMinutes || Date.now() < last + everyMinutes * 60_000) return;
      const { items } = await flawtrail.inventory.targets({ types: ["ip"], limit: 100 });
      const found = new Map<string, InventoryAsset[]>();
      for (const { value, customer } of items) {
        const res = await flawtrail.fetch(`https://registry.example/v1/${value}`, { auth: { query: ["key", "token"] } });
        if (res.status === 404) continue;
        if (!res.ok) throw new Error(`The registry answered ${res.status}.`);
        const { asn, holder, country } = res.json<Answer>();
        found.set(customer, [...(found.get(customer) ?? []), { type: "ip", value, seen: false, hosting: { asn, asnName: holder, country } }]);
      }
      for (const [customer, assets] of found) await flawtrail.inventory.report({ customer, run: `look ${Date.now()}`, assets });
      await flawtrail.storage.set("last", Date.now());
    },
  },
});
```

- Installing a plugin with `write:inventory` makes it a source under **Settings → Asset
  inventory → Sources**. An administrator chooses there, or on the plugin's own page, whose assets it may look up, how often,
  and what counts at once and what waits for a yes. **It starts with nobody's.**
- `source()` is what they decided: `state`, `everyMinutes`, `customers`, and `fields`, the names
  of your own fields that somebody gave a place. When a person started the run, `customers` has only
  those they can open, and for somebody who manages plugins `hidden` is how many more there are. While
  it is `paused`, `targets` is empty and `report` throws `forbidden`.
- When a schedule throws, its message stands beside the source as `problem`. It goes away with the next
  report, and when somebody presses **Try again** there. So a plugin that waits a while after trouble
  looks whether it is still there.
- `targets({ customer, asset, types, after, limit })` gives `id`, `type` (`ip` or `domain`),
  `value` and `customer`, up to 1,000 at a time. Only public addresses and names that anybody can
  register are among them, whoever asks. When somebody started the run, only what they can open.
- `report({ customer, run, assets })` takes up to 1,000 assets. The shape is the one of
  every source, and its type is `InventoryAsset`. Leave out what you don't know: a port that isn't in
  the report is never taken for closed. Say with `observedAt` when it was seen there, which is mostly
  earlier than when you asked.
- `seen: false` is for a register that says whom something belongs to, and not that it is in use.
  Such an asset keeps the day on which it was last seen.
- `fields: { support_group: "Network" }` has your own names in it. An administrator says which field
  each belongs in. A name that nobody gave a place is left out.
- `run` is what you call the delivery. The same one a second time does nothing and says `again: true`.
- `record: { format: "registry/1", data }` keeps what the other system said as it said it. What looks
  like a password or a key is taken out.
- It can't be used while a page opens, so not in a panel, a widget, a check or a review. A person needs
  the right to change assets.
- When a schedule of yours throws, the message is shown beside the source too. Say what to do.

A lookup often costs money and always tells somebody else what your customer has. Show how many it will
be before the first one, keep a limit for each day, and remember what you looked up and when.
`plugins/shared/src/lookups.ts` does all of that for [Censys](../plugins/censys)
and [Shodan](../plugins/shodan). [ServiceNow CMDB](../plugins/servicenow-cmdb)
looks nothing up and brings a whole register along.

**Comparing service states.** A schedule with both `write:inventory` and
`read:inventory-services` can call `flawtrail.inventory.serviceStates({ customer, externalIds })`.
Pass 1–100 external IDs that this source has already linked in that customer. The reply gives
`externalId`, `transport`, `port` and `state` for each visible observation from another source.
The grant can include internal assets. The call never returns an address, banner or note.
An empty result means no comparable evidence. The host refuses more than 2,000 observations
in one response, so split large requests. See [NetBox](../plugins/netbox) for an example.

**Publishing observations.** A schedule with `write:inventory` can use `inventory.observe`
for a source's own mapped records. Supply a stable key for each distinct comparison.

```ts
await flawtrail.inventory.observe({
  customer,
  items: [{
    externalId: "server-7", key: "support_group", kind: "owner_mismatch",
    title: "Support group differs", expected: "Payments", observed: "Platform", status: "open",
  }],
});
```

Send 1–200 items per request. The host verifies each external ID against this source's active
customer grant and the asset type policy. Unmapped items, including items awaiting review,
are skipped. A port comparison carries both `port` and `transport`. Send `resolved` with the
same key only after confirming agreement. Omitting a comparison leaves it unchanged. Send
`recorded` for information such as changes between versions. A repeat updates confirmation
time. A material change reopens an acknowledged discrepancy. Do not send secrets, raw responses
or private configuration in the labels and values.

**Asset dependencies.** With `write:inventory`, a plugin can report a directed
link it knows about. For example, the customer portal uses the payment API.

```ts
import { inventoryLink } from "@flawtrail/plugin-kit";

await flawtrail.inventory.report({
  customer,
  run: deliveryId,
  assets: [inventoryLink(
    { type: "application", value: "Customer portal" },
    "uses",
    { type: "application", value: "Payment API" },
  )],
});
```

The helper produces an `InventoryAsset` with `seen: false`. An optional fourth
argument gives the time the link was observed. For several dependencies from
one asset, put them in its [`relations` array](INVENTORY-FORMAT.md). Send targets
first or in the same batch. Both assets must resolve in the same customer, be
allowed by the source's asset types, and the source must be allowed to apply
observations automatically. The usual review rules still apply to new assets.
Check `problems` for missing or ambiguous targets.

The link appears on both assets and in the graph. Internal users can see the
plugin's name. Reporting it again refreshes the observation. Omitting it
doesn't remove it, and a report can't override a link someone maintains or
reopen one they ended. Reporting links grants no further read access.

**Findings from another system.** When you know the engagement, use
`triage.add`. When people should decide where something belongs, put it in the
shared inbox:

```ts
await flawtrail.inbox.add([
  {
    rule: report.id,          // your name for it: the same one is taken once
    title: report.title,
    severity: "high",
    description: report.text, // Markdown
    hint: `Report ${report.id} by ${report.author}\n${report.url}`,
  },
]);
```

- It is an issue as an importer gives it, with a `hint` that helps whoever sorts
  the inbox. System owners don't see the hint.
- Up to 100 at a time, all of them or none. It says how many were `added` and
  how many were `known`. One that somebody accepted or dismissed is known too,
  so it doesn't come back. The same `rule` can have several issues, each with a
  `group`.
- When 200 of your reports are waiting, it throws `limit`. Try the rest in the
  next run.
- `inbox.list()` has your own reports, each with its `rule` and `group`, a
  `state` (`waiting`, `accepted` or `dismissed`) and the `finding` it became.
  `finding` is `null` as long as there is none, and when the plugin or the
  person may not read it. `inbox.list({ finding })` goes the other way: which
  of your reports are behind this finding. `inbox.list({ report: { rule, group } })`
  has only that one.
- `evidence` can have files: `{ caption, file, name }`, where `file` is
  [bytes](#files-and-bytes). Any kind, up to 25 MB each. A file that can't be kept is in `refused`,
  with the reason, and the rest is added all the same.
- `inbox.attach({ rule, group }, evidence)` adds evidence later. It goes to the
  finding that the report became, for the team only, or to the report itself while
  it waits or when that finding can't be changed any more. `to` says which.
- `inbox.dismiss({ rule, group }, reason)` dismisses a report for the person who
  pressed your button. They need `person.canTriage`, so an event, a schedule or an
  agent can't do it. Neither can a panel, a widget, a check or a review: those run
  when somebody opens a page.
- `triage.add` answers with `findings`, the id of each issue's finding in the
  same order. Most plugins need `read:drafts` for that, because a finding in
  triage is a draft.
- `triage.accept(ids)` takes findings out of triage, up to 100 at a time. They
  become drafts and get their numbers, in the order you give. People read
  triage to keep out what isn't real, so do this only for what was checked
  somewhere else, and only where a person turned it on. One that an agent changed
  since it came in stays in triage until a person has read it. It throws `forbidden`
  when an agent started the run, and in a panel, a widget, a check or a review.
- When somebody merges two findings, the one that stays gets the reports of
  both, and what you stored with them. If you store something for each report,
  put its id in the key and use `storage.list("report:", { finding })`.

**Storage** can belong to a record: `{ finding: id }` or `{ engagement: id }`.
It then goes away with the record, and only people who can open the record
reach it. Put data about an engagement there, never in a value for everyone.
`storage.list(prefix, { finding: id })` has what is stored with one record.
Without a record it reads across all of them. Events, schedules and incoming
calls get everything; a run that a person started gets only what is stored with
the findings and engagements they can open, and the formats of your importers.
Reports can show what is stored there too: see [What reports show](#what-reports-show).
With `ttl`, a value is gone after that many seconds.

**Comments** are for the team. With `visibility: "shared"` the owners read one too. That works
once the finding is released, and not for an agent.

**Bringing a discussion along.** A comment that somebody wrote in another system keeps their
name and the time:

```ts
await flawtrail.comments.add(findingId, text, { thread: "ticket", key: comment.id, from: comment.author, at: comment.createdAt });
```

`thread` keeps what belongs together in one discussion. `key` makes sure that a comment comes
in once, however often you bring it; with another text, the one there is changed. People see
that it came through your plugin, and nobody gets a message about one that is older than a day.

Errors from these calls have a `code`: `forbidden`, `not_found`, `invalid`,
`conflict`, `limit`, `network` or `failed`.

### Files and bytes

Your code never holds a file. It gets something to call it by, Flawtrail keeps the bytes while the
run lasts, and you pass it on:

```ts
const res = await flawtrail.fetch(`${site}/files/${id}`, { as: "bytes" });
if (!res.bytes) throw new Error(`The server answered ${res.status}.`);
res.bytes.size;                                            // and .sha256
await flawtrail.inbox.attach({ rule: id }, [{ caption: "From the reporter", file: res.bytes, name: "screen.png" }]);
await flawtrail.fetch(`${site}/files`, { method: "POST", body: res.bytes });
```

- `bytes.from(text, "base64")` makes bytes of text. The form is `"text"` (UTF-8), `"hex"` or `"base64"`.
- `bytes.read(b, "text", from, to)` reads up to 5 million characters. `bytes.slice` takes a part of it
  and `bytes.join` puts several after one another, without reading them.
- One run can hold 256 MB at the same time. `bytes.drop(b)` lets go of what you are done with. All that
  it has held can be 8 GB in total.
- None of it lasts longer than the run. To keep a file, make it evidence.

### Keys

For a plugin that encrypts, decrypts or signs. `{ "key": "keys", "label": "Keys", "type": "keys" }` in
`settings` is enough: Flawtrail makes the keys when the plugin is installed, stores them encrypted, and
your code uses them by the name of the setting. It never sees a private key.

```ts
const { encryption, signing } = await flawtrail.keys.public("keys");   // for others to know
const { content } = await flawtrail.keys.decrypt("keys", res.bytes);
const sealed = await flawtrail.keys.encrypt(recipient, "Thank you, we see it too.");
const signature = await flawtrail.keys.sign("keys", sealed);
await flawtrail.keys.verify(signer, sealed, signature);                // somebody else's signature
```

- Encryption has the format of [age](https://age-encryption.org), with its post-quantum keys. A public key
  begins with `age1pq1`. Signatures are Ed25519, as hex, and that public key begins with `flawtrail1`.
- `encrypt` and `sign` take bytes or text, and `decrypt` answers with bytes.
- Administrators get buttons in the settings of the plugin: to save a copy of the private keys, to use a
  saved one, and to create a new key for encryption. The old ones are kept and still decrypt, so ask for
  `keys.public` each time and don't store it. The signing key only changes when somebody uses a saved copy.
- Removing the plugin deletes its keys.

## Screens

For what panels can't show. `views/<id>.html` is the page's content,
`<id>.ts` its script and `<id>.css` its style. `place` is `sidebar`,
`engagement` (a tab), `customer` (on a customer), `finding` (beside the finding) or
[`settings`](#a-screen-in-settings). All but the one on a finding are pages:
their content is in the same column as on Flawtrail's own pages, up to 1,920
pixels wide on a large screen, so leave the width and the sides of `body` alone.
`audience` is the same as for [panels](#panels): without it, system owners don't
see the screen.

Plain HTML already looks like Flawtrail, in light and dark. Use these for the
rest: `.row`, `.stack`, `.muted`, `.error`, `.success`, `button.primary`, and
the colours `var(--sk-ink)`, `--sk-muted`, `--sk-line`, `--sk-panel`,
`--sk-sunken`, `--sk-accent`, `--sk-danger`, `--sk-sev-critical` with its `-soft`
and `-ink`, and so on (`packages/plugin-kit/src/view/document.ts`).

Those colours and the typeface follow the organisation's look and the person's
contrast, also while the screen is open, so don't write your own. Text size and
corners stay the kit's.

```ts
import { flawtrail } from "@flawtrail/plugin-kit/view";

const { engagementId, findingId, person } = await flawtrail.ready;
const rows = await flawtrail.call("overview", { severity: "high" });   // calls.overview in the backend
flawtrail.toast("Saved");
flawtrail.open("/findings");                       // or an https address, which people confirm
await flawtrail.assign({ engagement: id });        // right after a click: Flawtrail's window for its team and dates
await flawtrail.timeAway();                        // right after a click: Flawtrail's window for their own time away
await flawtrail.review({ tool: "comment", input });  // right after a click: read, change and send (Tools for AI agents)
await flawtrail.accept(report.id);                 // right after a click: Flawtrail's window for accepting a report in the inbox
flawtrail.go("report-12");                         // to another place in this screen (below)
flawtrail.changed();                               // the number in the menu is asked for again, and the formats for importing
await flawtrail.copy(text);                        // right after a click
await flawtrail.download("list.csv", text);        // right after a click
```

`assign` takes an `engagement`, a `person`, both or neither, and says whether
something was saved, so you know when to read again. The person chooses and saves
in that window with their own rights. It needs no permission and tells the plugin
nothing else. Show the button where `canManage` is true.

`timeAway` opens the window where people add their own holidays, conferences and
training, and says whether something changed. Show its button only when
`person.timeAway` is true, in what `flawtrail.ready` gives you.

`accept` takes the `id` of one of your reports from `inbox.list`, and opens the window where somebody
accepts it as a finding. They choose the engagement and the rest themselves, and it says whether they did.
Show the button where `person.canTriage` is true in the backend.

**Places in a screen.** A screen that is a page can have tabs or records of its own. `flawtrail.go("report-12")`
puts that behind `?at=` in the address, so that Back and reloading work, and
`/plugins/<plugin>/<screen>?at=report-12` links to it, also from a panel or a widget. Draw in one place:

```ts
const { at } = await flawtrail.ready;
flawtrail.onGo(draw);     // hears of it however somebody got there: go, Back or a link
draw(at);                 // "" at the start
```

`at` is up to 200 characters of your own. Anybody can write an address, so check it. `go(at, { replace: true })`
leaves no step for Back.

`"about"` on a screen in the sidebar is the line under its title. `"count": "waits"` on one
puts a number beside its name: what your call `waits` answers for whoever is looking. Count
what waits for them, not all there is.

A screen runs in a frame of its own with no cookies and no storage. It can't
fetch anything, and it can't load scripts, fonts or images from elsewhere, so
put images in as `data:` addresses. Everything it needs comes from
`flawtrail.call`. Set text with `textContent`, not `innerHTML`: a finding can
hold anything.

People can give a screen a file: `<input type="file">` and dropping one on it
both work. Your script reads it in their browser, and only what you put in a
call leaves it.

The frame can't send forms either, so `submit` never fires. Listen for `click`
on the button: inside a `<form>`, Enter in a field clicks it too. Call
`preventDefault()` there.

### Browser applications

For a rich editor, set `"application": true` in `plugin.json`. Put dependencies
in the plugin's own `package.json` and install them in your development
checkout. Start in `app/index.tsx`, `.ts`, `.jsx` or `.js`. Import styles and
local assets there. The builder inlines WOFF2, PNG, WebP and SVG imports.
Use `(await flawtrail.ready).view` to choose what to show in each placement.

The publisher bundles the app once for all views. The v2 file is limited to
36 MiB in total, with at most 16 MiB of JavaScript, 16 MiB of CSS and 4 MiB
for the rest. Existing screens still use the v1 file format. Flawtrail installs
the exact approved file. It never runs npm or a plugin's build scripts at
installation. Bundle dependencies locally and review the publisher's build
before running it on your own machine.

The browser gets a sandboxed iframe with scripts enabled and an opaque origin.
The content policy allows the exact script by hash and blocks fetches, remote
assets and form submission. Use the kit's message channel. Call
`flawtrail.unsaved(save)` while an edit is pending and `flawtrail.unsaved(null)`
after it saves. The host asks for a flush before navigation and offers to
leave if it fails or takes over five seconds. Return a promise of a boolean.
After a click, `flawtrail.exportFile(filename, blob)` asks the person to approve
a local PNG, JSON or SVG download of up to 24 MiB.

### Document collections

A plugin can declare up to 12 named collections. A record belongs to exactly
one customer, engagement or finding. Flawtrail checks the current user's
access, the installed plugin, its grants and the collection on each request.
A plugin never supplies a database connection, SQL or a migration.

```json
{
  "permissions": ["read:engagements", "read:documents", "write:documents"],
  "views": [{ "id": "desk", "place": "sidebar", "title": "Project notes" }],
  "collections": [{
    "id": "notes", "owners": ["engagement"], "history": true,
    "fields": { "summary": "string", "items": "array" },
    "snapshot": { "view": "desk", "label": "Insert notes" }
  }]
}
```

In a team screen, use the client from `@flawtrail/plugin-kit/view`.

```ts
const { id } = await flawtrail.documents<{ id: string }>("notes", "create", {
  body: { owner: { kind: "engagement", id: engagementId }, title: "Scope",
    content: { summary: "Round one", items: [] } }
});
const note = await flawtrail.documents<{ revision: number }>("notes", "get", { document: id });
await flawtrail.documents("notes", "update", {
  document: id,
  body: { revision: note.revision, title: "Scope", preview: "",
    content: { summary: "Round two", items: [] } }
});
```

- Declare all top-level fields, up to 64. Each is required and has type
  `string`, `number`, `boolean`, `array` or `object`. Content can be up to 20 MiB.
  Validate nested values in your editor before using them.
- `list` returns accessible metadata and places. Pass `query: { engagement: id }`
  to also get the current place in `at`. For a bounded gallery, pass `page` (one-based),
  optional `kind` and `search`. Results have up to 30 items, their places, `more`
  and `canCreate`. In paged mode an owner also filters results. Engagements include
  their findings. Use `placePage` separately for writable destinations (up to 30
  of each kind per page), optionally with `search` or `forCustomer` for a copy.
  `get` takes an optional `query: { since: revision }`.
  `thumbnail` and `links` take a document ID.
- `update` requires the last revision. `delete` takes it in `query.revision`.
  On a 409, fetch the latest version and reconcile. With history enabled,
  `history` and `revision` expose up to 30 checkpoints. Use `checkpoint: true`
  on an update to keep the previous content immediately.
- For a report, declare a team sidebar view in `snapshot`. Check
  `(await flawtrail.ready).snapshot` and call `flawtrail.snapshot(id, pngBlob)`
  from that picker. Flawtrail checks the source, redraws the image and asks
  for approval. Report images stay fixed until a person refreshes them.
- A backend tool may call `flawtrail.documents.list("notes", { engagement: id })`
  or use `{ finding: id }` for a finding collection. It receives up to 100 IDs,
  titles and revision numbers under that owner. Normal agent and tool permissions
  still apply. No content, thumbnails or customer-wide search is exposed here.
- Disabling preserves records. Uninstalling removes the plugin's data.

### A screen in Settings

For what an administrator sets up and that the [settings](#settings) in `plugin.json` have no field for,
such as a list. With `"place": "settings"` it is a page behind the plugin's own page in Settings, and only
people who may manage plugins can open it.

Put what it calls in `settingsCalls` and not in `calls`. Everybody who can open one of your screens
could use a call from `calls`, and Flawtrail checks for the others that whoever asks may manage plugins.
In the code both are under `calls`. `engagementId`, `findingId` and `assetId` are always `null` there.

## Report components

`components` holds components as the component designer saves them. Their
names start with the plugin's id (`my-plugin-matrix`). They can't be edited
while the plugin is installed, and they stay when it is removed, so reports
that use them keep working. The template language is in
[THEME-CODE.md](THEME-CODE.md).

A template is easier to write in a file: `components/my-plugin-matrix.html`,
with its CSS in `components/my-plugin-matrix.css`. The build puts them in the
component with that name, so `plugin.json` only has the rest:

```json
"components": [{ "name": "my-plugin-matrix", "label": "Matrix", "description": "What was found where.", "icon": "table", "args": [] }]
```

A component stays in one piece, and one that is taller than a page is made
smaller. For one that can get long, put `data-flow` on the outermost element, and
a table in `<div class="sk-table-wrap">`: it breaks between the rows and repeats
its head. The table also gets the look of the report's theme.

### What reports show

A component sees the report's data, not your plugin: none of your code runs when
a report is made. For something your plugin knows, say in `plugin.json` which
values in its storage are for reports:

```json
"report": [{ "key": "techniques", "label": "Techniques" }]
```

Then store them with a finding or an engagement as usual:

```ts
await flawtrail.storage.set("techniques", [{ id: "T1190", name: "Exploit Public-Facing Application" }], { finding });
```

In a component they are under your plugin's id, on the finding or on the report:

```html
<tr v-for="f in report.findings.filter(f => f.plugins.attack?.techniques)">
  <td><a :href="f.href">{{ f.ref }}</a></td>
  <td>{{ f.plugins.attack.techniques.map(t => t.name).join(", ") }}</td>
</tr>
<p>{{ report.plugins["my-plugin"]?.summary }}</p>
```

- `plugins` is always there, but your part of it only when something is stored.
  Use `?.`, and say something when there is nothing to show.
- Store everything the report needs, such as names beside ids. A template can't
  look anything up.
- **Whoever can open the report can read these values.** Never put anything
  internal in them.
- Only people who may write in the engagement can change them, whoever may open
  your screen. For an agent, the finding has to be one it submitted or one in
  triage, and not checked yet. It takes a tool with the level `write`. Nobody
  changes them in a closed engagement. `finding.canEdit` tells you whether to
  show your buttons.
- Every change is in the audit log with the value's `label`.
- One value has room for 16 kB as JSON. A plugin can have five of them.
- A delivered report keeps the values it was delivered with. The next version
  gets the ones of that day. Without the plugin, or in an engagement with plugins
  turned off, the next version has none.

## Tests

`testPlugin` runs the built plugin in the real sandbox, with your permissions
and hosts enforced. Only Flawtrail's data and the internet are made up:

```ts
import { afterAll, expect, it } from "vitest";
import { closeSandboxes, testPlugin } from "@flawtrail/plugin-kit/testing";

afterAll(closeSandboxes);

it("creates a ticket", async () => {
  const p = await testPlugin(folder, {
    settings: { site: "https://jira.example" },
    secrets: { token: "s3cret" },
    findings: [{ id: "f1", title: "SQL injection" }],
    person: { id: "u1", name: "Ada" },
    fetch: ({ url }) => ({ status: 201, body: { key: "SEC-1" } }),
  });
  expect(await p.action("createTicket", { findingId: "f1" })).toMatchObject({ message: "Created SEC-1" });
  expect(p.seen.requests[0]).toMatchObject({ method: "POST", secrets: ["token"] });
});
```

`p.event`, `p.schedule`, `p.panel`, `p.widget`, `p.call`, `p.check`, `p.import`,
`p.export` and `p.hook` run the other handlers. `p.tool` uses a tool as an agent
would, within its level; `p.inventory` is what an administrator decided about it as a
source of the asset inventory, and `p.seen.inventory` what it reported; `p.keys` has the keys of its settings, for a test that plays
the other side; for a tool that asks first, `p.review` and `p.approve` are
what a person does. `p.seen` has the requests, updates, comments, notes, storage,
what agents asked for and log lines.

## What plugins can't do, and what is left

A plugin can't read Flawtrail's database, files, cookies or environment, reach a
host nobody approved, act beyond the rights of the person who started it,
block a delivery, or change what an old report looks like.

Three things are left that you should know about when you decide whom to trust:

- A plugin with a permission to read and a host to contact can send what it
  reads to that host. That is what those two lines on the approval page mean.
- A screen can't send requests, but a browser may look up or connect to a host
  name that a screen mentions, and such a name can carry something. A hostile
  plugin could send out what it reads that way, a few words at a time, while
  somebody has its screen open. The approval page says so for every plugin that
  may read and has a screen.
- Whoever runs Flawtrail can read everything, plugins or not.

## Publishing

`pnpm plugin build` prints the file's SHA-256. The code in the file is bundled
but not minified, so reviewers can read it. There are three ways to hand it on:

- **A file.** Send it, or put it in the folder of the server that should have it.
- **A git repository.** Commit the built `*.flawtrail-plugin.json`, in any folder.
  Flawtrail reads the newest commit of the default branch and doesn't build
  anything, so the source alone isn't enough. It takes up to 30 plugins from
  one repository. Whoever adds your repository sees it marked as untrusted,
  whatever the README says.
- **The signed list.** A maintainer reads each version, and every Flawtrail that looks for
  new versions offers it. Open a pull request in
  [flawtrail/plugins](https://github.com/flawtrail/plugins); its README says how. You can also
  [run a list of your own](PLUGINS.md#running-a-catalogue).
