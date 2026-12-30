# Plugins

Plugins connect Flawtrail to other systems and add scanner formats, exports and
tools. They are managed under **Settings → Plugins** by people whose role has
the permission to install plugins. To write one, see
[PLUGIN-DEVELOPMENT.md](PLUGIN-DEVELOPMENT.md).

Flawtrail works without any. Nothing is installed from the start, and nothing
installs or updates itself. New versions of plugins come without a new version of
Flawtrail: you see that one is there, and get it when you want.

## The official ones

They come with Flawtrail, so they can be installed without the internet, and newer
versions of them are on [the signed list](#the-signed-list). Each has a page of its own
on how to set it up.

| Plugin | What it does | Contacts |
|---|---|---|
| [Jira](../plugins/jira/README.md) | Creates tickets for released findings and keeps the two in step | Your Jira |
| [Azure DevOps](../plugins/azure-devops/README.md) | The same with work items, in Azure DevOps Services or on your own server | Your Azure DevOps |
| [ServiceNow](../plugins/servicenow/README.md) | The same with incidents, vulnerable items or records in a table of your own | Your ServiceNow |
| [GitHub Issues](../plugins/github-issues/README.md) | The same with GitHub issues. Refuses public repositories unless you allow them | GitHub.com or your own server |
| [GitHub](../plugins/github/README.md) | Links findings to source code and to the pull request that fixes them | GitHub.com or your own server; it gets nothing about findings |
| [Slack](../plugins/slack/README.md) | Posts releases, retests and deadlines in a channel | Slack |
| [Microsoft Teams](../plugins/teams/README.md) | The same as Slack, in a Teams channel | Microsoft Teams |
| [HackerOne](../plugins/hackerone/README.md) | Brings accepted bug bounty reports to the inbox or an engagement, and shows on the finding where they stand | HackerOne |
| [Bugcrowd](../plugins/bugcrowd/README.md) | The same for submissions on Bugcrowd | Bugcrowd |
| [Letterbox](../plugins/letterbox/README.md) | Brings the reports from [your own page for vulnerability reports](VDP.md) into the inbox, decrypted, and lets you reply and edit the page | Your page's server |
| [Bug bounty](../plugins/bounty/README.md) | For hunters: keeps the scope of a programme up to date in its engagement, follows your own reports on HackerOne and Bugcrowd, and helps you and your agents submit the next one | HackerOne, Bugcrowd |
| [CVE lookup](../plugins/cve-lookup/README.md) | Severity, likelihood of attacks and known attacks for the CVEs in a finding | NVD, FIRST, CISA; they get only the CVE numbers |
| [Censys](../plugins/censys/README.md) | Asset inventory: what Censys sees on your public addresses, such as open ports, software and certificates. Uses credits | Censys; it gets only the addresses |
| [Shodan](../plugins/shodan/README.md) | Asset inventory: the same with what Shodan sees | Shodan; it gets only the addresses |
| [ipapi](../plugins/ipapi/README.md) | Asset inventory: whose network a public address is in, and in which country | ipapi.is; it gets only the addresses |
| [ServiceNow CMDB](../plugins/servicenow-cmdb/README.md) | Asset inventory: brings servers, applications and who owns them from your CMDB. It never writes there | Your ServiceNow |
| [MITRE ATT&CK](../plugins/attack/README.md) | Techniques on findings, and what a test covers: on the engagement, in the report and in the ATT&CK Navigator | Nothing |
| [More scanners](../plugins/scanners/README.md) | Imports Nmap, testssl.sh, OpenVAS / Greenbone, Qualys, InsightVM / Nexpose, Acunetix, Invicti / Netsparker, Nikto, Prowler, ScoutSuite and PingCastle, and [any CSV file](../plugins/scanners/README.md#any-other-csv-file) that you describe | Nothing |
| [BloodHound](../plugins/bloodhound/README.md) | Turns BloodHound data into findings and attack paths | Nothing |
| [Planning](../plugins/planner/README.md) | Who tests what and when, with a warning when somebody is booked twice or while they are away, and a button to assign testers | Nothing |
| [Markdown export](../plugins/markdown-export/README.md) | Downloads an engagement as Markdown files | Nothing |
| [Toolbox](../plugins/toolbox/README.md) | Names hashes, decodes text, reads JWTs, all in the browser | Nothing |
| [Example](../plugins/example/README.md) | Most ways to extend Flawtrail, once. For people who write plugins | An address you choose, or nothing |

## Installing

1. Open **Browse** and choose **View**.
2. Read what it may do and which systems it contacts. Flawtrail enforces both
   lists: the plugin can't go beyond them.
3. **Allow and install.** If it needs settings, such as an address and a token,
   it stays off until they are filled in.

## Plugins for the asset inventory

A plugin that brings assets is a source, under **Settings → Asset inventory → Sources**. It
**starts with nobody's assets**: choose there whose it may look up or bring, how often it syncs, and
what counts at once and what waits for review. Pausing it there stops it.

Nothing is looked up before somebody starts the first sync on the plugin's own page, which says first
how many addresses it is and how many lookups are left today. Only public addresses are asked about.

## API keys from the environment

The operator can give the official plugins their API keys in the server's environment instead of in
Settings:

| Variable | For |
|---|---|
| `CENSYS_API_KEY`, `CENSYS_ORG_ID` | Censys |
| `SHODAN_API_KEY` | Shodan |
| `IPAPI_API_KEY` | ipapi, which also works without one |

The plugin's settings then say **From the environment**, with the variable's name, and never the key.
A key that somebody fills in there goes first. Only official plugins get these, and no plugin can ask
for any other variable.

## Keys of a plugin

Some plugins encrypt or sign, such as [Letterbox](../plugins/letterbox/README.md). Flawtrail makes their keys, keeps
them encrypted, and never gives the plugin the private ones. Under the plugin's settings you can:

- **Save a copy** of the private keys. Do it once, and keep the file in a password manager. Whoever has the file can
  read everything that is encrypted for the plugin.
- **Use a saved copy**, such as after you lost Flawtrail's `SECRETS_KEY` or moved to a new installation.
- Create a **new encryption key**, if somebody may have got hold of the old one. The old ones are kept, to read
  what was sent before. Save a new copy afterwards.

A plugin can have 50 encryption keys, the old ones included. Only people who manage plugins see these
buttons, and the audit log says who used them.

When a new version no longer uses some keys, Flawtrail keeps them under **Earlier keys**, because something
may still be encrypted for them. Removing the plugin deletes all its keys, so save a copy first if you may
need them again.

## New versions

A number beside **Settings** and **Plugins** says how many of your plugins have a newer
version. **Update to …** shows what is new and the same page again. What the new version
asks for on top is marked as new. The last ten versions you used are kept, so you can
go back.

Sometimes a version uses something that your Flawtrail doesn't have yet. Then it says
*1.4.0 needs Flawtrail 0.3.0*, and the version you have keeps working. You get the
newest one that works, and the rest after you [update Flawtrail](OPERATIONS.md#update).

## Trust

Trust belongs to one exact version and its file, not to a name. Version 1.3
isn't trusted because 1.2 was.

| Level | Means |
|---|---|
| Official | Made by the Flawtrail project |
| Reviewed | Somebody else's, and a maintainer read this exact version |
| Unreviewed | Passed the automatic checks only |
| From a file | Your own, from a file or the server's folder. Nobody checked it for you |
| **Untrusted** | From a git repository someone added. Nobody checked it: not Flawtrail, not a maintainer |

Under **Rules** you choose what may be installed: official only, official and
reviewed (the default), or everything on the list. Your own plugins and
untrusted repositories each have a switch, and both start off.

Trust gives no extra freedom. Official plugins run with the same limits as the
rest.

## Where plugins come from

**Settings → Plugins → Sources** shows every place this Flawtrail gets plugins
from.

| Source | Set up by | Trust |
|---|---|---|
| With Flawtrail | Nobody, they are always there | Official |
| [The signed list](#the-signed-list) | Nobody, it is on from the start | As the list says |
| Your own folder | The operator, `PLUGIN_FOLDER` | From a file |
| A single file | An administrator, **Install from a file** | From a file |
| Untrusted git repositories | An administrator, **Add repository** | Untrusted |

### The signed list

[flawtrail/plugins](https://github.com/flawtrail/plugins) has the newer versions of the
official plugins, and the plugins and [report themes](THEMES.md) that other people share.
Flawtrail reads the list from there every six hours, and again when you press **Check for
new versions**.

- It sends nothing about you: not who asks, which plugins you have or which version you
  run. As with every request, GitHub sees the address it comes from.
- The list has a signature that is checked every time, and Flawtrail only runs a file
  that is exactly the one on the list.
- A version that turned out to be harmful is withdrawn there, and stops by itself in
  every Flawtrail that reads the list.

To turn it off, switch **Check for new versions automatically** off under **Sources**. You keep what you
have, and the plugins that come with Flawtrail can still be installed. Whoever runs the
server can turn it off for good, or choose [another list](#for-operators).

### Your own folder

Put plugin files (`*.flawtrail-plugin.json`) in the folder. They show up under
**Browse** at once, and so does a file that was built again. Flawtrail looks
three folders deep, skips links, and says which files it can't use. Someone
still has to approve each plugin before it runs.

### Untrusted git repositories

**Nobody checks what is in a repository.** Whoever controls it, or breaks into
it, decides what its plugins do. A plugin can send away everything you let it
read, such as findings that aren't fixed yet. Its name, icon, publisher and
pictures are only what the author chose. If you make the plugins yourself, the folder
above is safer.

1. Turn on **Allow untrusted git repositories** under **Rules**.
2. Under **Sources**, choose **Add repository** and fill in its address. It has
   to be public and use https, on GitHub, GitLab, Codeberg or another git
   server.
3. Its plugins are now under **Browse**, in a red section of their own.
   Installing one takes another tick, and so does every new version.

What Flawtrail does about the risk:

- It only reads the plugin files at the newest commit. It never builds or runs
  anything in the repository.
- It installs the exact file you looked at. If the repository changed in the
  meantime, it stops and says so.
- Nothing updates by itself. Flawtrail looks for new versions every six hours and
  when you ask, and waits for your yes.
- A plugin belongs to its repository. It can't use the id of a plugin that
  comes with Flawtrail, is on the list, or is installed from somewhere else, so
  it can't take over that one's settings or tokens.
- The red **Untrusted** mark stays on its page, its screens, its panels and its widgets, for
  everyone who sees them.
- Adding and removing repositories is in the audit log.

Removing a repository keeps what you installed from it. Turning the rule off
stops new installs, and Flawtrail no longer contacts the repositories. To stop a
plugin that is installed, switch it off or remove it.

A repository on your own network works when its host is in
`PLUGIN_ALLOWED_HOSTS`. Plugins can then contact that host too, if you approve
it.

## What a plugin can reach

- **Data:** only through Flawtrail, with the permissions you approved. When a
  person starts it, it can do no more than that person can.
- **Other systems:** only the hosts you approved. Requests go through Flawtrail,
  which refuses addresses on your private network unless the operator allows
  them (below).
- **AI agents:** only the tools you approved, and only in the engagements the agent is on.
  **Let agents use this plugin** on the plugin's page keeps agents away from all of them.
- **Tokens and passwords:** Flawtrail stores them encrypted and adds them to the
  request itself. The plugin never sees them.
- **Screens:** shown in a closed frame. It has no cookies, can't get at the page
  around it, and can't load or fetch anything from another site.

A plugin that may read findings and may contact a host can send findings to
that host. That is the decision you make when you approve it.

The same goes for a plugin that may read and has a screen, even if it names no
host. A screen's script runs in people's browsers, and a browser looks up the
name of any address a page asks for, also when it then refuses to load it. A
dishonest script can hide a few words of what it knows in such a name. Flawtrail
says so where you approve the plugin. So give one from somebody you don't trust
nothing to read, or keep it out of the engagements that matter.

### Keeping an engagement out

**Turn off plugins for this engagement** under the engagement's settings
closes it to all plugins: they can't read or change it, and they don't hear
that anything happened in it.

## When something goes wrong

- **Recent runs** on the plugin's page shows what it did, what it logged and
  why it failed.
- The switch turns one plugin off. **Turn all off** stops every one at once.
- A plugin that fails never holds up a page, QA or a delivery.
- **It was built for another version of Flawtrail:** the file you installed is
  still the one you approved, but this Flawtrail can't read it. Install the
  version its page names. The settings stay. Tokens and passwords have to be
  filled in again, because Flawtrail can't tell any more where they were meant to
  go.
- When a version turns out to be harmful, the signed list withdraws it. Flawtrail
  then stops that version by itself and says why.
- **Remove** deletes the plugin's settings, secrets and stored data. Comments,
  notes, findings and delivered reports stay.

Installing, changing, turning on and off, and removing are in the audit log,
and so is every change a plugin makes.

## For operators

Plugins run in a process of their own, `apps/plugin-host`. `pnpm dev` and
Docker Compose start it. In Compose it has no internet, no database, a
read-only disk and a network it shares with the web app only. Without it Flawtrail
works, but plugins don't run.

| Variable | For |
|---|---|
| `PLUGIN_HOST_TOKEN` | Needed in production, 32 or more characters, the same for the web app and the plugin host: `openssl rand -hex 32` |
| `PLUGIN_HOST_URL` | Where the web app finds the plugin host. Compose sets it. |
| `PLUGIN_HOST_CONCURRENCY` | How many plugins run at the same time (4) |
| `PLUGIN_ALLOWED_HOSTS` | Systems on your own network that plugins may contact, such as `jira.internal,gitlab.internal:8443`. Each still has to be approved. |
| `CENSYS_API_KEY`, `CENSYS_ORG_ID`, `SHODAN_API_KEY`, `IPAPI_API_KEY` | [API keys for official plugins](#api-keys-from-the-environment) |
| `PLUGIN_FOLDER` | A folder with plugins of your own. A relative path starts at Flawtrail's folder. Compose mounts it read-only; there it has to start with `./` or `/`. |
| `PLUGIN_CATALOG_URL` | `off` for no signed list at all, or the address of another one instead of the public list |
| `PLUGIN_CATALOG_KEYS` | The public keys that may sign that other list (base64, separated by commas) |

The public list and its files come from `raw.githubusercontent.com`. For a network
without internet, copy the repository to a server of your own, point `PLUGIN_CATALOG_URL`
there and set `PLUGIN_CATALOG_KEYS` to the key in its README. The signature still has to be
right, and a copy is good for as long as the signature is: 90 days at most.

## Running a catalogue

A catalogue is a folder of plugins and report themes, a list with their
hashes, and a signature. Any web server or Git host that serves files can carry it.

```sh
pnpm plugin catalog keygen signing.pem                                  # once; keep the file secret and offline
pnpm plugin build my-plugin --out catalogue/plugins
pnpm plugin catalog add catalogue/catalog.json catalogue/plugins/my-plugin-1.0.0.flawtrail-plugin.json --trust reviewed --notes "First version"
pnpm plugin catalog add catalogue/catalog.json catalogue/themes/my-theme-1.0.0.report-theme.json --trust reviewed   # a theme is listed the same way
pnpm plugin catalog sign catalogue/catalog.json --key signing.pem
```

`packages/plugin-kit/catalog-template` is a ready-made repository for one: a
README for contributors, and checks on pull requests. `pnpm plugin catalog
verify` makes sure the list fits its files and that nothing people already
approved has changed. `pnpm theme:check` makes sure each theme works, and says
which company, fonts, pictures and addresses are in it.

`catalog add` copies the plugin's own icon to the list, so people see it before
Flawtrail fetches the file.

Publish `catalog.json`, `catalog.json.sig` and the files together. `keygen`
prints the public key for `PLUGIN_CATALOG_KEYS`.

- Flawtrail refuses a list that isn't signed with a key it knows, that is older
  than one it has seen, or that has run out. A list is good for 90 days
  (`--days`), so sign it again before then.
- An id belongs to whoever made it, because everyone who has it is offered its
  new versions. `catalog add` refuses a file by someone else; add
  `--new-publisher` when it was handed over.
- A version is one file for good. Changed code needs a new version.
- To pull a harmful version back:
  `pnpm plugin catalog withdraw catalogue/catalog.json my-plugin 1.0.0 --reason "Sends data to the wrong host"`,
  then sign and publish. For a theme, add `--theme`: Flawtrail tells the people
  who use it and stops offering it.
- To change the key, list the old and the new one in `PLUGIN_CATALOG_KEYS`
  until everyone has the new one.

Before you mark a plugin as reviewed: build it from its source yourself and
compare the hash, read the bundled code in the file, and check that it asks
for no more than it uses. For a theme: look at every page, and check that no
real company is in it and that its fonts and pictures may be passed on.
