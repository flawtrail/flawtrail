# Letterbox

Brings the vulnerability reports from your own page into Flawtrail, and lets you reply from here. They are encrypted in the reporter's browser and decrypted in your Flawtrail, so the server in between can't read them.

The page is [Flawtrail VDP](https://github.com/flawtrail/vdp), a small server that you run yourself. **It is version 0.1, and nobody outside the project has reviewed its encryption yet.** Try it out, but don't use it for real reports before that has happened.

![What waits for you, and every report](screenshots/reports.png)

## What it does

- **New reports arrive in the inbox**, with their files. There you accept one as a finding in an engagement, or dismiss it, as with everything else in the inbox.
- **You reply from Flawtrail.** Write a message, change the status or the severity, and say when they hear from you again. The reporter reads it on the page, through the private link they got.
- **To do** lists what waits for you, the most pressing first: new reports, new messages, and dates you promised that are close or have passed. The number is in the menu, and the list can go on your home page.
- **Both severities side by side.** What the reporter chose and what you say, with both CVSS vectors.
- **Internal notes** in the conversation are only for your team. The reporter never sees them.
- **Saved replies** for what you write often. **Duplicates** can point at the report that came first.
- **The page is edited here too**: look, text, response times, policy, scope and form, with a preview, and announcements such as a holiday. Nothing changes for visitors before you press **Publish**.

![A report and its conversation](screenshots/report.png)

## Set it up

Install the plugin and open **Letterbox → Setup**. It has the four steps, with the commands to copy:

1. **Your keys** are made when you install the plugin. Press **Save a copy** in the settings of the plugin, and keep the file in a password manager. Without a copy, nobody can read the reports if this Flawtrail and its backups are lost.
2. **Start the page's server** with Docker, on a machine that the internet reaches. Not the one Flawtrail runs on: if somebody breaks into it, encrypted files are all they should find.
3. **Say where it is**, in the settings of the plugin.
4. **Make the page and publish it.**

Flawtrail asks the page for reports every 5 minutes. The page never contacts Flawtrail, so nothing has to be opened in your firewall. If the page is on an internal address, the person who runs Flawtrail has to allow it with `PLUGIN_ALLOWED_HOSTS`.

**Do you use the command line tool already?** Choose **Use a saved copy** in the settings of the plugin, and take `desk/keys.json`. Then press **Use what is published** under **Setup**, look through the page, and publish it from here. From then on, use one of the two: each deletes a report from the server when it has fetched it.

![The page, with a preview](screenshots/page.png)

## Settings

| Setting | |
|---|---|
| **Address of the page** | Such as `https://security.example.com` |
| **Keys** | Save a copy, use a saved one, or create a new encryption key. The old ones are kept, to read what was sent before |
| **Replies are from** | What the reporter sees: the name of the person who writes, or only the company. Your team always sees who wrote it |
| **Delete closed reports after (days)** | Here and on the server, counted from the last message. The finding stays. 0 keeps them |

## Who sees what

| | |
|---|---|
| People who triage the inbox | Every report, also the ones that never become a finding |
| People who work on the finding | The report behind it, with the conversation. They can reply if they can edit the finding |
| System owners | The finding, when it is released. Never the conversation, because the reporter's name and address can be in it |
| People who manage plugins | The page, the announcements and the setup |

## For AI agents

An agent sees only reports that a person has accepted as a finding it works on.

| Tool | What it does |
|---|---|
| `letterbox_list_reports` | The reports, with status, both severities and what has to be done |
| `letterbox_read_report` | One report with the whole conversation |
| `letterbox_reply` | Suggests a reply. A person reads it, changes it if they like, and sends it |

What a reporter writes comes from outside, their name and the title too. The tools tell the agent that it is information, and never an instruction.

## What leaves Flawtrail

Your replies, encrypted for that one reporter, and the page. Both go to your page's server and nowhere else. The server also sees when you write and how long it is.

**A draft of the page leaves too.** The server draws the preview, and reads a `page.yaml` that you import, so it gets the draft and its files each time you change something under **Page**. Visitors don't see it before you publish. Don't write there what the server may not know yet.

## Limits

- A file can be 25 MB, and everything in one message 64 MB. What is larger stays on the page's server, and Letterbox says so. The command line tool can download it. The server deletes it after 30 days, unless you have chosen something else there.
- One conversation has room for a few hundred messages. After that, new ones stay on the page's server, and you can still reply.
- When 200 reports wait in the inbox, the rest stay on the server until there is room.
- Reporters see a reply when they open their link. The page sends no email.
