# Markdown export

Downloads an engagement as Markdown, for a wiki, a Git repository or an archive that has to be readable in twenty years. It adds two choices to the menu of an engagement:

- **Export as Markdown:** a ZIP with everything below.
- **Export as one Markdown file:** the overview and all findings in one file, without screenshots and without the report.

![The two choices in the menu of an engagement](screenshots/menu.png)

**Once downloaded, Flawtrail no longer decides who can read it.** The file has no password, and later changes, such as a fix or a corrected finding, don't reach it. Keep it where only the right people can open it. Who exported what is in Flawtrail's audit log.

## What is in it

```
README.md                                 the engagement, its scope and team, and a table of findings
report.md                                 the text of the delivered report
findings/PT-26-014-F01.md                 one file for every finding
evidence/PT-26-014-F01-evidence-2.png     screenshots and files
```

Every finding starts with its properties as YAML front matter, so other tools can read them: number, title, severity, CVSS, CWE, status, affected targets, tags and dates. Requests, responses, tool output and plain text are in the finding itself.

Files are named after the number of the finding and not its title. Links, and the history in Git, then survive a new title.

## What is left out

- **Findings that aren't released.** The export only has what the owners can see too, and only what the person who exports may see. The plugin doesn't ask for access to drafts: that would also give it internal evidence and the unfinished report, for every engagement, and a downloaded file is the wrong place for them.
- **The report before it is delivered.** Tables, charts and pictures that Flawtrail draws in the PDF aren't in `report.md` either.
- **Some evidence in very large engagements.** There is room for about 900 findings with evidence. Beyond that the least severe go without, and `README.md` says how many.

## Settings

- **Include evidence.** On by default. Evidence can hold passwords and personal data. Turn it off if exports shouldn't.

## What it asks for

It reads engagements, released findings, evidence and the text of reports. It changes nothing and contacts nothing outside Flawtrail.
