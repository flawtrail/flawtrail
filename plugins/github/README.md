# GitHub

Links findings to source code, and to the pull request that fixes them. Works with GitHub.com and GitHub Enterprise Server.

![Code and a merged pull request beside the finding](screenshots/links.png)

## What it does

Under a finding, in the **GitHub** box:

- **Link code:** paste the address of a file on GitHub, with the lines you selected there. Or choose the repository, branch, file and lines. The link is pinned to the commit, so it still shows the same lines when the code has moved on.
- **See the code** with its line numbers, right beside the finding.
- **Link the pull request** that fixes it. The box shows its title and whether it is a draft, open, merged or closed, as it is right now. Commits can be linked too.
- **Copy the link,** to put it among the finding's references or in its text. That is how it gets into the report.

When a linked pull request is merged, the finding gets a button to **ask for a retest**, with the pull request in the note. It can also happen by itself. The finding is then *ready for retest*, never resolved: a tester checks the fix.

To make issues for findings, see the [GitHub Issues](../github-issues/README.md) plugin. Each works without the other.

## For AI agents

Agents get two tools, for findings on the engagements they are on:

- **Look up linked code and pull requests.** The addresses, and whether a pull request is open, merged or closed. It changes nothing. **The code itself doesn't come along.**
- **Link code or a pull request.** Such as the lines an agent found, or the pull request it made. A person says yes first, because system owners see the link and a merge can ask for a retest.

What an agent asks for waits under **Requests**, and beside the finding, until somebody who may write the finding has looked at it. They see the title and can change the address. The link is then theirs.

## Who sees what

Flawtrail reads GitHub with one token, so it is Flawtrail that decides who sees what it finds, not GitHub.

| | The team | System owners |
|---|---|---|
| Links: repository, path, lines, commit | Yes | Yes, for released findings |
| Title and state of pull requests, title of commits | Yes | Yes, for released findings |
| **The code itself** | Yes | Only if you turn on **Show code to system owners too** |
| Choosing a file from a list | Whoever may write the finding | Whoever may follow the fix, with the same setting |
| Linking something | Whoever may write the finding | Whoever may follow the fix |
| Removing a link | Whoever may write the finding | What they linked themselves |

The team is everyone who can open the engagement in full. That includes consultants from outside who are on it, so **think about whether they may read this code** before you name a repository. A link opens GitHub, which asks people to sign in as always.

**Only repositories in the settings** can be linked and shown. Name the system when a repository isn't for everybody:

```
PORTAL = acme/portal
acme/shared
acme-labs/*
```

`PORTAL` is the key of a system, which its page in Flawtrail shows. Findings on other systems then can't use `acme/portal`, and somebody who works with them learns nothing about it. `acme/shared` is for all findings. `acme-labs/*` stands for every repository of `acme-labs` that the token can see and that has no line of its own. If you test for several customers, give every repository its system. When a line goes away, so does the code under links to that repository.

## What leaves Flawtrail

Nothing about findings. GitHub is asked for the files, commits and pull requests that people link, and sees Flawtrail's token and address. Flawtrail stores the address, the commit, the path, the lines, and the title of pull requests and commits. **Code is never stored:** it is read again each time somebody looks.

The code of a link is at most 80 lines, or the first 30 when no lines were chosen. Files over 5 MB and files that aren't text can't be linked.

## Set it up

### The token

1. Choose a GitHub account that may read the repositories. One of its own for Flawtrail is best.
2. Signed in with it, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens** and choose **Generate new token**.
3. Under **Resource owner**, choose the organisation that has the repositories. It may have to approve the token before it works.
4. Under **Repository access**, choose **Only select repositories** and pick them.
5. Under **Permissions → Repository permissions**, set **Contents** to **Read-only** and **Pull requests** to **Read-only**. GitHub adds **Metadata: Read-only** itself. It needs nothing more, and never writes.
6. Write down when it ends.

A fine-grained token is for one organisation. A classic token with the scope `repo` works too, but it can also write everywhere.

### The settings

Fill in the token and the repositories, and for GitHub Enterprise Server also its address. If the server is on your own network, the operator has to allow its host in `PLUGIN_ALLOWED_HOSTS`.

Then open the search (Ctrl K) and choose **Try the connection to GitHub**. It says which repository the token can't see, which permission is missing, and which repository has another name now.

### Asking for a retest by itself

Off, a merged pull request only brings the button. Turned on, Flawtrail asks once every pull request linked to the finding is merged or closed, and at least one of them was merged. It looks every 15 minutes. A pull request that was merged before the last retest failed doesn't count again.

**Merged isn't always deployed.** Turn it on only when testers can expect the fix to be there soon after.

With a webhook it happens at once:

1. Make up a long, random text and fill it in as **Webhook secret**. Save.
2. Copy the address under **Incoming webhooks** on the plugin's page.
3. In the repository or the organisation on GitHub, open **Settings → Webhooks → Add webhook**. Paste the address as **Payload URL**, choose **application/json**, and fill in the same secret.
4. Choose **Let me select individual events**, tick **Pull requests** and nothing else.

GitHub has to reach Flawtrail for this. The plugin checks GitHub's signature, uses the call only to know which pull request to look at, and asks GitHub itself what became of it.

## When something fails

- **GitHub can't find that, or the token may not see it.** GitHub says “not found” about private repositories that a token has no access to.
- **GitHub is getting too many requests.** The plugin then leaves GitHub alone for as long as it asks. The links stay, with what was last known.
- **The code is gone.** A commit that is on no branch any more, such as after a force push, can disappear from GitHub. Link the code again.
- **The repository has a new name.** What is linked goes on working. Add the new name to the settings, and keep the line with the old one.

Everything that ran by itself is under **Recent runs** on the plugin's page.

## What it doesn't do

- Show whether the checks of a pull request passed. GitHub has no permission for it in fine-grained tokens.
- Put links in the report by itself. Copy the link into the finding's references.
- Show a private file to somebody who follows the link without access on GitHub.
- Work with GitHub Enterprise Cloud at an address of its own (`ghe.com`).
