# Moving here from SysReptor or Ghostwriter

Findings from finished projects and your library of finding templates can come
along, with their pictures. Your own Markdown files can too:
[Findings as Markdown files](MARKDOWN-FINDINGS.md) says how to write them.

Scan results and lists of addresses can go to the asset inventory:
[Files for the asset inventory](#files-for-the-asset-inventory).

| You have | It goes to | Which file |
|---|---|---|
| SysReptor project | An engagement | The export of the project, or of only its findings (`.tar.gz`) |
| SysReptor finding templates | The library | The export of the templates (`.tar.gz`) |
| Ghostwriter report | An engagement | The archive of the report (`.zip`), or its JSON |
| Ghostwriter finding library | The library | The export as CSV |

Flawtrail looks at what is in a file, not at its name, and says what it
recognised.

**Findings:** make the engagement first, open **Findings** and choose **New
finding → Import from files**. Everyone who can write findings there can do it.
They become drafts of whoever imports them and go through QA like any others.
Each one says where it came from: *Imported from SysReptor, Customer portal
2025*.

**Templates:** **Library → Finding templates → Import**. That takes the
permission to maintain the library. Testers can use the templates at once.

In both, you see everything before it is saved: which text went where, what a
renamed severity was read as, and what is left out. What is already here, going
by its title, is unticked. An import is all or nothing. The files are opened in
your browser, and only what you import is sent to the server.

Pictures in a finding open only for people who may open its engagement. Pictures
in a template belong to no engagement: everyone who is signed in and has the
address of one can open it. Leave out templates with a customer's screenshots.

## From SysReptor

Export from the list of projects, or of templates: select them and choose
export. The file can have several projects. You then pick one, since an
engagement is one project; choose the same file again for the next.

| In SysReptor | Here |
|---|---|
| Title, CVSS, severity, CWE, OWASP Top 10, affected components, references | The same. Without a severity it follows from the CVSS score. *n/a* and 0.0 are no score |
| Summary and description | Description |
| Impact, steps or proof of concept | Impact, steps to reproduce |
| Recommendation and short recommendation | Recommendation |
| **Every other field of your design** | In the description, under the name the design gives it |
| Pictures in the text | In the text, with their caption and width |
| Files linked in the text | Evidence |
| Retest status and notes | Text in the description. The status of the fix here isn't set by it |
| The order of the findings | The order of their numbers |

Templates come in once for each translation in a language that reports can have
here. When there is none, the main one is filed under English and says so. What a translation
leaves to the main language is filled in from there. SysReptor has no
categories: choose one for all of them, or sort them later under *Imported*.

Left out: the other sections of the report, notes, comments, members and who a
finding was assigned to, the design, and highlighting in code (the code stays).

## From Ghostwriter

**The archive of a report** has the evidence files next to the JSON, so prefer
it. The JSON alone has no pictures: Flawtrail lists which are missing, and **Add
them** takes them by hand. They are matched by their file names.

| In Ghostwriter | Here |
|---|---|
| Title, severity, CVSS, affected entities, references, tags | The same. The kind of finding becomes a tag, or the category of a template |
| Description, impact, replication steps, mitigation | Description, impact, steps to reproduce, recommendation |
| Host and network detection techniques | In the description, under their names |
| Finding guidance | Internal evidence, which only the team sees. In a template, below the description |
| **Extra fields** | In the description, under their names. One called `cwe` or `owasp` goes to its own place |
| Evidence in the text | Pictures with their caption. Text files as a block of code |
| Your own severities | By their name, or else by their place in your list. The preview says which became what |

**The finding library** is exported as CSV, by an administrator. Flawtrail asks for
the language, as the file doesn't say.

Texts there are HTML. They become ordinary text here: headings, lists, tables,
code, bold, italic and links to `http` and `https` addresses. Of any other link
only the words stay. Nothing else in the HTML is kept, and none of it is ever
shown as HTML.

Words that Ghostwriter fills in when it makes a report, such as
`{{.project_start}}`, stay as they are written, and the preview names them. Only
`{{.client}}` is filled in, when the file says who that was.

Left out: observations, evidence that no finding shows, and everything else in
the report. The preview names the first two.

## What doesn't come from either

Accounts, customers, who wrote what, earlier versions, deadlines and the status
of a fix. An import never makes these up: a finding that was fixed over there is
a draft here until somebody says otherwise. Report designs don't come along
either; [themes](THEMES.md) are made here.

## Limits

- 200 findings or 500 templates in one go. Untick the rest, import, and choose
  the file again: what is here by then is unticked for you.
- Pictures in the text up to 15 MB. As evidence, pictures (PNG, JPEG, GIF, WebP) and PDFs up to 25 MB,
  and [text files and network captures](AGENTS.md#files-as-evidence) up to 10 MB. With more than 240 of
  them, uploading waits now and then.
- 1 GB unpacked, 5000 files, 100 MB for a file and 50 MB for the JSON or CSV. One JSON or
  CSV can have 2000 findings. If there are more, export a part of them at a time.
- One text of a finding up to 300,000 characters. What is longer is cut, and the
  preview says where.

An archive with a password can't be opened: unpack it and choose the folder.
Flawtrail doesn't check pictures or files for malware, here or in other uploads.

## Files for the asset inventory

**Asset inventory → Add → Import a file** takes one or more files at a time. It
takes the permission to edit the inventory.

| You have | Which file |
|---|---|
| Nmap or RustScan | XML, from `-oX`. A scan that was stopped halfway is read as far as it goes |
| Masscan | XML or JSON, from `-oX` or `-oJ` |
| Naabu, httpx | JSON lines, from `-json` |
| ZMap | CSV or JSON |
| Nessus | `.nessus` (v2) |
| Nuclei | JSON lines or a JSON export |
| Burp Suite, OWASP ZAP, SARIF | The same files as for findings. Only the sites in them are read |
| A spreadsheet | CSV, with a heading for each column |
| A list | Text, with an address, network, range or domain on each line |
| Something of your own | [Flawtrail's own JSON or CSV](INVENTORY-FORMAT.md) |

Plugins can add more formats. Files can be packed with gzip.

1. Choose the customer, and the network that private addresses are in. The same
   address can be used in two offices, and those are two assets.
2. Choose the files. Flawtrail looks at what is in them and says which format it
   found. You can choose another one.
3. **Preview** says how many assets would be new, updated, unchanged, waiting or
   left out, and what would change on each. Nothing is written yet.
4. **Import** does it. More than 2,000 assets are read in the background, and you
   can leave the page. You find each import again under **Sources**.

The same file again changes nothing, and the page says when it was imported.

**Ports that are gone.** An Nmap file says which ports the scan looked at, so an
open port that isn't in it any more is marked as missing. Masscan, Naabu and ZMap
files only have what was open. Tick **I know which ports were looked at** and
write them down when you want the same from those.

**Approval.** Burp Suite, ZAP and SARIF files also name sites that a scan only
came by, so their new assets wait under **Review** unless you say otherwise. You
can tick **New assets wait for approval** for any file.

**Beside findings.** When you import a scan for an engagement, tick **Also add
hosts and services to the asset inventory**. The findings go to triage as usual,
and one of the two can fail without stopping the other. An administrator decides
under **Settings → Asset inventory** whether this is offered, and whether it is
ticked from the start. A key for engagements can't do it.

A file can be 256 MB, and 45 MB when it is packed, which the page does by itself.
It can have 200,000 assets. Flawtrail keeps it encrypted until it is imported,
and deletes it afterwards, also when something goes wrong. A file that nobody
imported is deleted after a day.
