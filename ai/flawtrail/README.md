# Flawtrail for Claude Code

Three skills, and the connection to your own Flawtrail.

| | |
|---|---|
| `/flawtrail:pentest` | Reads the scope, looks at what is known, tests inside it and hands in findings with proof. A person accepts them in triage |
| `/flawtrail:bug-bounty` | Hunts for bug bounty programmes, gets reports ready for HackerOne and Bugcrowd, and follows them. For the plugin [Bug bounty](../../plugins/bounty/README.md) |
| `/flawtrail:write-plugin` | Writes a plugin for Flawtrail, with tests |

Claude Code also uses them by itself when they fit what you ask for.

```sh
claude plugin marketplace add flawtrail/flawtrail
claude plugin install flawtrail@flawtrail
```

It asks for the address of your Flawtrail: copy it from **Your account → Connected apps**.
Then type `/mcp`, choose *flawtrail* and *Authenticate*. Your browser opens, and you choose
which engagements it can reach. More about that, and about what it can never do, is in
[Connect an AI agent](../../docs/AGENTS.md).

The skills are plain [Agent Skills](https://agentskills.io): a folder with a `SKILL.md`. Other
tools that read those can use them too.

MIT licence.
