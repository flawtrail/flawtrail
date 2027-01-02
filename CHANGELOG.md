# Changelog

What changes for people who use or run Flawtrail. Versions follow
[semantic versioning](https://semver.org); until 1.0, a new minor version can
need something from you, and says so here.

## Unreleased

- **Asset inventory** is new in the menu: the addresses, hosts, domains, applications, devices and networks of each customer
  and of your own organisation, with their ports, owners, tags and history. Every value says who said it and when. It works without
  any engagement, and what may be tested is still the scope. [The guide](docs/INVENTORY.md).
  - **It fills up from what you already have:** files from Nmap, Masscan, Nessus and other scanners, a list or a
    spreadsheet, agents, the API, and what somebody writes in. You see what a file would change before anything does.
  - **You find things among hundreds of thousands of addresses** with filters for ports, software, owners, providers, findings
    and more, chosen from a list or written in the search: `port:443 software:nginx -tag:PCI`.
  - **You decide what each source may do** by itself. The rest waits under *Review*. What a person has set isn't overwritten.
  - **The home page has widgets for it:** assets that changed last, new ones, what is exposed to the internet, certificates that
    expire, and suggestions to review.
  - **Findings are linked to the assets they are about**, and **Enrich from inventory** in an engagement's scope brings what is known about its
    targets. The engagement keeps what it took until somebody accepts something newer.
  - **Sort the list by any of its columns**, also by open ports, operating system or country, or with those that have a screenshot first.
  - **Take it with you** as CSV, JSON or a list of targets for Nmap and other tools: one asset, those you ticked, or everything a
    filter finds.
  - **Ask which assets a new vulnerability affects.** Paste the advisory or write the software and its versions, and you see which
    assets have it. With AI switched on, it reads the advisory for you, and you can search in plain words.
  - **Fields of your own, screenshots with parts blacked out, and as much history as you want to keep**, all of it under Settings → Asset inventory.
- **Observations** on assets show discrepancies, their sources, review status and history. Plugins can report
  comparisons. Agents can list them for one customer or asset through MCP.
- **NetBox** maps tenants to customers and imports assets and dependencies from hosted or self-hosted instances.
  It shows changes between syncs and compares declared services with observed ports. It only reads from NetBox.
- *ServiceNow CMDB* brings assets and who owns them from your register, and *Censys* and *Shodan*
  say what they know about public addresses. They ask only about addresses of the customers an administrator chose.
- **What takes up space** stands first under Settings → Status: evidence, the inventory, backups, reports and the rest in one bar, how
  full the disk is, and which settings give some of it back. Backups are counted from the next one on.
- The audit log says who downloaded a piece of evidence, a screenshot of an asset or a file that a plugin made, and which agent or
  API key fetched evidence or a report.
- The filters above lists can be searched when they have many choices.
- A plugin's button in a menu has the plugin's own icon.
- When you make a report theme and a change removes what you had selected with **Inspect**, the preview keeps saying so after more
  changes, and selects it again when you take the change back.

**After the update:** administrators, security leads and pentesters see the inventory, and so does a role of your own that opens every
engagement and writes findings. Consultants, system owners and people at customers don't until you
[give it to their role](docs/INVENTORY.md#who-sees-it), and neither do the API keys you have.

## 0.1.3

- On a phone or a tablet, **Take a picture** opens the camera where you add evidence: for a door that was open, a label on a
  switch, or a note on a screen. The place and time that the camera writes into a photo don't get into the PDF or the Word file.
- More fits on a phone. You change a finding's severity where you read it, and **Details** takes you to the rest. Targets in the
  scope are text until you press one, the search shows whole titles, and the triage list, the list of engagements and the top of
  a finding take less room.
- A message on a phone stands above the panel that opens from below, so it no longer covers what you just did.
- The spelling check knows the names of the customer, the systems and the people of an engagement.
- The colour picker keeps its size while you drag, also when it warns about the contrast.
- When you make a report theme, **Inspect** says where something on a page comes from. Press a chart, a table or a heading in the
  preview, and you see its line in the theme, its size on paper, the CSS and the data it got, and why it is on that page: what
  it needed, what was left, and which rule decided. It is in `flawtrail-theme dev` and in the VS Code extension, where the line is marked in
  the code. [The guide](docs/THEME-KIT.md#inspect-a-page).
- An agent such as Claude Code or Codex can see what you have selected there, find out why a page breaks where it does, and
  compare the pages before and after a change. [How to connect it](docs/THEME-KIT.md#with-an-agent).
- With high contrast switched on in Windows, you see which tab and which button is chosen.

## 0.1.2

- When a new version fixes a security vulnerability, administrators get an email about it too, if email is set up. Your own
  installation sends it, once for each such version, and everybody can turn it off under Settings → Notifications.

## 0.1.1

- [A public demo](docs/OPERATIONS.md#a-public-demo) is emptied and filled again every half hour, no longer once a night, so
  what strangers write there doesn't stay long. Visitors see at the top when that is, and whoever is in the middle of
  something is told that it has happened. `DEMO_RESET_EVERY` sets another number of minutes, `demo.resetEvery` in the Helm
  chart. They replace `DEMO_RESET_AT` and `demo.resetAt`.

## 0.1.0

The first version that isn't a trial. Flawtrail keeps the scope, the findings and the evidence of a pentest, makes the
report out of them as PDF or Word, and follows each finding until somebody has tested the fix. Pentesters, consultants,
AI agents and system owners work on the same findings. [The website](https://flawtrail.com/features) shows what it does.

**To install it**, follow the guide for [Docker](docs/OPERATIONS.md) or [Kubernetes](docs/KUBERNETES.md), then take the
[first steps](docs/FIRST-STEPS.md). To look around first, there is [a demo](https://demo.flawtrail.com).

**Good to know before you use it for real work:** few people have used it yet, and no outside firm has tested its security.
Keep [backups](docs/OPERATIONS.md#back-up), and [tell us](https://github.com/flawtrail/flawtrail/issues/new/choose) what doesn't work.

## 0.1.0-beta.19

- A report theme can draw any built-in component in its own way, such as the severity summary as a ring, and bring components
  of its own. Templates have helpers for drawing and can ask what a built-in component works out, and a theme can have
  a template that is only for Word. [Themes as code](docs/THEME-CODE.md#components) has examples to start from.
- The designer of a report theme has **Components**, beside Settings and Code: components that only this theme has, and
  built-in ones that it draws in its own way. Each starts from something that works and shows how it looks as you
  type, next to the built-in one if you like. Code shows the same files as the theme's folder. The assistant can write
  all of them, and lists the files it wants to change before you accept.
- **Download draft as PDF** and **Download draft as Word** in a theme's menu show what a theme makes before you publish it.
- Importing the file of a theme that you already have can update that theme instead of adding it once more. It
  becomes the draft, and you see which pages change.
- You can make a report theme on your own computer, without Flawtrail. `flawtrail-theme` shows it on real pages that follow
  every change you save, with made-up reports of 0 to 200 findings, and makes the PDF and the Word file. It finds text that is
  cut off or hard to read, missing fonts and pictures, empty pages and wrong page numbers, and says in which file and on
  which line. `npm install -g @flawtrail/theme-kit` gets it. [The guide](docs/THEME-KIT.md).
- There is an extension for VS Code that does the same beside the code: the pages follow what you save, problems are on
  their line, and components, properties and fields are completed as you type. It is
  [Flawtrail Report Themes](https://marketplace.visualstudio.com/items?itemName=Flawtrail.flawtrail-themes) on the Marketplace.
- The component *Chart* has a gauge: one value on half a ring, from zero to a number you choose. In Word it is a chart whose
  numbers can be changed, like the others.
- A very long word in the title of a report makes the title on the cover smaller, instead of being cut in the middle. That goes
  for every theme, also your own. A title that fits looks as it did.
- A `<figure>` in a component or theme keeps everything in it in a Word file. Only the picture and its caption came along.
- A finding whose text shows the finding itself no longer stops the report from being made. It is named there instead.
- **Library → Components** shows a component beside the list as you choose it, without opening its designer: in any of your
  themes, with 0, 5, 50 or 200 findings, and with other properties. *From themes* lists what your themes bring along, and
  shows a component that a theme replaces next to the built-in one. Any of them can be copied to your organisation.
- A section of a report says what it is: *Executive summary*, *Scope*, *Method* and so on, under **Section type** in its menu.
  A theme can draw it by that, and agents and AI find it by that, whatever you call it and in whichever language. New reports
  have it from the start, and so do sections that still have the title that Flawtrail gave them.
- The components of a report's theme are in the `{{` menu of the report and its findings, under the theme's name. When a theme
  doesn't have one that is in the text, it says so there, in the check before you deliver, and in the engagement's settings
  before you save another theme. Nothing is taken out of what you wrote.
- The menus that `/` and `{{` open, and a menu inside a menu, stay on the screen of a phone.
- AI agents, API keys and connected apps can make and edit report themes, when somebody who manages themes ticks *Make and
  edit report themes* for them. It is off everywhere until then. What they write is a draft: the theme says who changed it, with
  *View changes* and *Undo*, and no report changes before a person presses *Publish*. There are tools for it over MCP, calls
  under `/api/v1/themes`, and `flawtrail theme` on the command line. An agent can also look at the pages that its draft makes.
- Flawtrail is easier to use with a keyboard, a screen reader, large text or a narrow window. Every page is tested against
  WCAG 2.2 at level AA, as far as a program can tell, in light and dark, on a computer and on a phone. Nobody has tried it
  with a real screen reader yet. Does something not work for you? [Tell us](https://github.com/flawtrail/flawtrail/issues).
- Fields, switches and filters have clearer edges, and the chosen part of a filter has a line under it.
- What could only be dragged also has a button or a key: pictures in texts, the width of columns, and the width of the preview.
- Shortcuts of a single letter, such as J for the next in a list, can be turned off in the list of shortcuts and under
  Settings → Display.
- You are told before you are signed out: two minutes before, when you haven't done anything for a while, with a button to
  stay signed in, and five minutes before the longest time that a session can last.
- New report themes are easy to add. Each card under Settings → Report themes → Browse has an *Add* button, for the themes
  that come with Flawtrail too, and *Your themes* names those that an update brought and you haven't added. Until now, the
  only way was to open the theme and start one of your own from it.
- A theme that you add, rename, publish, archive or make the default shows at once wherever a theme is chosen: beside the
  preview of a component, in *New engagement*, and in the settings of engagements and customers. They kept an old list
  until the page was loaded again.
- A theme that you made from another says *Based on Perimeter*, not *From Flawtrail*.
- The example component *Findings by system* keeps its headings on one line. It broke *Critical* and *Total* in two.
- Moving uploads between a folder and S3 reports no error for a picture that was deleted in the meantime.
- Reports in Norwegian say *Konfidensielt*, *Utkast* and *UTKAST* where they said *Confidential*, *Draft* and *DRAFT*. The
  names of classifications and the watermark follow the language of the report, until you change them in the theme.
- A new report starts with headings and guidance in its own language. A Norwegian one started in English. Reports that
  you have already keep their headings.

## 0.1.0-beta.18

Long reports are fast, a bug bounty programme brings its own scope, and many small things from everyday work are put
right, on the phone too.

**Nothing has to be done when you update.** The new scope comes with *Bug bounty* 1.6.0: update it under Settings →
Plugins. It asks for one more permission, to write the scope of an engagement.

- A long report opens at once: the first pages show while the rest is laid out, and writing makes only the pages again
  that changed. With fifty pages or more, the page stood still for a moment when it opened and with every pause in writing.
- The plugin *Bug bounty* brings the scope of a programme into its engagement and keeps it up to date. When a programme
  takes something out of scope, *To do* and the activity of the engagement say so. Targets that you wrote yourself stay
  as they are. Other plugins can do the same with `engagements.syncScope`.
- Checklists can be added to an engagement again. Its two *Add checklist* buttons opened each other's menu, and
  the menus closed before a choice counted.
- When the server or the connection fails for a moment, every page says what it couldn't load, with *Try again*. Before,
  many said that there was nothing there, such as *You're up to date* or *Everything is running*, or turned blank.
- A page that is open stays as it is when it can't be loaded again after a change, and says so. An engagement turned blank.
  The report does the same when the computer has slept, and its comments say when they couldn't be loaded.
- *Add evidence* adds a request and response with one tap on a phone or tablet. The button moved away under the finger, so
  it took two, and the evidence was missing for whoever left after the first.
- The skill for pentests makes a plan first, says of everything it looked at whether it was found, ruled out or is still
  open, and tries to prove a finding wrong before it submits it. A new skill does the same with the command `flawtrail`,
  so that the activity log keeps itself. The guide says how to use them in Codex, Cursor and Gemini CLI.
- An agent that submits a finding and has logged nothing in the activity log for a day is reminded of it, and the skills
  for Claude Code say more clearly what belongs there. The guide has a prompt for other agents.
- The tab *Findings* and the overview of an engagement count a new finding at once. They said that there were none until
  the page was loaded again.
- The numbers in the menu are right as soon as you record a retest, or send a finding to QA or approve it. Before, they
  changed when you went to another page.
- The text of a finding template can be read in the dark. It was nearly black on black.
- Notes, leads and the activity log are equally wide, so nothing jumps when you change between them.
- *Accept* on the page of a new finding has a check mark, as in triage. It had the icon for taking something back.
- *Deliver report* waits until its checks have answered, and says when one of them failed. Before, a check that failed
  looked the same as one that had found nothing.
- A dialog that opens from a side panel lies on top of it. *New API key* had its *Create* button behind the panel.
- On a small laptop, the page preview of a report stays when you select a component. What you can set on it is above the
  pages. Before, a panel took their place and stayed there, with *Nothing selected*.
- On a phone, a system owner and whoever fixes a finding see its status, its due date and *Request a retest* before the
  description, not after it.
- After a delivery, the list of versions says how many findings have no system, so that no system owner sees them, and leads
  to them. The message counted them as released to the system owners.
- The bar with *Save changes* no longer lets the text behind it show through.
- A message on a phone lies above the buttons of a dialog. It covered them, such as *Create API key* after a wrong
  password.
- Screen readers read messages out while a dialog is open. They were silent then.
- The page of a finding with empty fields no longer moves right after it opens, when a tap on a phone could miss.
- On a phone, the findings of a system owner in an engagement have room for their titles. They were one word wide.
- People who only read, and people who have no systems yet, get texts that fit them: *Findings* instead of *Your findings*,
  and why a list is empty instead of advice that they can't follow.
- The activity of an engagement and on the home page says *created a finding* for one that was deleted later, instead of
  *created finding the engagement*.
- *Resolve* is only offered on comments to people who can resolve them. Colleagues who can read an engagement but aren't on
  its team were told *You can't resolve this thread*.
- A message comes up above *Save scope* and *Save changes* at the bottom of a page. *Your scope changes aren't saved* lay on
  the button that saves them. The text of a longer message no longer shows below the one in front of it.
- A very long word in a name no longer runs out of a dialog, a message, a list of checkboxes or the checklists on a phone.
- When the list of checklists can't be loaded, its menu says so. It said that the library was empty.
- *New engagement* says when it couldn't load the systems, checklists or consultancies to choose from.
- A link to something that somebody deleted a moment ago says so. It led to a blank page.
- A finding template that ends with a list no longer says *Unsaved changes* as soon as you open it.
- The buttons for a first finding in an empty engagement fit on a phone, and so does a system with a very long word in the
  title of an engagement.
- The activity log also sees a password in JSON when its quotes are written as `\"`, and no longer takes `[removed]` for
  a secret.
- A form of a plugin says which choice, number or date is missing. It did nothing when you pressed the button, such as
  *Save* for the programme of an engagement.
- A very long word in the title of an engagement wraps on the cover of a report. In most themes it ran out of the page.
- A tall row in a table no longer loses text in a report when the page ends in the middle of it.
- When a theme has a page of its own with a section of the report, the contents have its page number. It was empty.
- *Retests* has room for the title of a finding on a phone. The due date took a third of the card.
- The activity log shows the whole name of an agent, such as *Shop agent, for Ragna Lie*. It was cut off in a wide window too.

## 0.1.0-beta.17

Flawtrail moves to Prisma 8, the newest version of the library that it asks the database with, and a number of small
things are put right.

**Nothing has to be done when you update, unless you run a database server of your own: Flawtrail needs PostgreSQL 15
or newer now.** On an older one the update stops before it changes anything, and says so. The Compose file of a release
brings PostgreSQL 19.

- Insights opens faster when there are many findings.
- A search for `%` or `_` finds those characters, instead of everything.
- A checklist shows a status that you set with the keys 1 to 5 right away, not only when you move on.
- The activity log shows an end time right away. Secrets that you remove from an entry are gone from the screen too,
  not only from the database.
- When somebody adds a ticket to a finding, the activity on the home page and the engagement no longer says that they
  changed its status.
- Changing what the role of AI agents may do works again. It ended in an error.
- The home page also shows what happened without a person, such as an accepted risk that expired or a report that
  somebody opened by link.
- Moving a system or an engagement to another customer now also names your colleagues who would lose access to it, so
  that you can sort that out first.
- Somebody whose account moves to a customer leaves the groups of your own organisation.

## 0.1.0-beta.16

Vulnerability reports from your own page come into Flawtrail, and you reply from here.

Nothing has to be done when you update.

### Vulnerability reports from anyone

- **The new plugin Letterbox** connects Flawtrail to [your own page for vulnerability reports](docs/VDP.md).
  New reports arrive in the inbox with their files, decrypted. Reply, change the status and the severity, write
  internal notes, and see which of the dates you promised are close. The page is edited in Flawtrail too, with a preview.
  The page is version 0.1, and nobody outside the project has reviewed its encryption yet.
- Agents can read the reports that became findings they work on, and suggest replies. A person sends them.

### Plugins

- **Plugins can have keys.** Flawtrail makes and keeps them, and the plugin never sees the private ones. Under the
  settings of the plugin you save a copy, use a saved one, or create a new encryption key. The audit log says who did.
- For people who write plugins: files and other bytes, encryption and signatures, evidence with files in the inbox,
  tabs and records with an address of their own, and accepting a report from a screen.
  [The guide](docs/PLUGIN-DEVELOPMENT.md#files-and-bytes) has all of it.
- A plugin can take findings out of triage only when somebody presses a button, or by its own schedule. Its panels,
  widgets, checks and reviews can't any more, because those run when somebody opens a page. No official plugin did that.

## 0.1.0-beta.15

Agents can correct what they submitted, read evidence and write the report, TODOs are part of Flawtrail, and
the words in the app are the usual ones.

Nothing has to be done when you update, unless a script of yours creates API keys for agents: see the last
point under *Agents and API keys*. An API key you have doesn't get the new permission *Edit the report* by itself.
Findings with large screenshots get lighter copies, which take some room beside your uploads, usually less
than half of what the originals do.

### Agents and API keys

- **You can create an API key without an agent**, for your own scripts, under *Your account* or *Settings →
  Agents and API keys*. It works as you with the REST API, and never has more access than you do. Administrators
  see everybody's keys and can revoke them. [How it works](docs/AGENTS.md#create-an-api-key-of-your-own).
- **An API key of an agent can open all engagements**: every one its owner can write in, including new ones,
  without adding the agent to each team. Or select the engagements, as before.
- Everybody who writes findings can create API keys, if you let everybody connect apps. It is the same
  setting. It is off unless you turned it on, and people who manage agents always can.
- A new password, or being signed out everywhere, revokes the API keys of that person, as it disconnects their apps.
- The words on these pages say what things do: *Owner*, *Permissions*, *Engagements*, *Expires*.
- The API keys you have keep working. A script that creates them with `POST /api/agents/{id}/tokens` has to
  send `all` in place of `everywhere`: `true` for all engagements of the owner, or `false` with `engagementIds`.

### Settings

- **Every page in Settings uses the whole width**, with the title of each part beside its fields on a wide
  screen, and *Save changes* in the same place on every form.
- Switches look right with compact spacing and with larger text.

### Writing

- **TODOs are highlighted.** Type `/todo`, or just TODO, TBD or FIXME, in a finding or a report. The list
  of findings shows how many are left and can show only those, *Unfinished* beside a finding lists them with
  the empty sections, and Flawtrail reminds you before QA and before you deliver. New reports start with
  TODOs where the summary and the approach belong. Choose the words under *Settings → Organisation and SLAs*.

### Evidence

- **Text files and network captures can be evidence**, up to 10 MB: .txt, .html, .py, .sh, .har, .log, .json, .pcap
  and others. Drop, paste or upload them, take them along in an import, or let an agent send them. The app shows
  text files as plain text and never opens them as what they are. Reports name the file and its size, now also for PDFs.
  [Which files](docs/AGENTS.md#files-as-evidence).
- The activity on a finding says which evidence was removed.

### Journal

- **Leads**: write down what is worth a look and isn't a finding yet. The Journal has them under *Leads*, and the tab
  says how many are open. Create a finding from one, or mark it as done and say what came of it. They are never in a report.
- **An import that finds nothing new leaves nothing behind**, and says so. Entries of earlier imports that brought
  nothing can be removed by everybody who writes in the engagement.

### AI agents

- **Agents can correct a finding they submitted**, as long as it waits in triage, with `update_finding`:
  title, texts, rating and what is affected. Every key and connected app that submits findings can do it,
  and nothing has to be connected again. The same goes for reports that wait in the inbox.
- **They can also fill in findings that came without a text**, such as those the plugin Bug bounty brings in
  from a platform. They write only where nobody has written yet, and can add to what is affected.
- **Agents can write the report**, with the new permission *Edit the report*: the executive summary, any other
  section, or a new one. The text arrives while you have the report open, and tables and components stay. With it
  they can also change what others wrote in a finding, until it goes to review. It is off until you tick it,
  also for the keys and apps you have. [How it works](docs/AGENTS.md#when-it-writes-the-report).
- **Nobody delivers what an agent wrote without knowing.** *Deliver* lists the sections that an agent changed and
  nobody has marked as read.
- **You see what an agent changed**, with *View changes* and the earlier text to restore. If it changes a
  finding after you opened it, accepting, dismissing or merging does nothing until you have read what is new.
- **What agents write is Markdown**: lists, steps, code, tables and links look right in the finding. Names such
  as `__init__.py` no longer come back with backslashes, in what agents read or in what goes to HackerOne.
- Agents can add affected addresses to any finding until it goes to review, not only to their own.
- **Agents can read evidence**: with `read_evidence` they get requests, responses and texts, a part at a time, the
  content of text files, and pictures.
- **Agents can correct and remove evidence they added themselves**, until the finding is in review.
- **Agents can ask what changed since they last looked**, with `list_changes`: comments, changed findings, answers from
  triage with the reason, and what people decided about their requests.
- **Agents can keep leads** with `add_lead`, `list_leads` and `update_lead`. All of this works over MCP and REST.
- A file that an agent sends has its name in the address now: `PUT /api/uploads/<name>`. The command it gets does that by
  itself, and pictures and PDFs still come in without a name.
- **Agents can withdraw what they asked for.** With `cancel_request`, over MCP and REST, an agent withdraws
  a request that is still pending, and can say why. You see it under *Closed*.
- **Agents can ask for more than one thing about the same finding** with `keep_earlier`, and always hear
  what else of theirs waits. Without it, a new request takes the place of the old one, as before.

### Bug bounty 1.5.0

Update the plugin under *Settings → Plugins*. It says what each version brought.

- **The same report isn't sent to HackerOne twice.** Flawtrail looks for one with the same title before it
  sends, and says which one it is. The window also says why files don't go along.
- **Paste what Bugcrowd wrote**, correct the status of a report, and keep the programme's rules for testing on
  the engagement, where agents read them before they test.

### Reports

- **The AI assistant writes a better executive summary, and replaces the old one.** It takes the place of
  the text in the section, and the tables and figures there stay. It is a short text for management
  without a title of its own, instead of a list of every finding. You can say what should be different
  and have it written again before you accept it.
- **Reports name only the people on the team.** AI agents were listed among them. If you want them in the
  report, turn on *List AI agents in the report* under the engagement's **Settings → Team**: they then
  come after the people, marked as AI agents. Reports that are delivered already don't change.
- The titles of sections no longer show a small scroll bar with some typefaces.

### Wording

- **Texts all over the app are shorter and use the usual names**, in English and Norwegian. The ones you will
  notice most: a finding has an *Assignee* and a *Due date*, and you *Request a retest*; the second step is
  called *Two-factor authentication*; *Old engagements* in Settings is now *Data retention*; an engagement that
  was locked away is *Locked*; and *Turn off AI for this engagement* says what that switch does. The official
  plugins got the same words. Nothing works differently, and names in the API are the same.

### Keyboard and screen readers

- **The triage list and the inbox work with the keyboard alone**: Tab goes from line to line, and J, K and Enter take
  the focus along.
- Grey text is a little darker, so that all of it is easy to read, and links in a sentence are underlined.
- Fields without a visible label have a name that screen readers say.
- A settings page that isn't for you takes you to one that is, instead of an empty page.

### Small things

- *Turn off AI for this engagement* shows when your organisation has already turned AI off for its classification,
  instead of looking as if AI could read it.
- Every *Copy* button says so when the browser doesn't allow it, such as at an address without HTTPS. Some did nothing.
- *Reuse text* leaves a section alone that has only a picture in it.

### Pictures

- **Screenshots in PDF and Word reports keep every detail**, so small text has no smudges around it any
  more. Only photos become JPEGs, and the largest screenshots when a report would otherwise be too large
  to keep. A report with busy screenshots can be a good deal larger than before.
- **Findings with many screenshots load much faster.** They show a lighter copy of each large picture,
  also without loss. Opening, downloading and printing still use the original.
- Word files with hundreds of screenshots are ready sooner, and their pictures are sharper.

## 0.1.0-beta.14

Reports hold hundreds of screenshots, and you decide what each token may do. Take the new `compose.yaml`
or chart when you update, not only the new images: the PDF browser gets more time in it.

Your tokens keep working and can do what they could. If you have a script that makes tokens through the
API of the app, see the last point under *Agents and tokens*.

### Agents and tokens

- **You choose what each token may do**: hand in findings, keep the activity log, import scans, make
  engagements, or only read. Before, it was read, or read and submit. Tokens you have keep what they had,
  and none of them makes engagements until you make one that may.
- **You choose where it works**: everywhere the agent is, or only in the engagements you tick. A token
  never reaches more than its agent does.
- **An agent and its token are made in one dialog**, with the engagements it works in. Before, you made
  the agent, then a token, and then opened each engagement to add it. Another token is one press from the
  agent's row. The token comes with what to paste for Claude Code, for other agents and for a script.
- **Agents can make engagements with a token**, when you let them. Whoever looks after the agent leads
  what it makes, has to be allowed to plan engagements, and decides with that which customers it reaches.
  [How it works](docs/AGENTS.md#when-it-creates-engagements).
- **The REST API makes engagements too**: `POST /api/v1/engagements`, with such a token or from a tool that
  signed in to all of Flawtrail. When that tool writes in your name, the engagement is made by you.
- An agent only sees the tools that its token may use.
- `GET /api/v1/me` says what the token may do, in `may`, and where, in `engagementIds`.
- A script that makes tokens with `POST /api/agents/{id}/tokens` has to send `rights` and `everywhere` in
  place of `scope`.

### Settings

- **Settings stay in place.** Every page there starts at the same spot and has the same width, so nothing
  jumps when you go from *People* to *Groups*. *Customers* opens beside the menu too, and so does
  each of them.

### Reports with many screenshots

- **A report with hundreds of large screenshots comes out as PDF and as Word.** Before, about thirty of
  them could make the PDF fail with *That file is too large*, and a hundred the Word file. The pictures
  in the file are now made as large as paper needs, and somewhat smaller when there are very many of them.
  What you uploaded stays as it is.
- **The report on screen fetches each screenshot when you get near it**, not all of them at once.
- A finding with many screenshots no longer grows and jumps while you read: each has its room before it is there.
- Fifty screenshots uploaded at the same time wait for their turn. Before, some of them could fail.

### Search

- The search at the top is several times faster when there are thousands of findings.

### Running it

- **Several servers can start at once on an empty database.** Before, one of them could stop with an error
  the first time.
- If you start the PDF browser with settings of your own and not with our `docker-compose.yml` or Helm
  chart, set its `TIMEOUT` to `360000`. Very large reports may take longer than before.

## 0.1.0-beta.13

Mostly about working with AI agents. Nothing has to be done when you update.

### AI agents

- **Notes for the team have a place of their own.** An agent gets `add_comment`, and `teamNote` when it
  hands a finding in. They become comments that only the team reads. Before, agents put such notes
  in the description, which becomes the text of the report.
- **An agent can add proof to a finding you have accepted.** Before, only you could. Once the finding has
  gone to QA, what an agent adds is internal, with its name beside it, until you choose *Include in the
  report*. After the release it can't add any more. The rest of a finding that a person wrote is still
  out of its reach.
- `get_finding` gives an agent one finding with its text, its evidence and all comments on it, also the
  ones a plugin brought in from somewhere else.
- The same over the REST API: `POST /api/v1/findings/{id}/comments`, and `teamNote` with a new finding.
- *Settings → Agents and tokens* has one width all the way down.

### Bug bounty

Version 1.3.0 of the plugin:

- Findings that wait in triage are under *Your turn*, among the reports, and in what agents get.
- An answer or a report shows the pictures that belong to it, to copy or save, since no program can send
  them there.
- What you only began on Bugcrowd is no longer taken for a report, and you can say that a report is a
  duplicate, which Bugcrowd's API doesn't tell.
- Agents see the programme's own names for weaknesses, and are told when one was a guess.

### Plugins

- What a person reads before saying yes can have pictures and files with it: `files` beside `byHand`.
  [For developers](docs/PLUGIN-DEVELOPMENT.md).
- **Fixed:** a plugin installed from a file could take the id of an official one, and look like it in the
  list. Now it is refused, as it already was from a repository. Only administrators can install plugins,
  and only when files are allowed.

### Running it

- **Fixed:** the backups that a restore makes of what it replaces were never cleaned up. Now they go
  after the same time as the others, once there are newer backups.
- **Fixed:** the webhook that says evidence will be deleted didn't say when. It has `due` now.
- What people send to `themes` and `ai/flawtrail` is under MIT, like the rest there. `CLA.md` left them
  out.

## 0.1.0-beta.12

Updating leaves your report themes as they are. Asking for tests, reports by link, passwords on PDFs
and deleting after a time are off until you turn them on. If you use the plugin Bug bounty, its new
version asks you to allow two more permissions, under *Settings → Plugins*.

### Testing

- **An activity log** for each engagement, under *Journal → Activity log*: who ran what, from
  where, against what, and when. *Was this us?* takes the time and address of an alert and says
  what was going on then. Entries are quick to add by hand, and come from agents and CSV files
  too. It warns when a command looks like it holds a password. System owners and customers don't see
  it, unless you put the new part *Activity log* in the report. [How it works](docs/ACTIVITY-LOG.md).
- For agents: the MCP tool `log_activity`. `log_note` is still there for what was found out.
- **Bug bounty with fewer clicks**, with version 1.2.0 of the plugin. One press makes the engagement
  for a programme and brings in every report you have there. Each programme has a switch for bringing
  in new reports and one for skipping triage, on the Bug bounty page and on the engagement.
- Importing from Burp Suite keeps issues that extensions made apart, instead of putting all of one host
  into one finding.
- CSV files in Windows-1252, as Excel often saves them, keep their æ, é and ü when you import them.
- What looks like a password is also found in `PGPASSWORD=…`, `SSHPASS=…`, and whole when it is in quotes
  and has spaces in it.

### Asking for tests

- **Ask for a test in Flawtrail.** System owners and customers say what they need tested, and when. The
  security team finds it under *Engagements → Asked for*, asks back, declines it with a reason, or
  plans it, which makes the engagement. Whoever asked sees where it stands and the dates. Off until
  you turn it on under *Settings → Asking for tests*, where you add your own questions too.
  [How it works](docs/ASKING.md).
- **Test again**: the same form, filled in from the last test. The new engagement can bring the
  scope, checklists and theme along, and lists the findings that are still open. You can say how
  often systems are tested, for all of them or for one. The owner and the last lead are then
  reminded once when it is time.

### Reports

- **Passwords on PDFs.** *Settings → Organisation and SLAs* says whether PDFs never have one, always
  have one, or each engagement decides. The password is made for you, or you write your own, and
  whoever can open the report can look it up there. It is on the report, every delivered version, the
  customer letter and PDFs from plugins. Nothing changes until you turn it on. Word files
  have no password. [How it works](docs/FIRST-STEPS.md#a-password-on-the-pdf).
- **A report by link**, for somebody without an account. It has a password and an end date, gives
  them the PDF of one delivered version, and you see when it was used and can end it at once. Off
  until you turn it on in the same place. [How it works](docs/FIRST-STEPS.md#a-report-by-link).
- A PDF says which language it is in, for screen readers. Before, it always said English.
- In a Word file, a theme's own cover stays on one page when the title is long.
- A report in another language also has the kind of test and what each person did in that language.
- PDFs of reports and letters are deleted with their engagement, and open only for people who can
  still open it.

### Report themes

- **Three new report themes, for any brand.** Everything in them follows from your name and one colour, light or
  dark. *Stripes* has a stripe for each finding on the cover, as wide as it is serious, and cuts it short
  when it is fixed. *Monogram* has your initial, as large as the page. *Mosaic* writes your name in squares, with a
  dot for each finding after it. They are under *Settings → Report themes → New theme*.
- **Report themes that come with Flawtrail get new versions too**, from the signed list or with a
  new Flawtrail. The ones you have are recognised, and what you changed in them stays. Updating
  Flawtrail changes nothing in your reports: a new version waits until you take it and publish it.
  [How it works](docs/THEMES.md#new-versions).
- **See what a theme changes on your own pages** before you publish it: a report before and after,
  page beside page, with those that look different marked. You also see which reports will change.
- **An engagement can keep the theme version it has.** Untick it when you publish the theme, or turn on
  *Keep this version* in its settings.
- **A colour picker of our own**, wherever you choose a colour. It takes `#5b3fd6`, `rgb(…)` and
  `hsl(…)` as you paste them, shows the colour from before beside the new one, and says whether text
  can be read on it. In the theme designer it measures against what the colour is seen with, such as
  the page behind the text. It works with the keyboard and on a phone.
- In the theme designer, dragging a slider or a colour is one step to undo, also if you stop on the way.
- Report themes can say which Flawtrail they need, and are offered when you have it.
- For theme code: `mix`, `readable` and `letters` make shades of a colour, find one that can be read, and take a
  name apart. [How to use them](docs/THEME-CODE.md#drawing).

### Old engagements

- **Lock old engagements away.** Everything secret about a delivered engagement becomes one encrypted
  file, and is deleted from the database, the uploads and the search. Only the passphrase opens it: you see it
  once, and nobody can get it back, not even whoever runs the server. Open it again to read for a day, or for good.
  [How it works](docs/OLD-ENGAGEMENTS.md).
- **Delete evidence after a time**, comments, drafts or whole engagements too, for everybody or for one
  customer. Off until you turn it on under *Settings → Old engagements*. The lead and the administrators hear of
  it 30 and 7 days before, and can keep one longer.
- Roles that manage every engagement and deliver reports get a new permission, to lock engagements away. Take
  it away under *Settings → Roles*, or give it to others who lead engagements.

### Plugins

- **Plugins for Azure DevOps and ServiceNow.** A released finding gets a work item in Azure DevOps, or
  a ticket in ServiceNow's incident table or any other, with a button or automatically. What
  happens to the fix in Flawtrail becomes a comment there, and when the ticket is done, Flawtrail
  asks for a retest. How to set them up:
  [Azure DevOps](plugins/azure-devops/README.md) and [ServiceNow](plugins/servicenow/README.md).
- **More scanners reads eight more formats:** Qualys, Rapid7 InsightVM / Nexpose, Acunetix, Invicti /
  Netsparker, Nikto, Prowler, ScoutSuite and PingCastle. One finding for each problem, with all its
  targets. Passwords, keys and cookies are left out of the evidence where they can be recognised.
  How to make each file: [More scanners](plugins/scanners/README.md).
- **Import a CSV file from any tool.** Choose an example under *Settings → Plugins → More scanners*, check
  which column is what, and see the findings that come out. After that, files like it are recognised
  and imported like any other scan. Formats can be shared as a file.
  [How it works](plugins/scanners/README.md#any-other-csv-file).
- **A plugin for MITRE ATT&CK.** It suggests techniques for a finding, and you decide. The engagement
  gets a tab with the tactics that the findings cover, the report an overview and a table of
  techniques, and there is a layer for the ATT&CK Navigator. AI agents can use it too.
  The list is all of ATT&CK for Enterprise, version 20.2.
  [What it does](plugins/attack/README.md).
- When a plugin's export doesn't work, you read why.

### Languages

- **Flawtrail in your own language.** Everybody chooses one under *Settings → Your account*, an
  administrator chooses the one for those who haven't under *Settings → Organisation and SLAs*, and
  the sign-in page follows the browser. Emails follow too. It starts with Norwegian Bokmål for
  signing in, the menu, the home page, *Your account* and emails; the other pages are in English
  until their texts can be translated.
- **People who use Flawtrail translate it.** A language is a folder with text files, for reports, for
  Flawtrail itself or both. [How to add or correct one](docs/TRANSLATING.md). A report can be in a
  language as soon as its fixed texts are translated completely.
- Spelling and grammar are checked in every language that LanguageTool knows, not only in English.
- In the AI writer, *Translate* offers every language a report can be in.

### Your own tools

- **Tools that use the REST API can sign in with the browser**, as AI agents do over MCP, so
  nobody pastes a token into Burp or a command line. You choose which engagements they reach.
- Such a tool can ask to **write in your name**: what it sends becomes your own draft, and it adds
  evidence to findings you may edit. It is off until you tick it, and isn't for AI agents.
  [How it works](docs/AGENTS.md#in-a-tool-that-uses-the-rest-api).
- A connected app whose new keys got lost on the way can ask for them again for half a minute, instead
  of having to be connected again.
- In the REST API: `GET /api/v1/findings/{id}`, and `/api/v1/engagements/{id}/log` to read and
  write the activity log. A finding can name its system by name as well as by key, and
  `Retry-After` says how long to wait after too many requests.

### Everywhere

- An address with nothing behind it, or something you may not open, gets a page that says so and leads home.

### For people who write plugins

- Webhooks and plugins can hear when somebody asks for a test, and when it is planned or declined.
  A webhook for *every event* gets these too.
- For plugins: `engagements.create`, `triage.accept` and `canWrite`, with the permissions
  `write:engagements` and `write:accept`.
- For plugins: a report can show what a plugin stored with a finding or an engagement. `report` in
  `plugin.json` says which values. Only the people who test the engagement can change those, and a
  delivered report keeps what it had. A component's template can be a file of its own.
  [What reports show](docs/PLUGIN-DEVELOPMENT.md#what-reports-show).
- For plugins: a screen can have its place in Settings, with calls of its own for whoever manages plugins,
  and an importer can take [formats that people make](docs/PLUGIN-DEVELOPMENT.md#importers).
- For plugins: `secrets.matches` says whether a webhook sent the right secret, for systems that send the secret
  itself instead of a signature.
- For report components: `data-flow` lets a long one go on over the next page, `finding.href` links to
  the finding, and lists have `flatMap`.

## 0.1.0-beta.11

- **New versions of plugins come without a new Flawtrail.** They are on a
  [signed list](https://github.com/flawtrail/plugins), with plugins and report themes that other
  people share. A number beside *Settings* says when one of yours has a newer version, and
  you get it when you want: nothing updates by itself.
- Flawtrail reads that list from GitHub every six hours, from this version on. It sends nothing
  about your installation. Turn it off under *Settings → Plugins → Sources*, or with
  `PLUGIN_CATALOG_URL=off`. [How it works](docs/PLUGINS.md#the-signed-list).
- A plugin can say which Flawtrail it needs. If yours is too old for its newest version, you
  read that, keep the one you have, and get the newest one that works.
- You can update a plugin from its own page and on a phone, and read what is new before you do.
- For plugins: `minFlawtrail` in `plugin.json`.

## 0.1.0-beta.10

- **Groups.** *Settings → Groups* puts people together, such as the developers of a system. A group
  can own a system, be technical on it, and be asked to fix a finding, and everybody in it sees what
  it works on. You add the people, or a group follows one in **Microsoft Entra ID** or another
  OpenID Connect service, and is up to date each time somebody signs in with that.
  [How it works](docs/GROUPS.md).
- **Several people and groups can fix one finding.** Only who is asked now gets the email.
- **Owners add technical people to their own system** themselves, without an administrator. Who owns
  it stays up to whoever manages the systems.
- A new role, **Developer**, for people who fix things: they work on what they were asked to fix and
  ask for a retest, but can't accept a risk.
- **Plain text as evidence.** For what somebody saw, said or tried, when there is no request, output
  or picture to show. In the report it is set as text, not as code. Agents and Markdown files can
  add it too.
- **The Bug bounty plugin can bring in new reports automatically**, for each engagement that you
  choose: tick it under *Bring them in* or *Bug bounty programme*. They go to triage within 15
  minutes, where you accept each one. One whose finding you deleted doesn't come back. If you have
  the plugin already, update it under *Settings → Plugins* first.
- A programme can have a name of your own in the Bug bounty plugin.
- *Share with owners* is now called **Share with owners and fixers**, which it always did.
- Owners see in the activity of a finding who was asked to fix it.
- Nothing moves on the page of a finding while you read or click: what was found before on the same
  system comes with the page, and what a plugin shows there has its full height before you scroll
  to it.
- With extra scopes under *Settings → Sign-in*, `openid email profile` are still asked for, as the
  field says.
- For plugins: `flawtrail.findings.get` gives `fixers`, a list of people and groups, instead of
  `fixer`, and the owners of a system can be groups too (`kind`).

## 0.1.0-beta.9

- **The discussion of a finding is one line**, by day, through everything that was said. Where some
  comments are for the team and others are shared with the system owners, the internal ones are
  highlighted and say so. An answer that comes later says what it answers.
- **An internal comment can be shared with the owners later**, if you wrote it in the wrong place or
  had it ready until now: *Share with owners* in its menu. Only that comment is shared. When it
  answers an internal one, the owners read *Answers an internal comment*, and nothing else about it.
- The switch between a few choices has the corners and the height of the fields beside it, with its
  text in the middle and in a clear colour.
- **Wide screens are used.** Lists, the dashboard, insights and the screens of plugins grow with
  the window, up to 1,920 pixels. Text and forms keep a width that is good to read.
- **Code in a report is coloured the way it is in the editor**, in the PDF and in Word too, also
  when nobody chose a language. *Automatic* recognises HTTP, shell commands, JSON, SQL and other
  common ones, and leaves the output of a scanner alone. *Plain text* turns the colours off.
- `://` and other signs in code and addresses are drawn as they are written, never joined.
- The screen of a plugin scrolls at the edge of the window, with the same thin scrollbar as other
  pages.
- In the list of engagements, how far the findings have come stays on one line.
- A report on a code review, a red team, a bug bounty or a retest is no longer called a penetration
  test on its cover. What you wrote as the subtitle yourself stays.

## 0.1.0-beta.8

- When you [connect an AI tool](docs/AGENTS.md#sign-in-from-your-tool) by signing in, you can let
  it in to **all of Flawtrail**: every engagement you can write in, now and later. Or only to those
  you choose, as before. What you have connected already stays as it is.
- A tool that you let in to all of Flawtrail can **make engagements** when you ask it to, if you
  plan them yourself. You lead them, and it can't change them afterwards.
- Agents send **screenshots, PDFs and scanner exports** straight from the computer they run on,
  with a command that works for ten minutes. Before, a model had to write out the whole picture,
  and couldn't send a PDF.
- Connecting a tool to a new installation no longer stops because there is no engagement yet.
- Engagements that are made at the same moment no longer get the same code.
- The page for a one-time password speaks to whoever is signing in.
- A dialog stays whole until it has faded out.

## 0.1.0-beta.7

- A new report theme, **Flawtrail**. Its cover is the logo with a dot for every finding: red
  when it is open, amber while somebody fixes it, green when the fix has been tested. Print the
  report again after a retest and the cover shows what has changed.
- **Found before** shows the same problem in earlier engagements while you write a finding, and
  how it ended there. You can start from the text of then. It shows only engagements you may open.
- A **customer letter** is one page the customer can show to others: what was tested, when, and
  how much is fixed, without a word about any finding. It is off until you turn it on under
  **Settings → Organisation and SLAs**.
- **Crop** a screenshot in *Black out or mark up*. What you leave out isn't in the saved picture.
- A long address in a report goes on in the next line after a slash or a dot, not in the middle of
  a word.
- On a phone, the report page no longer starts with the buttons of a wide screen when it is loaded
  twice in a row.
- Gradients and masks in the drawings of a report theme or component show in the preview and in
  the PDF. They were left out before.

## 0.1.0-beta.6

- [Plugins](docs/PLUGINS.md) can bring widgets for the home page. Planning, Jira, GitHub
  Issues and CVE lookup do.
- Plugins can bring [tools for AI agents](docs/AGENTS.md#tools-of-plugins). You see what each
  may do when you install one. What a tool would send out of Flawtrail waits under
  **Requests** until somebody has read it and says yes. Jira, GitHub, GitHub Issues, Slack,
  Teams, HackerOne, Bugcrowd, CVE lookup and Planning have some.
- The [Bug bounty](plugins/bounty/README.md) plugin is for people who hunt. It follows your
  reports on HackerOne and Bugcrowd, brings what the programme wrote into the discussion, says
  whose turn it is, and helps you and your agents hand in the next one. An agent never hands in
  or answers by itself. The plugin for Claude Code has a skill for it.
- **Bug bounty** is a type of engagement, with codes like BB-27-001.
- Everybody has a page that says how to reach them and what they work on.
- **Time away**, in the menu under your name, is where you add holidays, conferences and
  training. An administrator turns it on there too. The planner has a button for it.
- A report theme can ask for [more on each finding](docs/THEMES.md#ask-for-more-on-each-finding),
  such as the floor in a test of a building. Testers and agents fill it in, the report prints
  it, and a required one has to be there before QA. A field of your own that is required now
  says so on the finding too.
- Where the testers rated a finding above or below its CVSS score, the badge, the finding and
  the report say so: *High*, raised from CVSS 6.5 Medium.
- The page preview of a report can be made wider or narrower with the divider beside it, and
  hidden. Your browser remembers both, and it starts larger.
- Home starts with **Waiting for you**. If you arranged your own page, it stays as it is.
- One button on a screen is filled: inside a finding *Approve* or *Send to QA*, while
  *Deliver report* stays in the header without the colour.
- *Latest activity* shows people who see everything what happens in the engagements, and not
  only who signed in. On somebody's page they see all the engagements that person is on.
- A plugin that lists everything it stored gets, for a person, only what belongs to findings
  and engagements they can open.
- Pressing a switch far down a page doesn't push the whole app up any more.
- Screens of plugins are set in the same typeface as the rest of Flawtrail.
- Plugins can run one of their schedules at once (`flawtrail.schedules.start`), know whether
  somebody can make engagements (`person.canPlan`), and use the soft severity colours in
  their screens. `URL.parse` works in the sandbox.

## 0.1.0-beta.5

The first version of Flawtrail, to try before the finished one. This is what it does.

**Testing**

- Engagements hold the scope, the team, the dates, checklists, a journal and the findings.
- Findings have CVSS 3.1 or 4.0, CWE, OWASP, HTTP evidence and screenshots, and go through
  QA before anybody else sees them. Several people can write in one at the same time.
- With AI switched on, it writes a finding from your proof, or suggests severity, CVSS, CWE
  and the other facts of one you wrote. You see why, and pick what to use.
- Pasted requests lose their cookies and needless headers before they leave your browser.
- Secrets in screenshots can be blacked out. They are gone from the picture, not covered.
- Attack paths show how small problems became a big one.
- The inbox takes findings that nobody can place yet.
- Findings come in from [Markdown files](docs/MARKDOWN-FINDINGS.md),
  [SysReptor and Ghostwriter](docs/IMPORTING.md), Burp, Nessus, Nuclei, ZAP and SARIF.
- [AI agents](docs/AGENTS.md) report over MCP or REST, and a person accepts what they find.

**Reports and fixes**

- A report is made from the findings that passed QA, as PDF and as Word. A delivered
  version stays as it was. Word is a right of its own, so customers can get the PDF only.
- [Report themes](docs/THEMES.md) can be changed in the app, shared, or
  [written as code](docs/THEME-CODE.md).
- System owners assign fixes, follow deadlines, ask for retests and accept risks.
- [Customers](docs/CUSTOMERS.md) each have systems and people of their own, and see only
  what was delivered to them.
- Insights show open risk, deadlines, time to fix and retest results.

**Around it**

- Everybody arranges a home page of their own from widgets that fit their role.
- A click on somebody's name says how to reach them, to those who work with them.
- [Plugins](docs/PLUGINS.md) run closed off. There are official ones for Jira, GitHub,
  Slack, Microsoft Teams, HackerOne, Bugcrowd, BloodHound, planning and more.
- Email and [webhooks](docs/WEBHOOKS.md) say when something waits for somebody.
- People sign in with a passkey, a password with a second step, Microsoft Entra ID or
  OpenID Connect. Roles say who may do what, and the audit log what was done.

**Running it**

- It runs with [Docker](docs/OPERATIONS.md), without it, or on
  [Kubernetes](docs/KUBERNETES.md), also with several web servers. The database is
  PostgreSQL 19 in its official image.
- Its images are looked through for known vulnerabilities at every change and every week.
  [SECURITY.md](SECURITY.md) says what a scanner still finds in what others made.
- Uploads are encrypted, in a folder or an S3 bucket. The database isn't.
- [Backups](docs/OPERATIONS.md#back-up) are made every night once you say where to. Without
  `SECRETS_KEY`, nobody can open an upload or a backup, so keep a copy of it.
- A status page, and traces and metrics over [OpenTelemetry](docs/MONITORING.md).
