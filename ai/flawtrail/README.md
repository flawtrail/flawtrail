# Flawtrail for Claude Code

Seven skills, and the connection to your own Flawtrail.

| | |
|---|---|
| `/flawtrail:pentest` | Reads the scope, looks at what is known, shows you a plan, tests inside the scope and submits findings with evidence. A person accepts them in triage. Writes the executive summary when you ask for it |
| `/flawtrail:find-assets` | Answers from the asset inventory: which hosts have a version with a new vulnerability, what is open to the internet, whose it is, and what nobody can tell. It scans nothing |
| `/flawtrail:command-line` | Does the same from the terminal with [the command `flawtrail`](../../docs/COMMAND-LINE.md), so that the activity log keeps itself |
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

The skills are plain [Agent Skills](https://agentskills.io): a folder with a `SKILL.md`, some with
more to read beside it, and for the two about themes small scripts that need only Node.

## In Codex, Cursor and Gemini CLI

They read the same files, from `~/.agents/skills`. Copy all of them, because some point to each other:

```sh
git clone --depth 1 https://github.com/flawtrail/flawtrail
mkdir -p ~/.agents/skills
cp -r flawtrail/ai/flawtrail/skills/* ~/.agents/skills/
```

For one project only, use the folder `.agents/skills` in it. They use a skill when it fits, and
you can name one: `$pentest` in Codex, `/pentest` in Cursor. Gemini CLI asks you before it uses one.
To update, do the same again. [Codex](https://learn.chatgpt.com/docs/build-skills),
[Cursor](https://cursor.com/docs/skills) and [Gemini CLI](https://geminicli.com/docs/cli/skills/)
say more about it.

The skills don't bring the connection there. [Connect an AI agent](../../docs/AGENTS.md#in-codex) says
how to add it.

MIT licence.
