# Report themes: browse, add and share

A report theme decides how reports look: cover, colours, fonts, tables, header
and footer. You need the right to manage themes for everything on this page.

## Add a theme

**Settings → Report themes → Browse** shows each theme on real pages. Open one
to see a whole sample report, who made it, its licence, and how far it is
trusted:

| Trust | Means |
|---|---|
| Official | Made by the people behind Flawtrail |
| Reviewed | Made by someone else. This exact version was looked through |
| Not reviewed | Listed so it can be found. Nobody has looked at it |

**Add** on a card, or **Add to your themes** in the theme, puts your organisation's name and logo where the maker's
were. Other words about the maker, such as an address, are left empty, and
drawn pictures stay until you choose your own. The designer lists what is left
for you to fill in.

The theme is yours from then on. What you change stays in your Flawtrail.

The themes **made by Flawtrail** are there too, and under **New theme → Start from**. A new
Flawtrail has a copy of each. They have versions like any other theme, and a theme that you
started from one gets its updates.

An update of Flawtrail can bring new themes, but adds none to yours by itself. **Your themes** names
those that you don't have yet, with **Add all**, and **Browse** shows how many there are. One that you
archived isn't named again; its card has **Restore**.

A theme only decides how pages look. It can't run code, read findings that
aren't in the report, or contact anything ([why](THEME-CODE.md#what-theme-code-cant-do)).
Its own components stay in the theme. If it uses some from its maker's library, they are added to
yours. One of yours with the same name is never replaced: the theme's gets another name.

## Make one from your Word template or a PDF

