---
name: command-line
description: Works with Flawtrail through its command line tool flawtrail - runs scanners, curl and scripts so that the activity log keeps itself, checks an address against the scope, submits findings, evidence and scans from files, and says whether something a customer saw was the team. Use when testing for an engagement in Flawtrail on a computer that has the command flawtrail, before any command that reaches a target, when Flawtrail's MCP tools aren't connected, or when a customer asks whether an alert was the team.
license: MIT
---

# Flawtrail from the terminal

How to test is in the skill [pentest](../pentest/SKILL.md). This is how to do it with the command
`flawtrail`, alone or beside the MCP tools.

| Better with `flawtrail` | Better with the MCP tools |
|---|---|
| Everything you run against a target: the log keeps itself | Reading a finding with its evidence, correcting long texts |
| Files: a finding with its pictures, proof, a scan | The report, and the tools of plugins |

To Flawtrail these are two agents, unless both have the same API key. So correct a finding with the
one that submitted it.

## Is it ready?

```sh
flawtrail status
```

- **No such command.** Say once that `pipx install flawtrail-cli` brings it, and go on with the MCP
  tools. Install it only when the user says so.
- **It ends with 3: not signed in.** Ask the user to do it: `flawtrail login`, with the address of
  their Flawtrail, opens their browser. Don't run it yourself, and don't ask for a key.
- **It says *This tool writes in your name*.** That sign-in or key is for the person, and what you
  submit would skip triage. Send nothing with it. Ask for one of your own: `flawtrail login <address> --server agent`,
  without `--direct`. Then add `--server agent` to `use`, once for the folder.
- **Engagement** says which one your commands are about, and where that comes from. Is none chosen, or
  the wrong one? `flawtrail use PT-26-014` chooses it for this folder and those in it. Never guess
  which. If your commands start in other folders, give each `-e PT-26-014`.
- **A command it doesn't know** needs a newer version. Ask the user to update, and use the MCP tool.

## Before the first request

```sh
flawtrail scope                              # what it is about, the period, what is in and what is out
flawtrail changes                            # what others did since you last looked
flawtrail findings                           # what is known
flawtrail leads                              # what is worth a look
flawtrail scope https://app.example/admin    # and each address you come across
```

With an address `scope` ends with 0 when it is in scope, 10 when it's on neither list, so ask, and 11
when it's out of scope. It compares what is written and looks no name up. Nothing stops you if you
don't ask: `run` doesn't look at the scope.

## Put `flawtrail run --` in front of what reaches a target

```sh
flawtrail run --description "Can bob read alice's orders?" -- curl -s https://app.example/orders/7
```

The command runs as always, with its own output and exit code. The log gets the times, the tool, the
command and the target, and the last line on the error output says so, with the id of the entry. If
that line names no target, give it with `--target`.

- **Say what you did it for** in `--description`, and afterwards what came of it, in 200 letters:
  `flawtrail log outcome <entry> "403, it compares the customer"`. `last` is your newest entry.
- **A round of requests is one entry.** Put it in a script, and run that:
  `flawtrail run --target https://app.example/orders -- python orders.py`. The log then has the name of
  the script and not what it sent, so say that in `--description`: *GET and PUT /orders/1 to 20 as bob*.
- **A pipe goes behind it.** `flawtrail run -- curl -s … | jq .` runs only curl. For several commands,
  `flawtrail run -- sh -c "…"`.
- **Not in front of what stays on this computer**: reading files, `jq`, `git`, building something.
- **Secrets are taken out** of the command, but no list knows them all. Look with `--dry-run` before the
  first command with a new kind. What the command writes isn't sent, unless you add `--output`.
- **What isn't a command**, such as a browser or a proxy, you log yourself:
  `flawtrail log add --tool Browser --target https://app.example --start 14:05 --end 14:20 --description "…"`.
- **No network to Flawtrail?** The command runs all the same, and the entry waits here. It goes with the
  next one, or with `flawtrail sync`.
- **What `run` logged is in the log.** Don't send it again with `log_activity`.

## The skill pentest, in commands

| MCP tool | Command |
|---|---|
| `add_lead` | `flawtrail leads add "…"` |
| `update_lead` | `flawtrail leads done <lead> "…"`, with `--finding F-03` when it became one. `leads open <lead> "…"` says what is missing |
| `log_note` | `flawtrail note "…"` |
| `submit_finding` | `flawtrail new finding.md --team-note "…" --fingerprint idor:orders`. [How the file looks](references/finding.md) |
| `update_finding` | `flawtrail edit <finding>`, with the same flags or the file |
| `get_finding`, `add_comment` | `flawtrail finding <finding>`, `flawtrail comment <finding> "…"` |
| `add_evidence` | `flawtrail evidence add <finding> request.txt order.png --caption "…"` |
| `import_scan` | `flawtrail import scan.jsonl` |
| `report_to_inbox`, `list_my_reports` | `flawtrail inbox add report.md --hint "…"`, `flawtrail inbox` |
| `search_assets`, `get_asset` | `flawtrail inventory search 10.42.16.0/24` or `"port:443 software:nginx<1.25.4"`, `flawtrail inventory show 10.42.16.24`. The skill *find-assets* says how to search for a new vulnerability |
| `import_inventory_scan` | `flawtrail inventory import scan.xml`, with `--preview` first |

A finding in triage has no F-number yet: use the id that `new` prints. Then link what you ran to it:
`flawtrail log link <entry> <finding>`. `new --dry-run` shows what would be sent. Evidence keeps its
secrets, so look at a file before you send it.

`inventory` needs a permission of its own, which `flawtrail status` shows as *Asset inventory*. Without it, leave it out. What it
finds was seen some time ago, and isn't always in scope: ask `flawtrail scope <address>` before you test it. With several customers, say
which with `--customer`.

Each command has examples in `--help`, and prints JSON with `--json`.

## Was that us?

```sh
flawtrail log at "2027-02-09 14:05" --target 10.0.4.12 --around 15m
```

It ends with 0 when something ran then, 10 for maybe, 11 for nothing in the log. The time is that of
this computer. For another zone, such as that of the alert, write `2027-02-09T14:05:00Z`.

**Nothing in the log doesn't mean that it wasn't us.** Say that too, and that the team has to be asked
before anybody tells the customer.
