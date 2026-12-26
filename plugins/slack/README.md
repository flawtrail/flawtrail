# Slack

Posts what happens to findings in a Slack channel.

![The settings of the plugin: the webhook, and a switch for every kind of message](screenshots/settings.png "Every kind of message can be switched off")

## What it posts

- **A report is delivered.** One message with the number of findings released, by severity.
- **Findings are released.** Findings from a severity you choose are named, high and critical unless you change it.
- **A retest** is asked for, passes or fails.
- **A risk** is accepted, or the time it was accepted for ends.
- **Deadlines.** Once a day, one message with what is overdue, what is due soon, and which accepted risks are about to end. Nothing is posted on a day without any.

Each of these can be switched off. The message about a delivery reads like this:

```text
Report delivered
PT-26-014
13 findings released: 1 critical, 11 high, 1 low
PT-26-014-F13 · Critical · Customer portal
PT-26-014-F02 · High · Customer portal
…
Open the engagement in Flawtrail
```

A message names at most eight findings under each heading and says how many more there are.

### Many findings at once

Delivering a report releases all its findings in the same moment, and Flawtrail tells the plugin about each of them. The plugin puts them in the one message about the delivery and stays quiet about the single ones. A finding that is released by itself later gets a message of its own.

If you switch off the message about deliveries but keep the one about released findings, you still get one message per delivery.

## For AI agents

Agents get one tool:

- **Post a message in Slack.** A few lines about an engagement or a released finding, such as a system that stopped answering. It goes to the same channel as everything else. A person says yes first.

What an agent asks for waits under **Requests** until somebody who may write in that engagement has read it. They can change the text, and say yes or no. The plugin adds what it is about, with a link. Links and mentions in the text don't work.

## What leaves Flawtrail

Messages go to `hooks.slack.com`, and only to the address you fill in. A message has:

- the finding's reference, severity and system, and a link to it in Flawtrail;
- the date a finding is due, or an accepted risk ends;
- the engagement's code, and how many findings were released;
- the titles of findings and engagements, **only if you switch that on**. A title often says where the hole is, and a channel usually has more readers than the finding.

By itself it never sends the write-up, evidence, targets, reasons for accepting a risk, or names of people. A message that an agent asked for says what the person who agreed to it had in front of them. People who follow the link still have to sign in, and see only what they may see.

Everyone in the channel can read the messages, and Slack stores them. Engagements that keep plugins out never show up.

## Set it up

### In Slack

1. Open <https://api.slack.com/apps>, choose **Create New App**, give it a name such as Flawtrail, and choose your workspace.
2. Open **Incoming Webhooks** and switch on **Activate Incoming Webhooks**.
3. Choose **Add New Webhook to Workspace**, pick the channel and allow it. For a private channel you have to be a member.
4. Copy the address under **Webhook URLs for Your Workspace**. It starts with `https://hooks.slack.com/`.

The app needs nothing else. An incoming webhook can post in that one channel and can't read it.

### In Flawtrail

1. Fill in the address under **Webhook** in the plugin's settings. It is kept as a secret: anyone who has it can post in the channel.
2. Turn the plugin on.
3. Press Ctrl+K and choose **Send a test message to Slack**. Everyone who may write findings can do this.

## When something fails

**Latest runs** on the plugin's page says what Slack answered. A failed message is tried again three times within about half an hour (the daily one once). If the connection breaks right after a message was posted, it can come twice.

## What it doesn't do

- Take commands or buttons from Slack.
- Post to different channels for different engagements.
- Send to people directly, or mention anyone.
- Let you choose the hour of the daily message. The first comes a minute or so after you turn the plugin on, and the next ones about a day apart.
- Work with GovSlack, which uses another address.
