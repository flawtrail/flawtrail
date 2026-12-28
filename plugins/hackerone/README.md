# HackerOne

Brings the reports your bug bounty programme accepted into Flawtrail, and shows on the finding where its report stands. Works with a HackerOne organisation that has API access.

![The report beside its finding](screenshots/panel.png)

## What it does

- **Reports come in** every 15 minutes, and at once with a webhook. They wait in the shared inbox, where somebody gives them an engagement and a system. With the code of an engagement in the settings, they go to its triage instead.
- **The HackerOne panel** on the finding shows the report with a link, its status, who sent it in and when, and the bounty. Only your team sees it, not system owners.
- **Fetch reports from HackerOne** in the command palette (Ctrl K) checks the connection and looks at once.

Two things go back to HackerOne, and only when an administrator turned them on:

- An **internal comment** on the report when a retest passed. An [AI agent](#for-ai-agents) can ask to write one as well.
- **Mark resolved on HackerOne**, a button in the panel. It asks first, because the reporter gets a message.

The plugin never closes a report, writes to a reporter or pays anybody by itself.

![A report waiting in the inbox](screenshots/inbox.png)

### Which reports

The triaged ones, and those HackerOne is retesting. You can ask for new ones too, before anybody looked at them. That can be a lot of noise.

Each report comes once. If somebody dismisses it, or its text changes on HackerOne later, it doesn't come again. The first time, the plugin brings every accepted report that is open now, up to 100 in one go. The inbox holds 200 of them. When it is full, the rest waits until some are sorted.

### What a report becomes

| HackerOne | Flawtrail |
|---|---|
| Title, text and impact | Title and description |
| Severity | Severity. None becomes info. Without a rating it is medium, so look at it when you sort it |
| CVSS vector, weakness (CWE) | The same, when the report has them |
| Asset | Affected target |

Reports are written by strangers. Pictures, links and HTML in them stay plain text in Flawtrail, so nothing in a report can load or run. Attachments stay on HackerOne; open the report to see them.

The reporter's name and the link are in the inbox and in the panel, not in the finding's text. They don't end up in what system owners read.

## For AI agents

Agents on the engagement get three tools:

- **Find the report of a finding** says which report is behind a finding, its status, when it was submitted, and the link. It leaves out who sent it in and what was paid.
- **Comment on the report** asks to write a comment that only your team on HackerOne can read.
- **Mark the report as resolved** asks for the same as the button.

The last two send nothing by themselves. They wait under **Requests** until somebody who may edit the finding has read them, and changed the comment if it needs that. They also need the setting: *Comment on the report when a retest passed* for the one, *Let testers mark a report as resolved* for the other.

## What leaves Flawtrail

Everything goes to `api.hackerone.com`, and nowhere else.

| When | HackerOne gets |
|---|---|
| Always | The programme's handle and the numbers of its reports |
| A retest passed, if you turned the comment on | “The fix was tested again, and it works.”, with the finding's number and its address in Flawtrail. Only your team on HackerOne can read it |
| Somebody says yes to a comment that an AI agent wrote, if you turned comments on | The comment. Only your team on HackerOne can read it |
| Somebody marks a report as resolved, if you turned that on | The new status, with the message “This is fixed. Thank you for your report.” The reporter gets it, and reputation for the report |

Nothing else that is written in Flawtrail is sent.

## Set it up

### The token

1. In HackerOne, open **Organization Settings → API Tokens** and choose **Create API Token**. You have to be an administrator there, and your plan has to include API access.
2. Give it an identifier, for example `flawtrail`.
3. Put it in a group that can see this one programme. That is enough to read reports and to write internal comments. It only needs **Report Management** if testers may mark reports as resolved.
4. Copy the token. HackerOne shows it once.

If HackerOne only lets certain addresses use the API, add the address of your Flawtrail server.

### The settings

| Setting | What to fill in |
|---|---|
| API token identifier | The name from step 2 |
| API token | The token from step 4 |
| Programme | The handle: `acme` in `hackerone.com/acme` |
| Which reports | Triaged ones, or new ones too |
| Engagement | A code such as `PT-27-003`. Empty for the shared inbox |
| Webhook secret | Only for the webhook |
| Comment on the report when a retest passed | Off until you turn it on |
| Let testers mark a report as resolved | Off until you turn it on |

Then open the command palette and choose **Fetch reports from HackerOne**. It says what is wrong if something is.

If the engagement is closed later, reports go to the shared inbox, and the plugin's log says so.

### The webhook

You can leave this out. Reports then take up to 15 minutes.

1. Make up a long, random text. Fill it in as **Webhook secret** in the plugin's settings.
2. On the plugin's page, copy the address under **Incoming webhooks**. HackerOne has to be able to reach it from the internet.
3. In HackerOne, open the programme's **Settings → Automation → Webhooks** and choose **New webhook**. Paste the address as the payload URL and the same text as the secret.
4. Choose the events for reports that are created, triaged and reopened.

The plugin checks HackerOne's signature on every message. It takes only the report's number from it and asks HackerOne for the rest. HackerOne doesn't sign the time, so an old message can be sent again, but all it does is make the plugin look at that report once more.

## When something fails

The panel and the button say what to do, with HackerOne's own words. Everything else is under **Recent runs** on the plugin's page.

| Message | What to do |
|---|---|
| HackerOne doesn't accept the token | The identifier or the token is wrong, or somebody deleted the token |
| HackerOne doesn't let the token do this | Give its group the right, or allow your server's address |
| The token can't see a programme called … | The message names the ones it can see. Use one of those, or give its group access |
| HackerOne is getting too many requests | Wait. The plugin goes on by itself in the next run |

## What it doesn't do

- Fetch attachments or the discussion under a report.
- Follow changes to a report's text or severity after it came in.
- Change the finding when the report's status changes on HackerOne. The panel shows the status.
- Work with more than one programme.
