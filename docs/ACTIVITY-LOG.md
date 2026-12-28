# The activity log

The customer sees an alert and asks: was that you? The activity log is where you look. It
has what was run in an engagement: by whom, with which tool, from where, against what, and
when.

It is in the engagement, under **Journal → Activity log**. Beside it are the **Notes**, for
what you found out and what the next person should know.

## Who sees it

The team of the engagement, and everybody whose role may see every engagement. Unless you
changed the roles, those are the pentesters, security leads and administrators. An agent on the
team can read it too, over [REST](AGENTS.md#over-rest). System owners and customers never do, not
even that there is one. Plugins can't read it. It is in a report only when somebody puts it there.

You change and delete your own entries. Whoever leads the engagement can change those of
others, and so can security leads and administrators. The entry then says who did. Nobody
changes anything in a closed engagement.

## Add an entry

**Add entry** has the time, the tool, the target, the command and the address you came from.
Only the time is needed, with a tool, a target, a command or a few words about it. **Ctrl+Enter**
adds it. The form stays open with the same tool, target and address, so the next entry is only
a command.

**Account, tags, output and finding** has the rest. A finding you choose there is a link, and
the entries are easy to find again from it.

Leave the end time empty while something is running. **Set end time to now** is in the entry's menu.

### Passwords in a command

A command often holds a password or a token: `curl -u`, a cookie, an address with a key in it.
Flawtrail says when it sees one, and **Remove** replaces only the secret with `…`. It
never changes your text unless you ask, and it doesn't see everything.

## Was this us?

Press it, and give the time in the alert with the time zone it is in. Customers' logs are often
in UTC, and a difference of an hour is the usual reason for a wrong answer. If you have an
address from the alert, give that too: yours or theirs, or a host name.

| It says | When |
|---|---|
| **Yes, this looks like us** | Something was running then, on or from that address |
| **Our team was active then** | Something was running then. Without an address it can't say more |
| **Our team was active then, but not on that address** | The team was busy with something else |
| **Maybe** | An entry has no end time, so it may still have been running |
| **No activity logged then** | And what came last before it, and first after |

It knows what is in the log and nothing else. Ask the team before you tell a customer that it
wasn't you: that somebody else is in there is the one thing you don't want to get wrong.

## From a CSV file

**Import and download → Import from CSV** takes the log you kept elsewhere. The first line has
the names of the columns, in any order. Separate them with commas, semicolons or tabs.

| Column | Also called | |
|---|---|---|
| `start` | started, timestamp, start date | Needed. Or `date` and `time` in two columns |
| `end` | finished, end date | |
| `who` | operator, tester, analyst | Your own name without it |
| `tool` | program, software | |
| `command` | cmd, activity | |
| `source` | source ip, src | Where it came from |
| `target` | destination, host, url | |
| `account` | user, username | The account that was used |
| `description` | comments, notes | |
| `output` | response | |
| `outcome` | result, status | |
| `tags` | labels, technique | Separated by commas |
| `finding` | finding id | Such as `F-07`, in this engagement |

A time looks like `2026-12-04 14:05`. Without an offset it is in the zone that you choose
before you import. You see what was understood first: how many entries, which columns are left
out, and which rows have a problem. If a row looks like it holds a password or a token, you can
have it taken out.

The same file twice adds nothing. **Undo import** in the same place removes what a file added.

**Download as CSV** has what your filters show, in UTC, and the same columns, so it can be
imported again. A cell that a spreadsheet would read as a formula starts with `'`.

## From your terminal

Put `flawtrail run --` in front of a command, and it is in the log when it is done, with its
target, its times and how it went:

```sh
flawtrail run -- nmap -sV 10.20.3.0/24
```

Passwords are taken out before anything is sent. `flawtrail log at` asks *Was this us?* from the
terminal too. [How to install it](COMMAND-LINE.md).

## From agents and tools

**An agent needs nothing extra.** Once it is [connected](AGENTS.md), it has the tool `log_activity`, and the skills for
Claude Code tell it to use it. When it submits a finding and has logged nothing for a day, Flawtrail reminds it. For another
agent, or to be sure, say it when you start, with the engagement you mean:

> You are testing for the engagement PT-26-014 in Flawtrail. Everything you send to a target goes in its activity
> log with `log_activity`, in the same turn as you ran it: one entry for each scan or round of requests, with the real start
> and end from the clock, the tool, the target, the command without cookies, passwords and tokens, and what came of it.
> Log it also when you found nothing. Then go through what you ran earlier in this conversation, and add what is missing.
> Say when a time is approximate. Before you finish, check that every command that reached a target is there.

Put it in the `CLAUDE.md` or `AGENTS.md` of the folder you test from, and you don't have to say it again. For scans that run
long, the agent can also use [`flawtrail run --`](#from-your-terminal), which takes the times by itself.

An agent logs with `log_activity` over [MCP](AGENTS.md#over-mcp), and any tool over REST. The
entries have the agent's name:

```sh
curl -X POST https://pentest.example.com/api/v1/engagements/<id>/log \
  -H "Authorization: Bearer $FLAWTRAIL_TOKEN" \
  -H "content-type: application/json" \
  -d '{ "entries": [{
    "key": "scan-17",
    "startedAt": "2026-12-04T14:05:00+01:00",
    "endedAt": "2026-12-04T14:20:00+01:00",
    "tool": "nmap",
    "command": "nmap -sV 10.20.3.0/24",
    "source": "203.0.113.24",
    "target": "10.20.3.0/24"
  }] }'
```

Up to 200 entries fit in one call. With a `key`, sending the same entry twice does nothing. The
answer has the `ids`, and `PATCH /api/v1/engagements/<id>/log/<entry id>` adds the end time,
what came of it and the `findingId` it led to later. An agent finishes only what it logged itself.

## In the report

In a section of the report, type `/` and choose **Activity log**. It suits an appendix, and
nobody gets it unless you put it there. You choose the time zone, whether it says who did it and
from which address, and a tag if only some entries belong in it. Commands are left out until you
turn them on: read them first.

## Limits

20,000 entries in an engagement, 5,000 rows and 5 MB in a file, 1,000 entries in a report. A
command can have 4,000 characters and output 10,000: it is for the lines that matter. A whole
request belongs on the finding, as evidence.

The log stays until somebody deletes it. It can also
[go by itself](OLD-ENGAGEMENTS.md#delete-after-a-time) some months after the report is delivered.
