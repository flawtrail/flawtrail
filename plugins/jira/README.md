# Jira

Creates Jira tickets for released findings and keeps the two in step. Works with Jira Cloud and Jira Data Center.

![The ticket beside its finding](screenshots/panel.png)

## What it does

- **Create Jira ticket** on a released finding makes a ticket and saves its key on the finding. It can also happen by itself when a finding is released.
- **The Jira panel** on the finding shows the ticket, its status and who has it. System owners see it too.
- **The Jira tickets widget** for your home page counts the open findings with and without a ticket. It lists the most serious ones without, and those whose ticket is done in Jira but that are still open here. Tickets in other trackers count for nothing. It asks Jira nothing: it goes by what the last look brought, which is at most 15 minutes old.
- **From Flawtrail to Jira:** a comment on the ticket when the status changes, a retest is requested, passes or fails, a risk is accepted or the acceptance expires, or the finding turns out to be a false positive.
- **From Jira to Flawtrail,** every 15 minutes: when a ticket moves to an “in progress” status, an open finding becomes in progress. When it moves to a “done” status, Flawtrail asks for a retest, if you left that on. Only a retest closes a finding.

You can also link a ticket that is already there: type its key or address in the finding's **Ticket** field. A key has to belong to the project in the settings, because other trackers have keys that look the same.

### One finding, one ticket

Before it makes a ticket, the plugin looks at the finding, at what it remembers, and in Jira for the label `flawtrail-<finding id>`, which every ticket gets. So if Jira made the ticket but the answer got lost, the next try finds it. Jira's search can be some minutes behind; until then the plugin waits rather than make a second one. Leave the label on the ticket.

### No ping-pong

The plugin acts when a ticket **moves**, not on where it stands, and once for each move. If a retest fails while the ticket is still done, no new retest is requested until someone reopens the ticket and finishes it again. If someone sets a finding back to open, it stays open. What the plugin changes in Flawtrail doesn't come back to Jira as a comment.

A ticket that was already done when you linked it doesn't ask for a retest.

## For AI agents

Agents get three tools, for released findings on the engagements they are on:

- **Look up the Jira ticket.** Which ticket a finding has, its status and who has it. It changes nothing.
- **Create a Jira ticket.** The same as the button. A person says yes first.
- **Comment on the Jira ticket.** Such as where the cause is, or a question. A person says yes first.

What an agent asks for waits under **Requests**, and in the plugin's panel on the finding, until somebody who may follow the fix has read it. They see who can read it afterwards, can change the text, and say yes or no. A comment gets a link to the finding under it.

## What leaves Flawtrail

Everything goes to the site address you fill in, and nowhere else.

| Setting | A ticket has |
|---|---|
| Title, severity, targets and a link (the default) | Title, reference, severity, CVSS, system, date to fix it by, up to 20 targets, a link to Flawtrail |
| The full write-up as well | Also the description, impact, steps to reproduce, recommendation and references |

Comments that Flawtrail writes by itself say what changed, with a link. They don't have the reason for accepting a risk, or anyone's name. A comment that an agent wrote is sent as the person who approved it saw it. Evidence, screenshots and discussions are never sent.

**Everyone who can read the Jira project can read the ticket,** and Jira may send it by email. The write-up says how to exploit the vulnerability, so choose the full text only for a project with few readers.

From Jira, the plugin reads the ticket's status, resolution and assignee.

## Set it up

### Jira Cloud

1. Make an account for Flawtrail, or choose one. It needs **Browse projects**, **Create issues** and **Add comments** in the project, and nothing more.
2. Sign in with it at <https://id.atlassian.com/manage-profile/security/api-tokens> and choose **Create API token**. Don't choose “with scopes”: those tokens only work on another address. A token lasts at most a year, so write down when it ends.
3. In the plugin's settings, fill in the site (`https://your-site.atlassian.net`), the account's email address, the token, the project key and the issue type.

### Jira Data Center

1. Make an account for Flawtrail with the same three permissions.
2. Sign in with it, open **Profile → Personal access tokens**, and choose **Create token**.
3. In the plugin's settings, choose **Data Center**, and fill in the site as you open it in the browser (with the folder, if there is one: `https://jira.example.com/jira`), the token, the project key and the issue type. Leave the e-mail address empty.
4. If Jira is on your own network, the operator also has to allow its host in `PLUGIN_ALLOWED_HOSTS`.

### The project

- **Labels** has to be on the screen for creating issues.
- Other fields must not be required. Jira's answer names the ones that are.

## When something fails

The message has Jira's own words. When a ticket couldn't be made by itself, the finding's Jira panel says why and has the button to try again. Everything else is under **Recent runs** on the plugin's page.

If Jira refuses a ticket with the write-up in it, the plugin makes one without it, with a link to Flawtrail.

## What it doesn't do

- Set Jira's priority. Not every project has that field, and Jira refuses the whole ticket then. The severity is in the title.
- Move or close Jira issues. A comment says what happened, and people move the ticket.
- Change the ticket when the finding's text changes later.
- Send pictures or evidence. A picture in the write-up becomes its description.
- Notice changes at once. There is no webhook from Jira; the plugin looks every 15 minutes.
