# Findings as Markdown files

Findings don't have to be written in Flawtrail. You can bring them in from
Markdown files: notes from a job without a connection, a folder from Obsidian
or Notion, or findings from another Flawtrail. And you can take them out again in
the same form.

## Bringing findings in

Open the engagement, go to **Findings**, press **New finding** and choose
**Import from files**. Drop in one of these:

- one or more `.md` files,
- a folder,
- a ZIP of them, such as an export from Notion or from another Flawtrail.

Flawtrail shows what it found before anything is saved. Open a finding to see
which text went where, and untick what you don't want. A finding whose title
the engagement already has is unticked for you. What you import becomes a
draft of yours with the next number, and goes through QA like any other.

It is all or nothing: when something goes wrong, no finding is made, and you
can try again without choosing the files again.

`flawtrail new finding.md` hands in the same file from [your terminal](COMMAND-LINE.md).

The same files can become templates: **Library → Finding templates → Import**.
What only a finding has, such as targets and evidence, is then left out.

For exports of SysReptor and Ghostwriter, see
[Moving here from SysReptor or Ghostwriter](IMPORTING.md).

Everyone who can write findings in the engagement can import them. Results of
scanners don't go here but through **Triage → Import scan**.

## How to write them

**Download an example** in the same window gives you a file to start from.
This is the whole form:

````markdown
---
title: Any customer can read another customer's orders
severity: high
cvss: CVSS:3.1/AV:N/AC:L/PR:L/UI:N/S:U/C:H/I:N/A:N
cwe: 639
owasp: API1:2023
system: SHOP
affected:
  - GET /api/v2/orders/{id}
references:
  - https://owasp.org/API-Security/
tags: [api, idor]
---

## Description
The order API checks that you are signed in, but not that the order is yours.

## Impact
Every customer can read the orders of all customers.

## Steps to reproduce
1. Sign in as customer A.
2. Open an order of customer B:

![The order of customer B](screenshots/order.png)

## Recommendation
Check on the server whose order it is.

## Evidence

### The order of customer B

```http
GET /api/v2/orders/10442 HTTP/1.1
Host: shop.example
```

![What customer A sees](screenshots/order-2.png)
````

Nothing in it is required. A file with only a title and some text is a finding
too.

### What Flawtrail understands

| Part | How it can be written |
|---|---|
| Properties | At the top between `---`, as `**Severity:** High` or `Severity: High` in the text, in a small table, or as a heading with the value below it |
| Severity | Critical, High, Medium, Low, Info; also in the title: `[High] Weak TLS`. Without one it follows from the CVSS vector, and otherwise it is Medium |
| CVSS | A vector of version 3.1 or 4.0. One of 3.0 is read as 3.1. A score alone can't be kept |
| System | The key or the name of a system of the engagement |
| Sections | Description, Impact, Steps to reproduce, Recommendation, Evidence, Affected, References, and common other names for them: Summary, Proof of concept, Remediation, Mitigation, Screenshots … |
| Language | English or Norwegian: Beskrivelse, Konsekvens, Fremgangsmåte, Anbefaling, Bevis … |
| Section headings | Any level of `#`, or a name in bold on a line of its own |
| Several findings | Each under a heading of its own, next to each other or under a heading such as *Findings* |
| Text | Headings, lists, tables, quotes, code, links, bold, italic, strike-through |

What Flawtrail doesn't recognise isn't thrown away: a section called *Timeline*
stays in the description, with its heading.

### Pictures and other evidence

- **Pictures** can be anywhere in the text: `![What it shows](path.png)`,
  `![[path.png]]` from Obsidian, or `<img src="path.png">`. Paths are looked up
  from the file, and otherwise by the name of the picture. Choose the whole
  folder or a ZIP: from a single `.md` file, the browser can't reach the
  pictures next to it.
- **Under Evidence,** each block of code, picture and linked file, such as
  `[The page](evidence/csrf.html)`, becomes a piece of evidence. The heading or the line above it is its caption. A
  request and a response become one piece. Other text becomes evidence in plain
  text.
- **Under Internal evidence,** the same, but only for the team. It isn't in
  the report.
- PNG, JPEG, GIF, WebP and PDF files are kept, up to 25 MB each (15 MB for a
  picture in the text), and [text files and network captures](AGENTS.md#files-as-evidence)
  up to 10 MB. Pictures on other websites aren't fetched. They become
  links.

Up to 200 findings can be imported at a time, from Markdown files of up to 5 MB
each. A finding keeps its first 50 pieces of evidence.

## Taking findings out

In the menu of the engagement (**…**), **Download findings** gives a ZIP:

```
findings/PT-26-014-F01.md          one file for every finding
evidence/PT-26-014-F01-1.png       its screenshots and files
```

It has all findings with a number, drafts and internal evidence too, so only
the team can download it, and people whose role may see every engagement.
Results in triage and dismissed findings are left out. **Once downloaded,
Flawtrail no longer decides who can read it.** The file has no password. Who
downloaded it is in the audit log. A download can be up to 500 MB.

To hand findings to somebody outside the team, use the *Markdown export*
plugin or the report instead: they have only what was released.

## From one Flawtrail to another

For somebody who has to work in a Flawtrail of their own, on a laptop or a closed
network:

1. There: **Download findings**.
2. Here: **Import from files**, with that ZIP.

The text, pictures, evidence, severity, CVSS, CWE, OWASP category, targets,
references, tags and system come along. These don't:

- the number: findings get the next free one here;
- the state, the status of the fix, deadlines, retests and accepted risks:
  every finding starts as a draft;
- comments, earlier versions and who wrote what;
- custom fields and links to checklists.

Import once, when the work there is done. A second import doesn't update
findings that are already here. It would add them again, which is why they are
unticked.
