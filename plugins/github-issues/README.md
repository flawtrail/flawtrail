# GitHub Issues

Makes GitHub issues for released findings and keeps the two in step. Works with GitHub.com and GitHub Enterprise Server.

![The issue beside its finding](screenshots/panel.png)

## What it does

- **Create GitHub issue** on a released finding makes an issue and saves its address in the finding's **Ticket** field. It can also happen by itself when a finding is released.
- **The GitHub issue panel** on the finding shows the issue, whether it is open and who has it. System owners see it too.
- **The GitHub issues widget** for your home page counts the open findings with and without an issue. It lists the most serious ones without, and those whose issue is closed but that are still open here. It asks GitHub nothing: it goes by what the plugin last heard.
- **From Flawtrail to GitHub:** a comment on the issue when the status changes, a retest is requested, passes or fails, a risk is accepted or the acceptance expires, or the finding turns out to be a false positive. When a retest fails, or an accepted risk ends, a closed issue is opened again.
- **From GitHub to Flawtrail:** when the issue is closed, Flawtrail asks for a retest, if you left that on. It looks every 15 minutes, or hears it at once through a webhook. Only a retest closes a finding.

An issue that is closed as *not planned* or as a *duplicate* asks for nothing. The finding stays open, and the panel says that somebody has to accept the risk if it won't be fixed.

To link findings to source code and pull requests, see the [GitHub](../github/README.md) plugin. Each works without the other.

### Which repository

**Repository** in the settings takes everything, unless **Other repositories** has a line for the finding's system:

```
PORTAL = acme/portal
API = acme/api
acme/*
```

`PORTAL` is the key of the system, which its page in Flawtrail shows. Without a **Repository**, only findings on the systems you name get an issue.

For one finding you can do something else: make the issue on GitHub yourself, or choose one that is there, and put its address in the finding's **Ticket** field. The repository has to be one that the settings name for that system or for all; `acme/*` stands for the repositories of `acme` that have no line of their own. Any other issue is only a link.

### One finding, one issue

Before it makes an issue, the plugin looks at the finding and at what it remembers. If GitHub made the issue but the answer got lost, the next try looks through the 100 newest issues for the finding's mark: an invisible comment at the end of every issue. Leave it there.

### No ping-pong

The plugin acts when an issue is **closed or reopened**, not on where it stands. If somebody sets a finding back to open while the issue is closed, no new retest is requested until someone reopens the issue and closes it again. What the plugin changes in Flawtrail doesn't come back to GitHub as a comment. An issue that was already closed when you linked it doesn't ask for a retest.

## For AI agents

Agents get three tools, for released findings on the engagements they are on:

- **Look up the GitHub issue.** Which issue a finding has, whether it is open and who has it. It changes nothing.
- **Create a GitHub issue.** The same as the button. A person says yes first.
- **Comment on the GitHub issue.** Such as where the cause is, or a question. A person says yes first. Nobody is mentioned, and it never writes in a public repository.

What an agent asks for waits under **Requests**, and in the plugin's panel on the finding, until somebody who may follow the fix has read it. They see who can read it afterwards, can change the text, and say yes or no. A comment gets a link to the finding under it.

## What leaves Flawtrail

Everything goes to GitHub.com or to the server you fill in, and nowhere else. Only released findings do. Evidence, screenshots, internal comments and discussions are never sent, and neither is the reason for accepting a risk, or anyone's name.

| Setting | An issue has |
|---|---|
| Title, severity, targets and a link (the default) | Title, reference, severity, CVSS, system, date to fix it by, up to 20 targets, a link to Flawtrail |
| The full write-up as well | Also the description, impact, steps to reproduce, recommendation and references |

A comment that an agent wrote is sent as the person who approved it saw it.

**Everyone who can read the repository can read the issue,** and GitHub sends it by email to whoever watches the repository. An *internal* repository is open to everybody in your GitHub enterprise. The write-up says how to exploit the vulnerability, so choose the full text only for a repository with few readers.

From GitHub, the plugin reads whether an issue is open, why it was closed, who has it, and its labels.

### Public repositories

A finding in a public repository tells the world about it. So the plugin asks GitHub whether a repository is public each time before it writes something there, and **refuses public ones**.

You can turn on **Allow public repositories**. An issue there then has the finding's number and a link to Flawtrail, never its title, severity, targets or text, whatever the other settings say. Comments only say that there is news, and what agents want to write there is refused. People still learn that there is a security finding, how many there are, and the address of your Flawtrail.

If a repository becomes public later, nothing more is written there, and the panel warns about issues that have details in them. The plugin can't take those back: make the repository private again, or delete them.

## Set it up

### The token

1. Choose the GitHub account that will be shown as the author. One of its own for Flawtrail is best. It needs write access to the repositories: without it, GitHub leaves out labels and assignees, and won't open an issue again.
2. Signed in with it, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens** and choose **Generate new token**.
3. Under **Resource owner**, choose the organisation that has the repositories. It may have to approve the token before it works.
4. Under **Repository access**, choose **Only select repositories** and pick the ones from the settings.
5. Under **Permissions → Repository permissions**, set **Issues** to **Read and write**. GitHub adds **Metadata: Read-only** itself. It needs nothing more.
6. Write down when it ends.

A fine-grained token is for one organisation. If GitHub won't let you make one, as for a repository where the account is an outside collaborator, a classic token with the scope `repo` works too, but it can do much more.

### The settings

Fill in the token and the repository, and for GitHub Enterprise Server also its address. If the server is on your own network, the operator has to allow its host in `PLUGIN_ALLOWED_HOSTS`.

Then open the search (Ctrl K) and choose **Try the connection to GitHub Issues**. It looks at every repository in the settings and says what is missing: a repository that the token can't see, a missing permission, issues that are switched off, a new name, or a public repository. It makes nothing.

### The webhook

You can leave it out. With it, a closed issue is noticed at once.

1. Make up a long, random text and fill it in as **Webhook secret**. Save.
2. Copy the address under **Incoming webhooks** on the plugin's page.
3. In the repository or the organisation on GitHub, open **Settings → Webhooks → Add webhook**. Paste the address as **Payload URL**, choose **application/json**, and fill in the same secret.
4. Choose **Let me select individual events**, tick **Issues** and nothing else.

GitHub has to reach Flawtrail for this. The plugin checks GitHub's signature, uses the call only to know which issue to look at, and asks GitHub itself what became of it.

## When something fails

The message says what to do, with GitHub's own words. When an issue couldn't be made by itself, the finding's panel says why and has the button to try again. Everything else is under **Recent runs** on the plugin's page.

- **GitHub can't find this, or the token may not see it.** GitHub says “not found” about private repositories that a token has no access to.
- **GitHub is getting too many requests.** The plugin then leaves GitHub alone for as long as it asks. Issues for many findings released at once can take a while because of this: GitHub takes 80 in a minute and 500 in an hour.
- **A label or assignee is missing.** GitHub leaves them out when the token's account has no write access, or when the assignee can't work in the repository. The issue is made without them, and the message says so.
- **The repository has a new name.** GitHub sends requests on, so nothing breaks. Put the new name in the settings before somebody takes the old one.

## What it doesn't do

- Set a status, a field or a project. Issues are only open or closed; use GitHub's own automation for the rest.
- Close issues. One issue can stand for several findings, so people close it.
- Change the issue when the finding's text changes later.
- Send pictures or evidence. A picture in the write-up becomes its description.
- Follow an issue that was moved to another repository. Put its new address in the **Ticket** field.
- Work with GitHub Enterprise Cloud at an address of its own (`ghe.com`).
