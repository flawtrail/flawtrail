# First steps

You have installed Flawtrail and signed in as the first administrator. This is
the way from there to the first delivered report. It takes about half an hour, and
you can stop anywhere: everything is saved as you go.

Not installed yet? [Installing](OPERATIONS.md#install) takes three commands. If you
would rather look at something finished first, there is
[example data](DEMO.md).

## Give it your name

Under **Settings → Organisation and SLAs**:

- the name of your organisation, which goes on reports,
- the language of new reports, and the one Flawtrail itself is in. Each person can choose
  another for themselves, under **Settings → Your account**,
- how many days a finding of each severity may stay open. Every finding you deliver
  gets its deadline from here.

**Settings → Appearance** has the logo and the colour of the app. **Settings →
Report themes** has the look of the reports. Both can wait.

## Bring people in

**Settings → People → Add person.** What somebody can do follows from their role:

| Role | For |
|---|---|
| Admin | Whoever runs Flawtrail: people, sign-in, plugins and settings too |
| Security lead | Whoever plans tests, checks findings and delivers reports |
| Pentester | Your own testers |
| External consultant | Testers you hire. They see only the engagements they are on |
| System owner | Whoever is responsible for a system, and gets its findings fixed |
| Developer | Whoever fixes them, when an owner asks |
| Viewer | Whoever only reads delivered reports and the numbers |

Add the consultancy first, under **Settings → Consultancies**, if you have hired
one. Choose a first password for each person and tell them yourself: no invitation is
sent. Or leave it empty and let them sign in with Microsoft or another provider, see
**Settings → Sign-in**.

People who fix things together can be [a group](GROUPS.md), filled by hand or from Entra ID.

Turn on [email](OPERATIONS.md#email) too. People then hear about deadlines, retests and
reviews without having to look.

## Add the system

**Systems → New system.** A system is what you test: an app, an API, a network. The
important part is its **owners**. They get the findings once the report is
delivered. Outside the security team, the only others who see them are those an owner
asks to fix something, and a *Viewer*.

A system stays when the test is over. The next test of it shows what was found
before.

## Plan the test

**Engagements → New engagement.** Choose the systems, the testing window and who
tests. A checklist for the kind of test comes along if you pick one.

**On holiday, or at a conference?** Open the menu under your name, choose **Time away**,
and add the days, so that nobody books you. The search (Ctrl K) and your own profile have it
too. It is off at first: an administrator turns it on in the same place. Whoever chooses
who tests then sees those days in red, and the *Planning* plugin draws them on its time line.
It isn't for sick leave.

**Do people ask you for tests?** They can do that in Flawtrail instead of by email. You ask
back there, and plan it with one button. An administrator turns it on under **Settings →
Test requests**. [How it works](ASKING.md).

Then fill in the **Scope** tab: what is in, what is out, and the rules. Agents read
it too. Press **Start testing** when it begins.

## Write a finding

**New finding** in the engagement. Start blank, or from a template.

While you type the title, **Similar findings** shows the same problem in earlier
engagements, and how it ended there. **Reuse text** starts the new finding with the
description, impact and recommendation from then. You find it beside every finding too,
where it only fills what is still empty. It shows engagements that you may open, and no
others. If the text comes from another customer, read it for names first.

1. Set the severity, or let the CVSS calculator suggest it.
2. Say what is wrong, what it leads to, how to repeat it, and how to fix it.
3. Add evidence: paste a screenshot or an HTTP request, take a picture with your phone, or write what you saw as plain
   text. *Black out or mark up* removes a password from a picture for good, and crops it.

A request or response is changed where it stands: click in the text and type. One that
you paste loses its cookies and the headers that every browser sends, before it leaves
your browser. **Undo** brings it back, and a tick beside new evidence turns it off.

Others can write in the same finding at the same time.

**Something still missing?** Type `/todo` where it belongs, and a note if you like:
`[TODO: ask which version]`. A `TODO`, `TBD` or `FIXME` that you type yourself counts too, in
capitals. They are highlighted while you write and in drafts of the report. The list of findings
shows how many each finding has, and **With TODOs** shows only those. **Unfinished** beside the
finding lists them with the sections that are still empty: click one to go there. An
administrator chooses the words under **Settings → Organisation and SLAs**.

**Keep a log of what you run**, under **Journal → Activity log**. When the customer sees an
alert and asks whether it was you, **Was this us?** has the answer.
[How it works](ACTIVITY-LOG.md).

Need to ask somebody? Click the name of an owner, a tester or an agent, wherever it
stands, for their email address and phone number. **Open profile** shows what they work
on: their engagements, their systems and the findings open there.

Already have findings somewhere? **Triage → Import scan** reads Burp, Nessus, Nuclei,
ZAP and SARIF. The plugin [More scanners](../plugins/scanners/README.md) adds Nmap, OpenVAS,
Qualys and others, and CSV files from any tool. There is also
[Markdown](MARKDOWN-FINDINGS.md), and
[SysReptor and Ghostwriter](IMPORTING.md).

## Have it checked

**Send to QA** passes the finding to a reviewer. They approve it, or send it back with
a comment. Only a finding that is *Ready* goes into the report. If there are TODOs or empty
sections left, Flawtrail says so first, and you can send it anyway.

## Deliver the report

Open the **Report** tab. The findings are there already. Write the summary, and look at
the pages beside the text: they are what the PDF will be. Drag the divider between them
to give either more room, or hide the pages while you write. The first sections of a new
report start with a TODO that says what belongs there.

**Deliver report…** makes a version with a number. That version never changes again,
whatever happens to the findings. At the same moment the owners get the findings for
their systems, each with a deadline. If TODOs are left in the text, you see them before you
deliver: in the delivered report they are ordinary text, without the highlight.

**Download** gives you the report as a PDF to send, or as a Word file to go on writing
in. Word is a right of its own under **Settings → Roles**: customers and system owners
get the PDF only, until you give their role *Download reports as Word*. The Word file says the same as the PDF. What you change in it stays in that file:
Flawtrail doesn't read it back. To change the numbers in its table of contents after
that, right-click the table in Word and choose **Update field**.

### A letter the customer can show to others

Customers of your customer often ask whether there was a pentest, and the report isn't
for them. The customer letter is one page that says what was tested, when, and how many
findings of each severity were fixed. It has no titles, addresses or other details of a
finding. It says how things stand on the day you make it, so make a new one after a
retest.

It is off until you turn it on under **Settings → Organisation and SLAs**. Then **⋯ → Customer
letter…** in the report has it, as soon as a version is delivered, for whoever may
deliver the report. You choose who it is addressed to, whether it has the numbers, and
what to add. It looks like the theme of the report, and comes as PDF or Word.

### A password on the PDF

A PDF is easily sent on, or sent to the wrong address. Under **Settings → Organisation and
SLAs** you choose for everybody:

| | |
|---|---|
| **Never** | PDFs open without a password. |
| **Per engagement** | Whoever leads it turns it on under the engagement's **Settings**. This is how it starts. |
| **Always** | Every PDF has one, and nobody can turn it off for an engagement. |

Each engagement has one password. It is made for you: four groups of four letters and digits,
such as `k7mq-3xwp-h9dt-v2ra`, without those that look alike. You can write your own too, of at
least 14 characters. Everybody who can open the report can look it up beside the download, and the
audit log says who did. Send it another way than the file.

It is put on when somebody downloads: on the report as it stands, on delivered versions, on
the customer letter, and on PDFs that plugins make. So a new password counts for older versions too,
from the next download. Files that somebody has already keep the old one.

The file is encrypted with AES-256, as in PDF 2.0. Current versions of Acrobat, Chrome, Edge and
Firefox open it. An old program can say that the right password is wrong.

**Without a password:** Word files, what somebody prints or saves from the print view, and PDFs that
were added as evidence. The setting names the roles that can download Word files.

### A report by link

For somebody without an account, such as an auditor or the customer's management. Turn it on
under **Settings → Organisation and SLAs**, where you also choose the longest time a link works: 90
days at most.

Open **Delivered versions** in the report and press **Share by link**. Write who it is for, choose
the last day, and copy the address and its password. You see them only this once. Send the password
another way than the address, by phone or text message.

They get a page with your organisation's name and look. It asks for the password, gives them the PDF
of that version, and shows nothing else: no names, no findings, no other versions. If your PDFs
have a password, they need that one as well.

The same place lists the links to a version, who created them, when they expire and how often the
report was downloaded. **Revoke** stops one at once. You get an email the first time a link of yours
is used, if email is on. A link also stops working:

- while the report is taken back to be worked on, until it is delivered again;
- when the account of whoever made it is turned off;
- while links are turned off for the organisation;
- when the engagement is deleted or [locked](OLD-ENGAGEMENTS.md).

Wrong passwords are counted, and stop the link for a while. Links aren't in backups.

## Until it is fixed

The owner opens the finding, assigns who fixes it (people, a group, or both), and presses **Request a retest** when it
is done. Under **Retests** a tester sees what is waiting, tries again, and records what
happened. If it holds, the finding is resolved. If not, it is open again, and the
owner sees why.

An owner who can't fix something can **accept the risk**, with a reason and an expiry
date. After that date the finding is open again.

Years later all of this is still a description of how to get in. Old engagements can
be [locked with a passphrase, or lose their evidence after a time](OLD-ENGAGEMENTS.md).

## Make the home page yours

Home starts with what fits your role. **Edit**, in the corner of the greeting, lets you
change it: add widgets, take some away, and drag them to where you want them. The arrows
on each one do the same without dragging, and so do the arrow keys. In the wide column a
widget can be half as wide, so that two stand beside each other.

You are only offered what you may see, and nobody else's page changes. **Reset to default**
brings back the page you started with.

Under **Asset inventory** are the assets that changed last, new ones, how many are exposed to the internet,
certificates that expire, and suggestions to review. If you see whole inventories, *Recently changed assets* is there from
the start. [More about them](INVENTORY.md#on-the-home-page).

[Plugins](PLUGINS.md) can bring widgets of their own. They are at the end of the list, under
**From plugins**: *Needs planning* comes with the planner, for example.

## Next

- [Back it up](OPERATIONS.md#back-up). Do this before the first real test.
- [Let an AI agent submit findings](AGENTS.md)
- [Install a plugin](PLUGINS.md), for example for Jira or Slack
- [Choose or make a report theme](THEMES.md)
