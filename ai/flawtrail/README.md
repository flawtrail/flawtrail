# Flawtrail for Claude Code

Five skills, and the connection to your own Flawtrail.

| | |
|---|---|
| `/flawtrail:pentest` | Reads the scope, looks at what is known, tests inside it and submits findings with evidence. A person accepts them in triage. Writes the executive summary when you ask for it |
| `/flawtrail:bug-bounty` | Hunts for bug bounty programmes, gets reports ready for HackerOne and Bugcrowd, and follows them. For the plugin [Bug bounty](../../plugins/bounty/README.md) |
| `/flawtrail:write-plugin` | Writes a plugin for Flawtrail, with tests |
| `/flawtrail:make-theme` | Makes or changes a report theme: the cover, colours, fonts and layout of reports |
| `/flawtrail:document-to-theme` | Makes a report theme from your company's Word template, or from a PDF of a report |

Claude Code also uses them by itself when they fit what you ask for.

```sh
claude plugin marketplace add flawtrail/flawtrail
claude plugin install flawtrail@flawtrail
```

It asks for the address of your Flawtrail: copy it from **Your account → Connected apps**.
Then type `/mcp`, choose *flawtrail* and *Authenticate*. Your browser opens, and you choose
which engagements it can reach. More about that, and about what it can never do, is in
[Connect an AI agent](../../docs/AGENTS.md).

The skills are plain [Agent Skills](https://agentskills.io): a folder with a `SKILL.md`, and for
the two about themes small scripts that need only Node. Other tools that read those can use
them too.

MIT licence.
