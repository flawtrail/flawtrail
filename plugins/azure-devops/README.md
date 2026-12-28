# Azure DevOps

Makes Azure DevOps work items for released findings and keeps the two in step. Works with Azure DevOps Services (dev.azure.com) and with Azure DevOps Server 2020 or newer.

## What it does

- **Create work item** on a released finding makes a work item and saves its address in the finding's **Ticket** field. It can also happen automatically when a finding is released.
- **The Azure DevOps panel** on the finding shows the work item, its state and who has it. System owners see it too.
- **The Azure DevOps work items widget** for your home page counts the open findings with and without a work item. It lists the most serious ones without, and those whose work item is done but that are still open here. It asks Azure DevOps nothing: it goes by what the plugin last heard.
- **From Flawtrail to Azure DevOps:** a comment in the work item's discussion when the status changes, a retest is requested, passes or fails, a risk is accepted or the acceptance expires, or the finding turns out to be a false positive.
- **From Azure DevOps to Flawtrail:** when a work item moves to a state that means in progress, an open finding becomes in progress. When it moves to one that means done, Flawtrail asks for a retest, if you left that on. It looks every 15 minutes, or hears it at once through a service hook. Only a retest closes a finding.

You can also link a work item that is already there: type its address in the finding's **Ticket** field, or `AB#123`.

### Which states mean what

Azure DevOps puts every state in one of its own groups, whatever your process calls it. The plugin goes by those: **In Progress** means in progress, and **Resolved** and **Completed** mean done. A work item in **Removed** means nothing.

If that doesn't fit, name the states yourself in the settings, such as `Active, Doing` and `Closed`. What you fill in takes the place of the groups for that half.

### One finding, one work item

Before it makes a work item, the plugin looks at the finding, at what it remembers, and in Azure DevOps for the tag `flawtrail-<finding id>`, which every work item gets. So if Azure DevOps made the work item but the answer got lost, the next try finds it. If it doesn't show yet, the plugin waits 10 minutes rather than make a second one. Leave the tag on the work item.

### No ping-pong

The plugin acts when a work item **moves**, not on where it stands, and once for each move. If a retest fails while the work item is still closed, no new retest is requested until someone reopens it and finishes it again. If someone sets a finding back to open, it stays open. What the plugin changes in Flawtrail doesn't come back to Azure DevOps as a comment.

A work item that was already done when you linked it doesn't ask for a retest.

## For AI agents

Agents get three tools, for released findings on the engagements they are on:

- **Look up the Azure DevOps ticket.** Which work item a finding has, its state and who has it. It changes nothing.
- **Create an Azure DevOps ticket.** The same as the button. A person says yes first.
- **Comment on the Azure DevOps ticket.** Such as where the cause is, or a question. A person says yes first.

What an agent asks for waits under **Requests**, and in the plugin's panel on the finding, until somebody who may follow the fix has read it. They see who can read it afterwards, can change the text, and say yes or no. A comment gets a link to the finding under it.

## What leaves Flawtrail

Everything goes to the address you fill in, and nowhere else. Only released findings do.

| Setting | A work item has |
|---|---|
| Title, severity, targets and a link (the default) | Title, reference, severity, CVSS, system, date to fix it by, up to 20 targets, a link to Flawtrail |
| The full write-up as well | Also the description, impact, steps to reproduce, recommendation and references |

Comments that Flawtrail writes automatically say what changed, with a link. They don't have the reason for accepting a risk, or anyone's name. A comment that an agent wrote is sent as the person who approved it saw it. Evidence, screenshots and discussions are never sent. Text from a finding stays text: HTML in it is shown and not run, and a picture becomes its description.

**Everyone who can read the project can read the work item,** and Azure DevOps may send it by email. The write-up says how to exploit the vulnerability, so choose the full text only for a project with few readers, or for an area path that few people can open.

From Azure DevOps, the plugin reads the type, project, state, reason and assignee of a work item, and which fields and states a type has.

## Set it up

### The token

1. Choose the account that will be shown as the author. One of its own for Flawtrail is best. In the project, it needs to view and change work items in the area the findings go to, and to create tags. The group **Contributors** has all three. It needs no other project.
2. Signed in with it, open **User settings → Personal access tokens** and choose **New Token**.
3. Under **Organization**, choose the one organisation. Don't choose **All accessible organizations**.
4. Under **Scopes**, choose **Custom defined**, and under **Work Items** tick **Read & write**. It needs nothing more.
5. Write down when it ends. Azure DevOps answers with its sign-in page after that, and the plugin then says that the token isn't accepted.

On Azure DevOps Server you make the token in the same place. Tokens don't work while **Basic Authentication** is switched on in IIS.

### The settings

1. **Organisation address:** `https://dev.azure.com/your-organisation`, or for Azure DevOps Server the address with the collection, such as `https://devops.example.com/DefaultCollection`. If the server is on your own network, the operator also has to allow its host in `PLUGIN_ALLOWED_HOSTS`.
2. **Project** and **Work item type,** as Azure DevOps shows them. `Task` is in every standard process, `Bug` in all but Basic, and `Issue` in Basic, Agile and CMMI. For a bug the text goes in **Repro Steps**, because its form doesn't show a description.
3. **Area path** and **Tags,** if you want them. The area has to be there already.
4. **Priority and severity:** a line for each severity in Flawtrail, with the priority and then the severity it gets. `high = 2, 2 - High` gives a high finding priority 2 and severity “2 - High”.
5. **Other fields:** a line for each field your project wants filled in, such as `System.AssignedTo = kari@example.com` or `Team = Payments`. A name can be the one on the form or the reference name.

Then open the search (Ctrl K) and choose **Try the connection to Azure DevOps**. Azure DevOps checks a work item with your settings without making it, and the plugin says what is wrong: the token, the project, the type, the area path, a field that is missing, or a state that the type doesn't have.

### The service hook

You can leave it out. With it, a change is noticed at once. Azure DevOps has to reach Flawtrail over HTTPS for this, and you have to be an administrator of the project.

1. Make up a long, random text of letters and digits and fill it in as **Service hook secret**. Save.
2. Copy the address under **Incoming webhooks** on the plugin's page.
3. In Azure DevOps, open **Project settings → Service hooks → Create subscription** and choose **Web Hooks**.
4. Choose the event **Work item updated**. Under **Field**, choose **State**.
5. Paste the address as **URL**. Under **Basic authentication username**, type `flawtrail`. Under **Basic authentication password**, paste the secret. Don't put the secret in **HTTP headers**: everyone who can see the subscription can read those.
6. Under **Resource details to send**, **Minimal** is enough. Set **Messages to send** and **Detailed messages to send** to **None**.

The plugin checks the secret, uses the call only to know which work item to look at, and asks Azure DevOps itself what became of it.

## When something fails

The message says what to do, with Azure DevOps' own words where they help. When a work item couldn't be made automatically, the finding's Azure DevOps panel says why and has the button to try again. Everything else is under **Recent runs** on the plugin's page.

- **Azure DevOps doesn't accept the token.** It is wrong, has expired, or belongs to another organisation.
- **The project wants something in “Team”.** Your process has a rule that a field must be filled in. Add it under **Other fields**.
- **Azure DevOps is getting too many requests.** The plugin leaves it alone for as long as it asks.

## What it doesn't do

- Move, close or reopen work items. A comment says what happened, and people move the work item.
- Change the work item when the finding's text changes later.
- Send pictures or evidence.
- Sign in with Microsoft Entra ID. It uses a personal access token.
- Work with Azure DevOps Server 2019 or older.