An AI agent can make a theme that looks like the reports you have today. With
[the plugin for Claude Code](AGENTS.md#with-the-plugin-for-claude-code), give it your Word template,
or a PDF of a report, and ask for a Flawtrail theme. It reads the page, fonts, colours, headings,
header, footer, cover and tables from the file, and gives you a theme to add with **Import**. The
skill `make-theme` in the same plugin makes and changes themes from a description.

The Word template gives the best result. A PDF of an old report has a customer's findings in it, and
the agent has to look at some of its pages, so use one with made-up data if you can.

Fonts that came with Word or Windows may not be put in a theme. You choose what stands in for them.

## Let an agent or a script write in it

An agent, a script or [the command line](COMMAND-LINE.md#report-themes) can write a theme or change one, when somebody who
manages themes gave its key *Make and edit report themes*. It writes the draft. The theme then says who changed it, with
**View changes** and **Undo**, and reports get it when you press **Publish**.
[What an agent can and can't do](AGENTS.md#when-it-makes-report-themes).

## Components and section types

A theme can bring components of its own. They are in the `{{` menu of a report with that theme and of its
findings, under the theme's name. A component of Flawtrail that the theme draws in its own way is there once, as
always. Templates and snippets are written for every report, so they don't offer the ones of a theme.

Another theme may not have them. Then the settings of the engagement say how many places use such a component
before you save the new theme, the text shows a note in its place, and the check before you deliver
lists them. Your text stays as it is: with a theme that has the component, it is drawn again. A version that
is delivered keeps the theme it was delivered with.

**Section type** in the menu of a section says what it is: executive summary, introduction, scope, method, findings,
recommendations, conclusion or appendix. A theme can draw a section by it, whatever its title is and in whichever
language. Several sections can have the same type, and most need none.

## Choose colours that can be read

Click a colour in the designer to change it. You can also paste one, as `#5b3fd6`,
`rgb(91 63 214)` or `hsl(251 65% 54%)`. The picker offers the colours of the theme and the
last few you used, and goes back to the one from before with one click.

Under the colour it says how well text can be read: against the page for text, against
the header text for the header of a table, and so on. A contrast of 4.5 is enough for
text, and 3 for large text such as headings. For a colour that is used in many places it says
whether white or black text reads best on it.

## Ask for more on each finding

A theme can ask for facts that its kind of report needs: the floor in a test of a
building, the department in a phishing test. Open the theme in the designer and choose
**Fields on findings**. A field is text, a number, a date, a choice, yes or no, or a link.

- Testers see the fields beside the severity and the other facts, in every engagement whose
  report has the theme. A [published](THEME-CODE.md#drafts-publishing-and-mistakes) change
  shows at once.
- The report prints what is filled in, as PDF and as Word. What is empty is left out.
- A finding can't go to QA before a **required** field is filled in. If findings passed QA
  before the theme asked, you are told when you deliver the report.
- [AI agents](AGENTS.md) are told which fields there are, and fill in what they know.

Your organisation's own fields, under **Library → Fields**, are on every finding whatever the
theme is, and stay out of the report. A theme that asks for one of them prints it too:
**Add field** lists them. If a theme you add asks for something you already have, by the same
key, yours is used.

When an engagement changes theme, nothing that was filled in is lost. It is there again if you
change back.

## New versions

When there is a new version, the theme gets an **Update to 1.1.0** button. If several themes have
one, **See what's new** above them takes all of them, or those you tick. New versions come
from the signed list, and those of Flawtrail's own themes also with a new Flawtrail, so you
get them without internet too.

1. **You say yes.** You see what is new, and what of yours stays: everything you changed, your
   name and your logos. The rest becomes as in the new version.
2. **It goes into the draft.** No report looks different yet, and you can undo it.
3. **You see what changes on your pages.** *View changes* shows a report before and after,
   page beside page, with the pages that look different marked. Choose one of your own reports,
   or the sample report. It works for changes you made yourself too.
4. **You publish.** Before you do, you see which reports being worked on will change, and untick
   those that should stay as they are.

Nothing updates automatically, and a delivered report never changes: it keeps the theme version
it was delivered with. If a version is withdrawn, for example because its font may not be passed
on, the theme says so and keeps working. If a version needs a newer Flawtrail, the theme says
which.

### Keep a report on the version it has

A report that is nearly done doesn't have to change with its theme. Untick it when you publish the
theme, or turn on **Don't update the theme** in the engagement's **Settings**. The preview, the PDF, the Word file, the customer letter, the
labels and the fields on findings then stay as in that version, and the report is delivered with
it. The preview says which version it is. Turn it off, and the report has the newest again. An
engagement that gets another theme starts with the newest version of that one.

Whoever can change the engagement can do this. The versions of a theme, under **⋯ → Versions**,
say how many engagements stay on each.

### Themes you had before they had versions

Up to 0.1.0-beta.11, the themes that came with Flawtrail didn't say which version they were.
When you update, Flawtrail recognises the ones it made and notes which version they started from.
Nothing else changes: no new version, and every report looks as it did. What you changed since
counts as yours, and stays when you take an update.

It only does this when it is certain. A theme it doesn't recognise is left as it is and gets no
updates. Start a new theme from the built-in one if you want them.

## Share a theme

1. Choose **Share this theme** in the theme's menu.
2. Fill in its name, who made it and its licence. Say for each uploaded font
   which licence lets others use it, and tick the pictures everyone may have.
   Fonts you don't choose are left out, and a drawn picture takes the place of
   pictures you don't tick.
3. Look at the result. Your company's name, logo, addresses and texts are
   replaced by those of Fjellvakt Security, which doesn't exist. The side shows
   what was replaced, and what in the theme's code you have to look at yourself.
4. Save the file, and add it to the `themes` folder of the public list in a pull
   request. Someone checks it before it is listed.

Nothing is sent anywhere until you do that. You can also give the file to
someone directly: they add it with **Import**.

**Export** is something else. It keeps everything as it is, your logo and name
too, and is meant for backups and for moving a theme between your own servers.

When you import a theme that you already have, you can choose **Update** instead of adding it once
more. The file then becomes the theme's draft, and you see at once which pages change. Reports use it
when you press **Publish**. A theme made to be shared only brings along what is new in it, and
what you changed yourself stays.

## In a Word file

A report downloaded as Word uses the theme too: page size and margins, colours, logo,
cover, numbering, header and footer. They are Word styles, so changing *Heading 1* in
Word changes every one of them. Some things are different from the PDF:

- **Fonts** are named, not put in the file. Somebody without the font sees a similar
  one, and pages can then break in other places.
- **Your own components and [themes as code](THEME-CODE.md)** keep their text, tables
  and pictures, but not the look their CSS gives them.
- **Charts** are Word charts. Their numbers can be changed there.

## For operators

Themes from others are on [the same signed list as plugins](PLUGINS.md#the-signed-list),
which is on from the start. That page also says how to turn it off, and how to run a list
of your own. Without one, Browse shows the themes that come with Flawtrail, and new versions
of those come when you update Flawtrail.

Check files before you list them:

```sh
pnpm theme:check my-theme-1.0.0.report-theme.json
```

`flawtrail-theme check --visual` does the same and [looks at the pages](THEME-KIT.md#before-you-call-it-done) as well.
