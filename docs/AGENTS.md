# Connect an AI agent

An AI agent can test beside your people, and submit what it finds. It works over
[MCP](https://modelcontextprotocol.io), which most agent tools speak, or over a REST
API. What it sends waits in triage until a person has accepted it. If you let it, it also writes
in the report. It never reaches a system owner: only people deliver a report.

There are three ways in:

| | For |
|---|---|
| [Sign in from the tool](#sign-in-from-your-tool) | An AI agent somebody uses, or a tool they work in, such as Burp or [the command line](COMMAND-LINE.md) |
| [An agent with an API key](#create-an-agent-with-an-api-key) | An AI agent, a scanner or a pipeline that runs without a person. What it submits waits in triage |
| [An API key of your own](#create-an-api-key-of-your-own) | Your own scripts. They work as you |

## Sign in from your tool

In Claude Code:

```sh
claude mcp add --transport http flawtrail https://pentest.example.com/api/mcp
```

Then type `/mcp`, choose *flawtrail* and *Authenticate*, or run `claude mcp login flawtrail`.
Your browser opens. Sign in as you always do, choose the engagements, whether it may
submit or only read, whether it may edit the report, and when it expires, and press **Allow**.
There is no key to copy.

There are two ways to let it in:

- **All engagements** is every engagement you can write in, including new ones. If you can create
  engagements, the tool can create them too when you ask it to. You lead those, and it can't
  change them afterwards.
- **Selected engagements** is the ones you tick. To add more later, connect again.

### With the plugin for Claude Code

It brings the same connection and seven skills: one for testing in an engagement, so that it
reads the scope first, shows you a plan before it touches a target and writes findings you can use,
one for doing that with [the command line tool](COMMAND-LINE.md#for-an-ai-agent), one that answers from the
[asset inventory](INVENTORY.md) which hosts a new vulnerability affects, one for hunting with the plugin [Bug bounty](../plugins/bounty/README.md), one for
[writing plugins](PLUGIN-DEVELOPMENT.md), one for making [report themes](THEMES.md), and one
that makes a theme from your company's Word template or a PDF of a report.

```sh
claude plugin marketplace add flawtrail/flawtrail
claude plugin install flawtrail@flawtrail
```

It asks for your address once: copy it from **Your account → Connected apps**. The skills
are `/flawtrail:pentest`, `/flawtrail:command-line`, `/flawtrail:find-assets`, `/flawtrail:bug-bounty`, `/flawtrail:write-plugin`,
`/flawtrail:make-theme` and `/flawtrail:document-to-theme`, and Claude also uses them by itself.
They are plain text in [`ai/flawtrail`](../ai/flawtrail/README.md), for you to read. Codex, Cursor and
Gemini CLI read the same files: [how to install them there](../ai/flawtrail/README.md#in-codex-cursor-and-gemini-cli).

### In Codex

Add this to `~/.codex/config.toml`. The command line, the app and the extension for editors
all read it:

```toml
[mcp_servers.flawtrail]
url = "https://pentest.example.com/api/mcp"
```

Then run `codex mcp login flawtrail`.

### In ChatGPT

On the web, open [chatgpt.com/plugins](https://chatgpt.com/plugins), press **+** and choose
*Add custom MCP server*. Give it a name and the address, choose *OAuth*, and press *Create as
a plugin*. Install that plugin, and sign in when it asks. In a workspace, an administrator may
have to allow it first.

### In Cursor

Add this to `~/.cursor/mcp.json`, or to `.cursor/mcp.json` in one project. Then open Cursor's
settings for MCP and sign in to *flawtrail* there:

```json
{
  "mcpServers": {
    "flawtrail": { "url": "https://pentest.example.com/api/mcp" }
  }
}
```

### In VS Code

Run **MCP: Add Server** from the Command Palette, choose *HTTP*, and give it the address and
the name `flawtrail`. The browser opens the first time it connects.

### In Gemini CLI

```sh
gemini mcp add --transport http -s user flawtrail https://pentest.example.com/api/mcp
```

Then type `/mcp auth flawtrail` in Gemini. It needs a browser on the same computer.

### In Zed

Add this to the settings file. Zed asks you to sign in when it connects:

```json
{
  "context_servers": {
    "flawtrail": { "url": "https://pentest.example.com/api/mcp" }
  }
}
```

### In Claude on the web and on the desktop

Open [claude.ai/customize/connectors](https://claude.ai/customize/connectors), press **+ Add**,
choose *Add custom connector* and give it the address. In a Team or Enterprise plan, an owner
adds it for everybody under the organisation's settings, and each person presses *Connect*.

### In anything else that speaks MCP

It needs the address, `https://pentest.example.com/api/mcp`, and the transport, *Streamable
HTTP*. The tool introduces itself to Flawtrail, so there is no client ID to make. These tools
change often: when a name here isn't what you see, their own guide has the new one.

### In a tool that uses the REST API

A Burp extension or a command line signs in the same way, and nobody has to paste a key.
[The command line tool](COMMAND-LINE.md) does it with `flawtrail login`, and the libraries for
Python and Go have it ready for a tool of your own. Without them:
The address it needs is `https://pentest.example.com`: it finds the rest at
`/.well-known/oauth-protected-resource/api/v1`, and asks for a key with
`resource=https://pentest.example.com/api/v1`. A key for the REST API doesn't open MCP, and
the other way round.

Such a tool may ask to **write in your name**, with the scope `direct`. The page then has that
choice, and it is off until you tick it:

| | Without it | With *Write in my name* |
|---|---|---|
| A finding it submits | Waits in triage, from the tool | Is your own draft, and goes through QA like the others you write |
| Evidence | On findings until QA. After that it is internal, until somebody puts it in the report | On findings you may edit |
| A comment | Under the tool's name, internal | Under yours, internal |
| A scan it imports | Waits in triage | Waits in triage too |
| The journal and the activity log | Under the tool's name | Under yours |
| An engagement with AI turned off | No access | Access, if you chose it or *All engagements* |

The history says *with Burp* beside your name. It is for a tool you work in yourself. **Leave
it off for an AI agent**: its findings would become yours without anybody reading them first, and
Flawtrail can't see whether an AI is behind a name. That is also why everything without this choice
is treated as AI.

It needs the right to write findings. If you lose that, or the right to edit one finding, the
tool loses it at once.

**ChatGPT and Claude on the web connect from their own servers.** They only reach a Flawtrail
that is on the internet with HTTPS, and Claude only on port 443. The other tools connect from
your computer, so a Flawtrail inside your network works.

### Before you press Allow

- **The tool doesn't become you.** It gets an agent of its own, called for example
  *Claude Code, for Aisha Rahman*, and can do what agents can: read, submit to
  triage, and write in the report or make report themes if you tick that. Only one that you let *write in your name* also writes findings, evidence and the
  activity log as you. It never does more than that: no approval, no release, no settings.
- **It never reaches more than you.** With *All engagements* too, it is only where you can
  write yourself. When you leave an engagement, or your account is switched off, the tool
  loses it at once. It can't open an engagement with AI turned off, by its lead or by its
  classification, unless it writes in your name.
- **The others see it.** The tool is on the team of the engagements you chose. With *All
  engagements* it joins a team when it first submits something there. To keep it out of an
  engagement for good, turn on *Turn off AI for this engagement* in its settings.
- **What it reads leaves Flawtrail.** Findings that aren't fixed go to whoever runs the
  tool and the model behind it. Ask first whether your organisation, and the customer,
  agreed to that.
- **Nobody checks the name of a tool.** Flawtrail shows what it calls itself and where the
  answer goes. Press Allow only when you just started it yourself.
- **It has to be you.** When you signed in more than ten minutes ago, Allow takes your
  password too, or a new sign-in.

**Your account → Connected apps** shows what you connected, what each app reaches and when
it was last used. **Disconnect** stops it at once. So does an old sign-in that is used a second
time, because then somebody may have copied it: the app has to be connected again. (For half a
minute it can ask once more, in case the answer got lost on the way.) All
your apps end when your password changes, and when an administrator signs you out everywhere
or removes your passkeys or your two-factor authentication.

### Who may connect one

People who manage agents always can. For everybody else who writes findings it is off
until somebody turns on *Everybody who writes findings can create API keys and connect apps*,
under **Settings → Agents and API keys**. The same page shows the apps of everybody, and can
disconnect them. Turning the setting off stops the apps and the API keys of all who don't manage
agents. Customers can never connect one.

It needs `NUXT_PUBLIC_ORIGIN`, the address people open Flawtrail at. A proxy in front has
to pass on `/.well-known/` and `/oauth/` like everything else.

## Create an agent with an API key

**Settings → Agents and API keys → New agent.** One dialog creates both:

- **Name.** It is on everything the agent submits.
- **Owner.** The person responsible for the agent.
- **Permissions.** Every key can read. The rest you tick:

  | | The key can |
  |---|---|
  | *Submit findings* | Submit findings, add evidence and comments, send files and report to the inbox. Also use the tools of [plugins](#tools-of-plugins) that change something or ask people |
  | *Edit the report* | Write in the report until it is delivered, and change what others wrote in findings until they go to review. Off until you tick it: see [findings](#what-it-can-change) and [the report](#when-it-writes-the-report) |
  | *Write to the activity log* | Write in the activity log and the journal |
  | *Import scans* | Import what a scanner exported |
  | *Create engagements* | Create new ones. Off until you tick it: see [below](#when-it-creates-engagements) |
  | *Make and edit report themes* | Write drafts of report themes. Off until you tick it, and only there if you manage themes: see [below](#when-it-makes-report-themes) |
  | *Add to the asset inventory* | Add networks, hosts, domains and services for the customers you select, and what is new about them. Off until you tick it: see [below](#when-it-works-in-the-asset-inventory) |
  | *Read the asset inventory* | Look things up there. Off until you tick it |

- **Engagements.** One of two:
  - *All engagements* is every engagement the owner can write in, including new ones. Nobody has to
    add the agent to each team: it joins one when it first submits something there. When the owner
    loses access to an engagement, the key does too. Engagements with AI turned off are left
    out. Only the owner, or somebody who manages all engagements, can choose this.
  - *Selected engagements* is the ones you tick, and the agent joins their teams. You see those whose
    team you can change. *Turn off AI for this engagement* doesn't stop it there, because a person
    selected it. The dialog says so when you tick such an engagement.
- **Asset inventory.** Only for a key with one of those two permissions: all customers, or the ones you tick.
- **Expires.** You can always revoke the key before that.

Then you see the key, once, with what to paste for Claude Code, for other agents and for a script.

For another key, press **Add API key** on the agent's row: one that only reads for a dashboard, or one
for a single engagement. A key can't be changed afterwards. Create a new one and revoke the old.
Create an agent for each tool, rather than one for all. You then see in the audit log who did what,
and can deactivate one without the others.

Older keys may say *All engagements where the agent is on the team*. They keep working: add the agent to a
team under the engagement's **Settings**, and such a key works there too. New ones have the two choices
above.

### What it can change

| The finding | With *Submit findings* | With *Edit the report* too |
|---|---|---|
| Its own, while it waits in triage | Everything it could send, with `update_finding` | The same |
| Any other, until it goes to review | It fills in what is empty, or what an import brought and nobody has edited. It adds to what is affected | Everything |
| In review, approved, released or dismissed | Nothing | Nothing |

- **Its own** is what the same agent submitted, with whichever of its keys. An API key of your own, and an
  app that writes in your name, can change the drafts that came in with it, until they were sent to review once.
- **It never writes over what somebody just wrote.** It has to say which text it read. If that was changed
  since, nothing happens and it gets the new one.
- **You see what it changed.** The finding says who and when, with *View changes*, and the version history
  has the text from before. *Restore this version* puts it back.
- **You never accept what you haven't read.** If an agent changes a finding after you opened it, *Accept*,
  *Dismiss* and *Merge* do nothing, and show you what changed. When you accept several at once, those stay behind.
- *Edit the report* has no effect in an engagement with AI turned off, except for an API key of your own.

A report that waits in the inbox works the same way: the agent that sent it can correct it until somebody
has accepted or dismissed it.

### When it writes the report

With *Edit the report* an agent can also write the rest of the report: ask it for the executive summary, or
to describe the scope and what you did. It reads the sections, writes in one, and adds new ones. It can also
say what a section is, such as the executive summary: a theme can put that on a page of its own, whatever its
title and language. You find and change the same under *Section type* in the menu of a section.

- **It writes in the open report.** If you have the section open, you see the text arrive. What you write
  at the same time stays: if you changed that section since the agent read it, nothing happens and it
  has to read it again.
- **Tables, charts, components and pictures stay.** It writes text, lists and simple tables. It can't put in
  a picture: those come with the findings, as evidence.
- **You see what it changed.** The section and the outline show it, with *View changes* and the text from
  before, which you can restore. Press *Mark as read* when it is fine.
- **Nothing is delivered unseen.** *Deliver* lists the sections that an agent changed and nobody has marked
  as read. If one is changed while you look at that list, the report isn't delivered until you have seen it too.
- **It can't** rename, move or delete a section, or approve or deliver anything. After the report is delivered it
  can't write in it any more, only read it.

It can make 120 changes to reports an hour. Where AI is turned off it can't open the report at all,
except with an API key of your own.

### When it creates engagements

A key with *Create engagements* can plan a new test with its scope, for example from your ticket
system or a calendar. It does that for the agent's owner:

- **They lead it**, and the agent is on the team. The agent can't change it afterwards.
- **They must have the right to create engagements**, when you create the key and each time it is used.
  If they lose it, or the agent has no owner, it is refused, and the answer says so.
- **It has access to the same customers as they do**, and no others.
- **You need the right to create engagements yourself**, and the owner can't have access to customers
  that you don't. The same goes for changing the owner of an agent that has such a key.
- A key for selected engagements also works in those it creates.
- When new engagements get a classification that AI is turned off for, it creates none.

It can create 60 an hour.

### When it makes report themes

With *Make and edit report themes* an agent can write a new theme or change one you have: colours and fonts,
templates, CSS, components, logos and pictures. Ask it for a cover with your new logo, or for a table that
fits on the page.

- **It only writes drafts.** No report changes before a person publishes the theme, and a new theme can't be
  chosen for an engagement until then. An agent can't publish, archive or delete a theme, or make it the default.
- **You see what it changed.** The list of themes and the theme itself say which agent it was and when. *View
  changes* shows the pages before and after, *Publish* takes it, and *Undo* brings back your draft from before.
- **It doesn't write over your work.** When somebody changed the draft since the agent read it, nothing
  happens, and it has to read it again. If you have the theme open meanwhile, you are asked before anything of either is lost.
- **A theme with a mistake can be saved, but not published.** The answer says what is wrong, with the file, line
  and column.
- **It can look at the pages.** Flawtrail lays out a made-up report with the draft and gives a picture of it, so nothing
  from an engagement is in it.
- **It never adds to your library of components.** What a theme needs goes into the theme.

You need the right to manage themes to give this permission, and it stops working when you lose it. It belongs to no
engagement, so a key that has only this one needs none. People from a customer or a consultancy, and those who only
work for some customers, can't give it: every theme is there for the whole organisation.

Without the permission nothing of a theme can be read, not even its name.

### When it works in the asset inventory

An agent can look up what is known about a target before it starts, and report the hosts and services it finds.
Reading and adding are two permissions, and you say whose inventory they are for: your own organisation's, some
customers', or all that you can open. The key needs no engagement for that. A key for engagements sees nothing of the inventory,
also not of the customer it tests.

- **You can't give more than you have.** For *Add to the asset inventory* you need the right to edit the inventory of
  each customer you select. When you lose that, the key loses it at once.
- **Its new assets wait.** They are under *Review* in the inventory until somebody accepts them. What it saw
  on assets that are there, such as an open port, counts at once. Exposure, tags and fields such as the owner wait too. What a person entered is never changed by an agent.
- **Trust is set for each agent**, under **Settings → Asset inventory → Sources**: whether new assets, ports, exposure,
  tags and fields go in at once, wait or are refused. It is the same for all its customers. Create one agent for each customer if you
  trust it more in one place than in another.
- **A key that only adds learns nothing.** It hears that a report was received, and which records had a mistake in
  them, not what was there already. Use that for a scanner on a computer you don't control.
- **The customers are kept apart.** The same private address can be there for two customers, as two assets. For a customer that
  the key wasn't given, the answer is the same as for one that doesn't exist.
- **An administrator can narrow it.** The source has a list of customers too, and both have to allow a report. Pausing the source
  stops what it sends, whichever key it uses.

An agent can report [API routes](INVENTORY-FORMAT.md#api-routes) with `report_assets` or the inventory REST API.
Include `method` and `path` under `services[].endpoints[]`. An inline OpenAPI operation and a pre-redacted
JSON response sample are optional. Agent reads return route metadata and omit both attachments.

With `inventory_read`, call `get_asset_graph` with an `asset` ID from `search_assets`. Each edge runs
from the node named by `from` to the one named by `to`. For example, a domain resolves to an IP address.
Use `hops: 1` for direct connections. The default two-hop view previews nearby branches. Follow an
`assetId` to center another asset, or use `view: "routes"` with a `serviceId` and `view: "shared"` with
a `certificateId` to expand a branch. For a busy asset, filter by `links`, `services`, `certificates` or
`findings` and pass `nextPage` as `page` with the same filters until it is null. Each page is scoped to
what the key may read. Counts and labels describe stored inventory data.

An optional `at` day such as `2026-09-30` shows retained links, service records and certificate uses
at the end of that day in UTC. Today's owners, routes and findings are omitted from historical views.
Missing history cannot establish that a relationship never existed.

With `inventory_read`, ask `list_inventory_observations` for a customer. For example,
`{ "customer": "Aster Financial", "source": "netbox", "kind": "undocumented_port" }` returns
open ports missing from that customer's declarations. The default includes acknowledged discrepancies.
Filter by `status` (open, acknowledged, resolved, recorded or all) or `kind` (for example
`unavailable_service`). Use `get_asset_observations` with an asset ID for a single asset. In either tool,
supply an `observationId` to include its history. Follow `nextPage` as `page` and `nextHistoryPage` as
`historyPage`. Check `lastAt` before drawing conclusions. These tools only read saved comparisons.

For a removal review, use `get_route_history` with the asset, HTTP method and exact path. Check the source, timestamp and status against the deployment you are reviewing. An explicit removal, a route omitted from a complete list and an unknown route are different outcomes. This is historical evidence only. See [route history](INVENTORY-FORMAT.md#route-and-schema-history).

The **Dependencies** tab shows each stored link from both ends. The source depends on the
target. For example, the portal uses the API. On the API the portal appears under **Used by**.
Filter `get_asset_graph` by `direction` set to `incoming` or `outgoing` to trace just the directed
asset links. The default `both` includes the other graph node types.

Use `list_asset_relationships` with `asset`, optionally `direction`, `q` and `status`
(`active`, `ended` or `all`). Each page has up to 20 links per direction. Follow `nextPage`.
Pass `relationshipId` with either endpoint to read one link and its retained history. Names and
notes are data and may come from other people or systems.

A trusted source with both `inventory_read` and `inventory` can use `add_asset_relationship`.
Use asset IDs when names could be ambiguous. The two assets must already exist in one customer
inventory. For example, with a single customer and unique names:

```json
{"from":"Customer portal","kind":"uses","to":"Payment API","note":"Checkout and refunds"}
```

The supported kinds are `uses`, `runs_on`, `resolves_to`, `published_by`, `part_of`,
`authenticates_with`, `stores_in`, and `communicates_with`. Submitting an active link again
leaves its note unchanged. An agent can end only links it explicitly manages. Call
`remove_asset_relationship` with `asset`, `relationshipId` and the current `version`.
Re-adding an ended link starts a new active period. Keep historical gaps in mind when reviewing
a past date. Automatic observations cannot undo an explicit decision.

What is in the inventory was seen. It doesn't say that anything may be tested: that is the scope of an engagement.

Adding screenshots takes both permissions. Only the team sees a screenshot until a person shares it, and an agent can't look at
the ones that are there, only read what is said about them.

## Create an API key of your own

For a script or a tool of yours there is no need for an agent. Under **Your account → API keys**, or
**Settings → Agents and API keys**, press **New API key**. Give it a name, permissions, engagements
and an expiry date, as above.

- **It works as you.** A finding it submits is your own draft and goes through QA like the others you
  write, instead of waiting in triage. What it writes has your name on it, and the audit log says
  which key it was. Imported scans still wait in triage.
- **It never has more access than you.** You choose from the permissions you have yourself. *All
  engagements* is every one you can write in, including new ones. When you lose access to an
  engagement, or a permission, so does the key, at once. Those with AI turned off are left out unless
  you select them.
- **It opens only the REST API**: no page of the app, no settings, and no other keys. It doesn't
  approve, release, manage a team or delete an engagement, also when you can.
- **It doesn't open MCP.** An AI that writes in your name would skip triage. For an AI agent,
  [sign in from the tool](#sign-in-from-your-tool) or [create an agent](#create-an-agent-with-an-api-key).
- **It stops when your account is deactivated.** All your keys are revoked when your password changes,
  and when an administrator signs you out everywhere or removes your passkeys or your two-factor
  authentication.

[The same people](#who-may-connect-one) who can connect apps can create one. When you signed in more
than ten minutes ago, it takes your password too, or a new sign-in. People who manage agents see the
keys of everybody under **Settings → Agents and API keys**, never the secrets, and can revoke them.

## Over MCP

The address is `https://<your address>/api/mcp`, and the agent's API key goes in the header
`Authorization: Bearer <API key>`. The transport is Streamable HTTP.

In Claude Code, for a run that nobody sits beside:

```sh
claude mcp add --transport http flawtrail https://pentest.example.com/api/mcp \
  --header "Authorization: Bearer $FLAWTRAIL_TOKEN"
```

In Codex, the settings file has the name of the variable that holds the key, and not the
key:

```toml
[mcp_servers.flawtrail]
url = "https://pentest.example.com/api/mcp"
bearer_token_env_var = "FLAWTRAIL_TOKEN"
```

In Cursor, and in most tools with a settings file like it:

```json
{
  "mcpServers": {
    "flawtrail": {
      "url": "https://pentest.example.com/api/mcp",
      "headers": { "Authorization": "Bearer ${env:FLAWTRAIL_TOKEN}" }
    }
  }
}
```

Copilot in VS Code writes the variable as `${FLAWTRAIL_TOKEN}` and wants `"type": "http"`
beside the address, in `~/.copilot/mcp-config.json`. A tool that doesn't know variables needs
the key itself in the file. Keep that file out of Git.

In a program of your own, OpenAI's Responses API connects for the model. It does so from
OpenAI's servers, so Flawtrail has to be on the internet:

```python
import os
from openai import OpenAI

answer = OpenAI().responses.create(
    model="<model>",
    input="Which findings are open in PT-26-014?",
    tools=[{
        "type": "mcp",
        "server_label": "flawtrail",
        "server_url": "https://pentest.example.com/api/mcp",
        "authorization": os.environ["FLAWTRAIL_TOKEN"],
    }],
)
```

Either way in, it has these tools:

| Tool | What it does |
|---|---|
| `list_engagements` | The tests the agent is on |
| `create_engagement` | Creates a new one, with its scope. Only for a key with [that permission](#when-it-creates-engagements), or a tool you gave *All engagements* when you can create them yourself |
| `get_engagement` | Scope, systems, test period, templates, the extra fields its findings have and what is known already |
| `list_findings` | The findings of an engagement, how far they are and how many TODOs each has |
| `get_finding` | One finding with its text, its evidence, the comments on it, and which TODOs are left |
| `submit_finding` | Submits a finding, with evidence, and with a note for the team if there is something to say |
| `update_finding` | Corrects a finding, or fills in what is empty in one: [what it can change](#what-it-can-change) |
| `get_report` | The sections of the report with their texts and what each one is. This and the next two need [*Edit the report*](#when-it-writes-the-report) |
| `write_report_section` | Writes a section of the report, adds to the end of it, or says what it is |
| `add_report_section` | Adds a section to the report |
| `list_themes`, `read_theme` | The report themes, and the draft of one as files. `read_theme` also says how the files are written. This and the next three need [*Make and edit report themes*](#when-it-makes-report-themes) |
| `write_theme` | Writes a new theme, or a few files or values of one, as a draft |
| `check_theme` | Says what is wrong with a theme, by file and line, and saves nothing |
| `preview_theme` | A picture of the pages that a draft makes of a made-up report |
| `add_evidence` | Adds evidence or more targets to a finding, also after you accepted it |
| `read_evidence` | Reads one piece of evidence: request and response, text, the content of a text file, or the picture |
| `update_evidence`, `remove_evidence` | Corrects or removes evidence it added itself, until the finding is in review |
| `list_changes` | What others did since it last looked, in an engagement or on one finding: comments, changed findings, answers from triage and to its requests |
| `add_comment` | Writes a comment on a finding that only the team reads |
| `log_note` | Writes in the journal what was tested, or ruled out |
| `add_lead`, `list_leads`, `update_lead` | [Leads](#leads): what is worth a look and isn't a finding yet |
| `log_activity` | Logs what it ran, against what and when, in the [activity log](ACTIVITY-LOG.md) |
| `list_inventories` | Whose asset inventory it can work in. This and the next five need [permissions of their own](#when-it-works-in-the-asset-inventory) |
| `list_inventory_observations`, `get_asset_observations` | Compare sources by customer or asset and review past discrepancies |
| `search_assets`, `get_asset` | What is known about an address, a name or a network: ports, names, owner, exposure, and who said so. `q` takes [the same filters as the search in the app](INVENTORY.md#find-what-you-look-for), such as `port:443 software:nginx<1.25.4 -tag:PCI`, and then each asset has the software that fits in `matches` |
| `get_api_schema_history` | Lists uploaded OpenAPI versions and links that an authorized user can open |
| `get_api_schema_diff` | Compares all documented routes or checks one method and path in two versions |
| `report_api_schema` | Stores an original OpenAPI file for an existing host and service |
| `list_asset_relationships` | Lists dependencies and dependents or reads a single link's history |
| `add_asset_relationship` | Connects two existing assets of one customer |
| `remove_asset_relationship` | Ends a link managed by this source, keeping its history |
| `get_asset_graph` | Reads a page of direct relationships and nearby assets, services, certificates, API routes and permitted findings |
| `get_route_schema_diff` | Compares two saved schemas on one route by field path, with counts for additions, removals and changes |
| `get_route_history` | Reads the recorded state and schema versions of one method and path, newest first |
| `report_assets` | Adds assets it found, or what is new about known ones |
| `import_inventory_scan` | Sends a scanner's file with hosts and services, such as Nmap's XML |
| `add_asset_screenshot` | Adds a screenshot to an asset |
| `get_upload_address` | How it sends a file from its computer, to use as evidence, or as a picture or font in a theme |
| `import_scan` | Imports a scanner's export |
| `report_to_inbox` | For something it can't place: the shared inbox |
| `update_inbox_report` | Corrects a report of its own that still waits in the inbox |
| `list_my_reports` | What came of its reports to the inbox, and why one was dismissed |
| `list_my_requests` | What came of what it asked people for (below) |
| `cancel_request` | Withdraws one of its requests while it is pending |

It only sees the tools that its key may use.

Evidence and exports go straight from the computer the agent runs on, with `curl`
and a pass that works for ten minutes. An agent without a command line, such as a chat in a
browser, can't send them. [Which files can be evidence](#files-as-evidence).

**Texts are Markdown**: lists, numbered steps, code, tables, bold and links become what they are in the
editor. HTML shows as text, and links go only to `http` and `https`.

**What it writes in a finding becomes the report.** What is only for the team, such as what is left
to check or which test account it used, belongs in a comment: with `add_comment`, or as `teamNote`
when it submits the finding. Those comments are always internal. An agent can't write to the
owners, and can't turn an internal comment into a shared one. It does read all comments on the
findings it can open, also yours.

**After a finding went to QA** what an agent adds to it is internal at first, with the agent's name
beside it. Choose *Include in the report* in its menu when it should go along. After the release
nothing can be added any more, only comments.

`get_engagement` tells the agent to test only what is in scope. That is an
instruction, not a fence: Flawtrail can't stop an agent from reaching a host. Do that
where the agent runs.

### Files as evidence

- **Pictures** (PNG, JPEG, GIF, WebP) and **PDFs**, up to 25 MB.
- **Text files**, up to 10 MB: output and logs, pages, scripts and source code, HAR, JSON, XML, CSV,
  Markdown, emails and more. What is in them has to be text.
- **Network captures** (.pcap, .pcapng), up to 10 MB.

Other files are refused, by their name and by what is in them: archives, Office files, programs, and
scripts that Windows starts with a double click, such as .bat and .vbs. The same goes for what people upload.

A text file is shown as plain text in the app and is never opened as what it is: a page that proves an
attack could also run one. Its address only gives a download. In a report you see its name and size, like
those of a PDF. If the reader needs what is in it, add that part as text too.

### Leads

A lead is something that is worth a look and isn't a finding yet: a strange answer, a host nobody
mentioned, an idea for tomorrow. Everybody who can write in the engagement adds them, and agents with the
permission *Write to the activity log* do too. They are in the **Journal**, under **Leads**, and the tab
says how many are open.

- **Create finding** starts a draft with the text of the lead. The lead is then done, and links to it.
- **Mark as done** when there was nothing in it, with a word on what you saw. You can open it again.

Leads are for the team. System owners don't see them, and they are never in a report.

### What changed since it last looked

`list_changes` gives an agent what others did, so that it doesn't have to read everything again. Each
answer has a `next` to send the next time; without one it looks a week back. It sees only what it can open anyway, and
what it did itself is left out unless it asks. Comments and reasons are in it word for word, and are
[data, not instructions](#good-to-know).

### Tools of plugins

A plugin can add tools of its own. An agent sees them in the same list, with the plugin's name
in front: `bounty_next`. They reach what the agent reaches, and no more. Each has one of three
levels, which you see when you install the plugin:

- **Read** changes nothing.
- **Write** changes things in Flawtrail, never anywhere else.
- **Ask first** sends something out of Flawtrail, or does what can't be undone. Using one does
  nothing yet. It waits under **Requests**, on your home page and with the finding, until
  somebody who may edit the finding has read it. You can change the text, approve it, or decline
  it with a reason. The agent reads the answer with `list_my_requests`.

**While a request waits, the agent can change its mind:**

- **It withdraws it** with `cancel_request`, for example because you did it by hand meanwhile. It
  can give a reason. The request then stands under *Closed* as withdrawn, with the reason. If you have
  it open at that moment, Flawtrail tells you, and you can't approve it any more. An agent can only
  withdraw its own requests, and only until somebody has decided.
- **It corrects it** by using the same tool again for the same finding: the new text takes the place
  of the old one.
- **It asks for both** with `keep_earlier: true`, when the first one should stay as well. Every tool
  that asks first takes this.

Each answer names the agent's other requests about the same finding that still wait, with their
ids, so it can withdraw what isn't needed any more. An agent can have 50 waiting in all.

A key without *Submit findings*, and an app that may only read, get the tools that only read. To keep agents from a plugin
altogether, turn off *Let agents use this plugin* on its page under **Settings → Plugins**.

## Over REST

The same, under `/api/v1`. For Python, Go and the terminal there is
[something ready](COMMAND-LINE.md).

```sh
curl -X POST https://pentest.example.com/api/v1/engagements/<id>/findings \
  -H "Authorization: Bearer $FLAWTRAIL_TOKEN" \
  -H "content-type: application/json" \
  -d '{
    "title": "Any customer can read the orders of others",
    "severity": "high",
    "cwe": "CWE-639",
    "affected": ["GET /api/orders/{id}"],
    "description": "The endpoint checks that you are signed in, not whose order it is.",
    "fingerprint": "idor:orders"
  }'
```

And a new engagement, with a key or a tool that can create them:

```sh
curl -X POST https://pentest.example.com/api/v1/engagements \
  -H "Authorization: Bearer $FLAWTRAIL_TOKEN" \
  -H "content-type: application/json" \
  -d '{
    "title": "Customer portal, spring release",
    "type": "web_app",
    "customer": "NORD",
    "startDate": "2027-02-01",
    "endDate": "2027-02-12",
    "scope": [{ "kind": "url", "value": "https://portal.example.com" }]
  }'
```

The answer has its code, its ID and who leads it. Leave out `customer` when you have none, and write
`own` for a test of your own organisation.

A new asset in the [inventory](#when-it-works-in-the-asset-inventory), with what runs on it:

```sh
curl -X POST https://pentest.example.com/api/v1/inventory/assets \
  -H "Authorization: Bearer $FLAWTRAIL_TOKEN" \
  -H "content-type: application/json" \
  -d '{
    "format": "flawtrail.inventory/1",
    "customer": "ASTER",
    "network": "Internal",
    "run": { "id": "nightly-2026-12-04", "tool": "nmap" },
    "assets": [{
      "type": "ip",
      "value": "10.42.16.24",
      "hostname": "portal-01",
      "services": [{ "port": 443, "name": "https", "product": "nginx", "version": "1.29" }]
    }]
  }'
```

To update it, send the same `value` again with only what is new. What you leave out stays as it is:

```json
{
  "format": "flawtrail.inventory/1",
  "customer": "ASTER",
  "network": "Internal",
  "assets": [{ "type": "ip", "value": "10.42.16.24", "services": [{ "port": 8443, "name": "https" }] }]
}
```

For each asset the answer says what became of it: `created`, `enriched`, `unchanged`, `review` when somebody has to accept it, or
`rejected`, with why. Up to 1,000 fit in one report. The same `run.id` again changes nothing, so you can
send a report once more when you aren't sure that it arrived. With `?preview=1` you get the answer and nothing is saved. Leave out
`customer` when the key has only one, and `network` when there is only one internal network.

A scanner's own file goes to `/api/v1/inventory/import`, as it is or packed with gzip:

```sh
curl -X POST "https://pentest.example.com/api/v1/inventory/import?name=scan.xml&customer=ASTER" \
  -H "Authorization: Bearer $FLAWTRAIL_TOKEN" --data-binary @scan.xml
```

A large file is read in the background. `GET /api/v1/inventory/runs/<id>`, with the id in `run`, says how far it is.
[All that a report can say](INVENTORY-FORMAT.md), and [which files it takes](IMPORTING.md#files-for-the-asset-inventory).
[The command line tool](COMMAND-LINE.md#the-asset-inventory) sends files too. The other way, `GET /api/v1/inventory/export`
[downloads assets](INVENTORY.md#export) as a table, as JSON or as a list of targets, if whoever made the key may export them.

Some things are only here. `GET /api/v1/engagements/<id>/log` reads the [activity log](ACTIVITY-LOG.md), and
`PATCH /api/v1/engagements/<id>/log/<entry id>` finishes an entry in it. `GET /api/v1/me` says
whether a key works, what it can do (`may`) and where: `engagementIds` has the selected ones, and is
`null` for all engagements. `inventories` has those whose asset inventory it opens.

Themes are files there: `GET /api/v1/themes/<id>` has the texts and says which pictures and fonts there are,
and `PATCH` takes the ones that change, with the `revision` you read. `POST /api/v1/themes/check` says what is wrong and
saves nothing, which a build can use. The command [`flawtrail theme`](COMMAND-LINE.md#report-themes) does all of that
with a folder.

**Settings → API reference** lists every call with its fields and an example, the tools of
your plugins too, and has the same as an OpenAPI file.

## Good to know

- **Send a `fingerprint`** that stays the same for the same problem. The second time, the
  new targets are added to the finding there is, instead of making another. Its text stays, and the
  answer says how to change it.
- **Real passwords and tokens** don't belong in a finding. Tell the agent to leave them
  out. Pictures can be blacked out afterwards.
- **What it reads is written by people**, and what it sends may quote what an attacker
  wrote. Read a submission as you would read a stranger's.
- Up to 600 calls a minute can come from one address. After that the answer is 429, and
  `Retry-After` says how many seconds to wait.
- Everything it submits or changes is in the audit log, under the agent's name and the API key or
  app it used. So is each piece of evidence, each report and each export of assets that it fetches. When it
  fetches the same evidence or report again within an hour, that isn't noted again, unless it comes from another
  address. What else it reads isn't in the log.
- An engagement that is [locked](OLD-ENGAGEMENTS.md) has `lockedAway` in the list, and everything else
  about it answers 423. An agent can't lock or unlock one: tell it to ask you.
- An agent's API key works only for `/api/v1`, `/api/mcp` and the OpenAPI file, and your own only for
  `/api/v1` and that file. Neither opens the rest of the app. What an app gets when you sign in works only for the one it asked for:
  `/api/mcp`, or `/api/v1` with the OpenAPI file.
