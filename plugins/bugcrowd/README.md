# Bugcrowd

Brings the submissions your bug bounty programme accepted into Flawtrail, and shows on the finding where its submission stands.

![The submission beside its finding](screenshots/panel.png)

## What it does

- **Submissions come in** every 15 minutes, and at once with a webhook. They wait in the shared inbox, where somebody gives them an engagement and a system. With the code of an engagement in the settings, they go to its triage instead.
- **The Bugcrowd panel** on the finding shows the submission with a link, its status, who sent it in and when, and the bounty. Only your team sees it, not system owners.
- **Fetch submissions from Bugcrowd** in the command palette (Ctrl K) checks the connection and looks at once.

Two things go back to Bugcrowd, and only when an administrator turned them on:

- A **comment for your own team** on the submission when a retest passed. An [AI agent](#for-ai-agents) can ask to write one as well.
- **Mark resolved on Bugcrowd**, a button in the panel. It asks first, because the researcher can see it.

The plugin never closes a submission, writes to a researcher or pays anybody by itself.

![A submission waiting in the inbox](screenshots/inbox.png)

### Which submissions

The triaged ones, which Bugcrowd found valid, and the unresolved ones, which you accepted and have to fix. Duplicates stay out. You can ask for new ones too, before anybody looked at them. That can be a lot of noise.

Each submission comes once. If somebody dismisses it, or its text changes on Bugcrowd later, it doesn't come again. The first time, the plugin brings every accepted submission that is open now, up to 100 in one go. The inbox holds 200 of them. When it is full, the rest waits until some are sorted.

### What a submission becomes

| Bugcrowd | Flawtrail |
|---|---|
| Title, description and extra information | Title and description |
| Priority, P1 to P5 | Severity, critical to info. Without one it is medium, so look at it when you sort it |
| CVSS | The vector, when the submission has a whole one |
| Bug URL and target | Affected targets |
| HTTP request | Evidence |
| Remediation advice and references | Recommendation and references |

Bugcrowd's API gives no CWE, so fill that in yourself.

Submissions are written by strangers. Pictures, links and HTML in them stay plain text in Flawtrail, so nothing in a submission can load or run. Attachments stay on Bugcrowd; open the submission to see them.

The researcher's name and the link are in the inbox and in the panel, not in the finding's text. They don't end up in what system owners read.

## For AI agents

Agents on the engagement get three tools:

- **Find the submission of a finding** says which submission is behind a finding, its status, when it was submitted, and the link. It leaves out who sent it in and what was paid.
- **Comment on the submission** asks to write a comment that only your own team can read.
- **Mark the submission as resolved** asks for the same as the button.

The last two send nothing by themselves. They wait under **Requests** until somebody who may edit the finding has read them, and changed the comment if it needs that. They also need the setting: *Comment on the submission when a retest passed* for the one, *Let testers mark a submission as resolved* for the other.

## What leaves Flawtrail

Everything goes to `api.bugcrowd.com`, and nowhere else.

| When | Bugcrowd gets |
|---|---|
| Always | The programme's code and the ids of its submissions |
| A retest passed, if you turned the comment on | “The fix was tested again, and it works.”, with the finding's number and its address in Flawtrail. Only your own team can read it |
| Somebody says yes to a comment that an AI agent wrote, if you turned comments on | The comment. Only your own team can read it |
| Somebody marks a submission as resolved, if you turned that on | The new status. The researcher can see it |

Nothing else that is written in Flawtrail is sent.

## Set it up

### The token

A token has the same rights as the person who made it, so make it with an account of its own.

1. Invite an account for Flawtrail to this one programme, with the role that has the fewest rights and can still read submissions. It needs more only for what you turn on: comments, and changing the state of submissions.
2. Sign in with it. Under its picture, open **API Credentials**, give it a name and choose **Create credentials**.
3. Bugcrowd shows a username and a password, with a colon between them. It shows the password once.
4. If you can, let only the address of your Flawtrail server use it.

### The settings

| Setting | What to fill in |
|---|---|
| API token username | The part before the colon |
| API token password | The part after it |
| Programme code | The last part of the programme's address on Bugcrowd |
| Which submissions | Triaged and unresolved ones, or new ones too |
| Engagement | A code such as `PT-27-003`. Empty for the shared inbox |
| Webhook secret | Only for the webhook |
| Comment on the submission when a retest passed | Off until you turn it on |
| Let testers mark a submission as resolved | Off until you turn it on |

Then open the command palette and choose **Fetch submissions from Bugcrowd**. It says what is wrong if something is.

If the engagement is closed later, submissions go to the shared inbox, and the plugin's log says so.

### The webhook

You can leave this out. Submissions then take up to 15 minutes.

1. On the plugin's page, copy the address under **Incoming webhooks**. Bugcrowd has to be able to reach it from the internet.
2. In Bugcrowd, open the programme's **Settings → Integrations**, and add an integration under **Outgoing Webhooks**. Choose **Add webhook**, paste the address, and choose the events `submission.created` and `submission.updated`.
3. Open the webhook's edit page and copy its secret. Fill it in as **Webhook secret** in the plugin's settings.

The plugin checks Bugcrowd's signature on every message and refuses one that is more than 10 minutes old. It takes only the submission's id from it and asks Bugcrowd for the rest.

## When something fails

The panel and the button say what to do, with Bugcrowd's own words. Everything else is under **Recent runs** on the plugin's page.

| Message | What to do |
|---|---|
| Bugcrowd doesn't accept the token | One of the two parts is wrong, or somebody deleted the token |
| Bugcrowd doesn't let the token do this | Give its account the right role, or allow your server's address |
| The token can't see a programme with the code … | The message names the ones it can see. Use one of those, or invite its account |
| Bugcrowd is getting too many requests | Wait. The plugin goes on by itself in the next run |

## What it doesn't do

- Fetch attachments or the comments under a submission.
- Follow changes to a submission's text or priority after it came in.
- Change the finding when the submission's status changes on Bugcrowd. The panel shows the status.
- Work with more than one programme.
