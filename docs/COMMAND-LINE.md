# The command line and your own code

Work with Flawtrail without opening it: from your terminal, a pipeline or a program of your own.

| | Good for | Install it |
|---|---|---|
| [The command line tool](https://github.com/flawtrail/flawtrail-go) | Testing in a terminal, and pipelines | `pipx install flawtrail-cli` |
| [The extension for Burp Suite](https://github.com/flawtrail/flawtrail-burp) | Sending a request as a finding or as proof | Build it from the source: it is new |
| [The library for Python](https://github.com/flawtrail/flawtrail-python) | Your own scripts and tools | `pip install "flawtrail[sign-in]"` |
| [The library for Go](https://pkg.go.dev/github.com/flawtrail/flawtrail-go) | The same, in Go | `go get github.com/flawtrail/flawtrail-go` |

They talk only to the address you give them, send no statistics, and have the MIT licence. In another language, use [REST](AGENTS.md#over-rest).

## Install the command line tool

It is one finished program for Windows, macOS and Linux, on Intel and ARM. These all give you the
command `flawtrail`:

```sh
pipx install flawtrail-cli
uv tool install flawtrail-cli
go install github.com/flawtrail/flawtrail-go/cmd/flawtrail@latest
```

Without Python and Go, take the file for your system from the
[releases](https://github.com/flawtrail/flawtrail-go/releases), and put it in a folder that is in
your `PATH`.

## The first minute

Somebody who manages agents first lets everybody who writes findings connect apps, under *Settings →
Agents and API keys*. Then:

```sh
flawtrail login https://pentest.example.com   # opens your browser: press Allow
flawtrail use PT-26-014                       # the engagement for this folder
flawtrail run -- nmap -sV app.example         # runs as always, and is in the activity log
flawtrail new finding.md                      # submits a finding
```

You choose in the browser which engagements it reaches. The key goes into the password store of
your computer, and *Your account → Connected apps* can end it.

**What it sends waits in triage**, like everything from a tool. You are the one who tests, so you
can also sign in with `flawtrail login --direct` and tick *Write in my name*. Findings are then
your own drafts, and the activity log has your name. Never do that for an AI agent: see
[what it changes](AGENTS.md#in-a-tool-that-uses-the-rest-api).

## Run your tools as always

`flawtrail run --` before a command runs it as if you had typed it, with its colours, its
questions and its exit code. The [activity log](ACTIVITY-LOG.md) gets the command, the target when
that is clear, when it started and ended, and how it went.

- **Passwords and tokens are taken out** of the command first. No list knows them all: look at
  `flawtrail run --dry-run -- <command>` before you use a tool with a new kind of secret.
- **What the command writes stays with you.** `--output` sends the end of it along.
- **Without a network** the command runs all the same. The entry waits on your computer, and goes
  with the next one.

When a customer asks about something they saw, ask the log:

```sh
flawtrail log at "2027-02-09 14:05" --target 10.0.4.12
```

## Submit findings and scans

`flawtrail new finding.md` takes a Markdown file with its pictures. `flawtrail new` alone opens
your editor. `flawtrail import` takes what Burp Suite, Nessus, Nuclei and ZAP export, and SARIF:

```sh
nuclei -u https://app.example -jsonl | flawtrail import -
```

`flawtrail edit` corrects a finding while it waits in triage, `flawtrail evidence add` sends more proof,
and `flawtrail comment` is for what only the team should read.

`flawtrail --help` lists all commands, and each has examples in its own help.

## Know where you are

```sh
flawtrail changes                             # what others did since you last looked
flawtrail scope                               # what you may test, and what not
flawtrail scope https://app.example/admin     # whether an address is part of it
flawtrail leads                               # what is worth a look, for the whole team
flawtrail leads add "/api/export takes any customer id. Not tried with two accounts."
```

`flawtrail scope` compares what is written in the scope. It stops nothing: an address that is on neither
list is one to ask about.

## The asset inventory

Look up what is known about an address, a network or a name, and send the hosts and services that a scan saw:

```sh
flawtrail inventory search 10.42.16.0/24
flawtrail inventory search "port:443 software:nginx<1.25.4 -tag:PCI"
flawtrail inventory show 10.42.16.24
nmap -sV -oX - 10.42.16.0/24 | flawtrail inventory import - --customer ASTER --network Office
```

`--preview` says what an import would do, and changes nothing. New assets wait under *Review* until somebody accepts them,
unless the tool is trusted. It takes [the same files](IMPORTING.md#files-for-the-asset-inventory) as the page.

This needs the permission [*Read the asset inventory* or *Add to the asset inventory*](AGENTS.md#when-it-works-in-the-asset-inventory),
and no engagement.

## Report themes

Work on a [report theme](THEMES.md) with your own editor, and keep it in Git:

```sh
flawtrail theme pull "Kelpie Pay"             # into the folder kelpie-pay
flawtrail theme check kelpie-pay              # what is wrong, by file and line
flawtrail theme push kelpie-pay               # sends it, as a draft
```

A person looks at what you pushed and publishes it, in Flawtrail. When somebody changed the theme since you pulled it,
nothing is sent. This needs the permission [*Make and edit report themes*](AGENTS.md#when-it-makes-report-themes).

`flawtrail theme init`, `dev`, `render` and `pack` start `flawtrail-theme`, which shows the pages on your computer
while you write, also without a Flawtrail.

## For an AI agent

An agent that tests from a terminal can use the same command. With `flawtrail run --` in front of what
reaches a target, the activity log keeps itself. The skill
[command-line](../ai/flawtrail/skills/command-line/SKILL.md) tells it how, and [the plugin for Claude
Code](AGENTS.md#with-the-plugin-for-claude-code) brings it. [Codex, Cursor and Gemini
CLI](../ai/flawtrail/README.md#in-codex-cursor-and-gemini-cli) read it too.

You sign in for it, with `flawtrail login`. Do you use the tool yourself, with *Write in my name*? Then
give the agent a sign-in of its own, so that what it submits still waits in triage:

```sh
flawtrail login https://pentest.example.com --server agent
flawtrail use PT-26-014 --server agent        # in the folder where the agent works
```

Folders where you ran `flawtrail use` before keep your own.

## In a pipeline

Nobody can press *Allow* there. [Create an agent with an API key](AGENTS.md#create-an-agent-with-an-api-key)
for the engagement, and give the key to the pipeline as a secret. In GitHub Actions:

```yaml
- run: pipx install flawtrail-cli
- run: nuclei -u https://app.example -jsonl | flawtrail import -
  env:
    FLAWTRAIL_URL: https://pentest.example.com
    FLAWTRAIL_TOKEN: ${{ secrets.FLAWTRAIL_TOKEN }}
    FLAWTRAIL_ENGAGEMENT: PT-26-014
```

The next run adds to the findings that are there, and doesn't make them twice. `--json` prints
JSON, and the exit code says what went wrong.

## In Python

```python
from flawtrail import Flawtrail

ft = Flawtrail.sign_in("https://pentest.example.com")
test = ft.engagements.get("PT-26-014")

with test.log("order check", target="shop.example") as entry:
    entry.outcome = "Order 7 belongs to somebody else"
    entry.finding = test.findings.create(
        "Any customer can read the orders of others",
        severity="high",
        affected="GET /api/orders/{id}",
        evidence=["order.png"],
    )
```

The block is an entry in the activity log, with its start, its end and a link to the finding.
`Flawtrail()` takes the address and an API key from `FLAWTRAIL_URL` and `FLAWTRAIL_TOKEN` instead.
`AsyncFlawtrail` has the same with `await`. [All of it](https://github.com/flawtrail/flawtrail-python#readme).

## In Go

```go
client, err := flawtrail.New(address, flawtrail.WithToken(token))
if err != nil {
	return err
}
sent, err := client.Submit(ctx, engagementID, flawtrail.NewFinding{
	Title:    "Any customer can read the orders of others",
	Severity: flawtrail.High,
	Affected: []string{"GET /api/orders/{id}"},
})
if err != nil {
	return err
}
fmt.Println(sent.Message)
```

The package `signin` lets somebody sign in with their browser, and `secrets` takes passwords out
of a command. [All of it](https://pkg.go.dev/github.com/flawtrail/flawtrail-go).

## Good to know

- Both libraries have every call of the REST API, with types. They try again only when that can't
  do anything twice.
- Send a `fingerprint` that stays the same for the same problem. The second time, your finding is
  added to the first.
- Proof isn't searched for secrets. Look at a picture or a request before you send it.
- With a certificate of your own authority, the tool takes `--ca-file`, Python `ca=` and Go
  `WithRootCAs`. The check itself can't be turned off.
- Something wrong in one of them? Tell us where it lives: [flawtrail-go](https://github.com/flawtrail/flawtrail-go/issues)
  or [flawtrail-python](https://github.com/flawtrail/flawtrail-python/issues).
