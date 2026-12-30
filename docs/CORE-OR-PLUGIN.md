# Core or plugin?

Every new feature belongs in one of two places. This page is how we decide.

## The rule

**Core** is what a team needs to plan, test, write, check, deliver, fix and
retest, with every plugin turned off. Anything that decides who may see or do
what is core too.

**A plugin** is what only some teams need, or what depends on somebody else's
product or format.

Ask in this order and stop at the first yes:

1. Does it decide access, trust, sign-in, releases or what goes into a
   report's record? **Core.**
2. Would the work from scope to retest stop without it? **Core.**
3. Does it talk to one named product, or read or write one product's format?
   **Plugin.**
4. Would many teams turn it off? **Plugin.**
5. Can the plugin API do it today? **Plugin.** If not, ask whether the API
   should grow before putting it in core.

A feature that starts as a plugin can move to core later. The other way round
takes something away from people, so when in doubt start with a plugin.

## Where things are

| Core | Why |
|---|---|
| Engagements, scope, checklists, journal and activity log, systems | The work itself |
| Findings, triage, QA, evidence, discussion | The work itself |
| The asset inventory: assets, where each value came from, review, history, who sees what | Findings and scope are about assets, and it decides access. It works with every plugin off: people, files and the API fill it |
| Remediation, deadlines, risk acceptance, retests | Owners need it on day one |
| Attack paths: how findings work together | Part of what the report says. Importers can propose them |
| Telling administrators that a new version is out | Security updates have to reach people with every plugin off |
| Reports, themes, components, PDF and Word, versions | The result, and it can't change afterwards |
| Passwords on PDFs, a report by link | Decide who can read a report. "Always" has to hold for plugins too |
| Locking old engagements away, deleting after a time | Reaches every table and file, also those of plugins, and has to work in the same way years later |
| Report themes to share and add, and those that come with Flawtrail | A theme can't run anything, so it needs no permissions. They use the plugins' signed list, not the plugin system |
| How the app looks: the organisation's colours, menu, corners, typeface, name and logo; each person's text size and contrast | Settings. They have to be right on the first paint and on the sign-in page, where no plugin runs |
| People, groups, customers, roles, access, sign-in, passkeys, audit log | Decides who may see what |
| Asking for a test, and being reminded to test again | Makes engagements, and decides what customers and owners see of them |
| When people are away, for whoever turns it on | About people, so the core decides who sees it, what can't be in it, and when it is deleted |
| Agent API and MCP, API keys, connected apps | A way in for other systems, with its own access rules |
| What agents ask a person for | Plugins bring the tools. Who may say yes, and that nothing leaves before, is the core's |
| Webhooks | General: any system, no product named |
| AI assistant | Reads drafts and writes into findings; the provider is a setting |
| Spelling and grammar, search, live editing | Part of writing |
| TODOs in the text, and what is still empty before QA | Part of writing. A team's own rules for a text are a plugin's check |
| CSV export, insights | Works with no other product |
| Burp, Nessus, Nuclei, ZAP and SARIF imports | Nearly every team has one of them |
| Findings in and out as Markdown files | A team's own findings, drafts too. Nobody should be stuck with them, in Flawtrail or outside it |
| Email about what waits for someone | Deadlines have to reach people without a plugin, and only the core knows who may still see what |
| The plugin system: install, approve, trust, limits | Decides what plugins may do |

| Plugin | Why |
|---|---|
| Tickets in Jira, GitHub, GitLab, ServiceNow, Azure DevOps | One product each |
| Source code and pull requests on GitHub | One product. Apart from the issues, because it needs other rights: many want tickets without letting Flawtrail read their code |
| Slack and Teams messages | One product each. Webhooks cover the rest. |
| HackerOne and Bugcrowd reports | One product each. The inbox they arrive in is core |
| Bug bounty for hunters | Only some hunt. The engagement, the findings and the discussion are core, the way to the platforms isn't |
| CVE lookup | Contacts outside services; many teams are not allowed to |
| Looking addresses up in Censys, Shodan and ipapi | Outside services, some cost money, and many teams are not allowed to. What they may change is the core's |
| Assets from a ServiceNow CMDB | One product. Apart from the tickets, because it needs other rights: it only reads, and many want one without the other |
| Nmap, OpenVAS, Qualys, Prowler, PingCastle, BloodHound and other scanners | One format each |
| CSV files that an organisation describes itself | Their own formats. Recognising them at an import is core, so any plugin can offer it |
| A planning view over all engagements | Many teams plan somewhere else. The dates, the team and the window to change them are core, the picture of them isn't |
| Time away from an HR system or a calendar | One product each. The dates end up in the core |
| Markdown and other export formats | A format, and not everyone wants findings to leave |
| Hash identifier, decoder, JWT reader | Handy, not needed |
| MITRE ATT&CK techniques on findings and in the report | One method. Not every test uses it, and the list has its own versions |
| DefectDojo, calendars | One product each |
| Moving from another reporting tool | Used once |

Not all of these exist yet: [the official plugins](PLUGINS.md#the-official-ones) are the ones that do.

**Some things are neither.** [The page for vulnerability reports](VDP.md) is open to the whole internet, so
it is a server of its own, in its own repository. If somebody breaks into it, they are not in Flawtrail.
The plugin Letterbox fetches the reports from there.

## What follows from it

- Core never depends on a plugin. All tests of core pass with plugins off.
- A plugin never gets a private way in. The official ones use the same API,
  the same limits and the same approval as everybody else's. When one of them
  needs more, the API grows for all.
- Removing a plugin never damages the record: comments, tickets, findings and
  delivered reports stay as they are.
