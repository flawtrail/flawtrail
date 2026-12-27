# ServiceNow

Makes ServiceNow records for released findings and keeps the two in step. They go in the incident table, or in any other that you choose: vulnerable items (`sn_vul_vulnerable_item`), or a table of your own.

## What it does

- **Create ServiceNow ticket** on a released finding makes a record and saves its number, such as INC0010023, on the finding. It can also happen automatically when a finding is released.
- **The ServiceNow panel** on the finding shows the ticket, its state and who has it. System owners see it too.
- **The ServiceNow tickets widget** for your home page counts the open findings with and without a ticket. It lists the most serious ones without, and those whose ticket is done but that are still open here. It asks ServiceNow nothing: it goes by what the plugin last heard.
- **From Flawtrail to ServiceNow:** a work note on the ticket when the status changes, a retest is asked for, passes or fails, a risk is accepted or that ends, or the finding turns out to be a false positive.
- **From ServiceNow to Flawtrail:** when a ticket moves to a state that means in progress, an open finding becomes in progress. When it moves to one that means done, Flawtrail asks for a retest, if you left that on. It looks every 15 minutes, or hears it at once through a business rule. Only a retest closes a finding.

You can also link a ticket that is already there: type its number or its address in the finding's **Ticket** field. It has to be in the table from the settings.

### One finding, one ticket

Before it makes a ticket, the plugin looks at the finding, at what it remembers, and in ServiceNow for the mark `flawtrail-<finding id>`, which every ticket gets in **Correlation ID**. So if ServiceNow made the ticket but the answer got lost, the next try finds it. If it doesn't show yet, the plugin waits 10 minutes rather than make a second one. Leave the mark on the ticket. If something else of yours uses Correlation ID, choose another text field in the settings.

### No ping-pong

The plugin acts when a ticket **moves**, not on where it stands, and once for each move. If a retest fails while the ticket is still resolved, nothing is asked for again until someone reopens the ticket and resolves it again. If someone sets a finding back to open, it stays open. What the plugin changes in Flawtrail doesn't come back to ServiceNow as a work note.

A ticket that was already done when you linked it doesn't ask for a retest.

## For AI agents

Agents get three tools, for released findings on the engagements they are on:

- **Look up the ServiceNow ticket.** Which ticket a finding has, its state and who has it. It changes nothing.
- **Create a ServiceNow ticket.** The same as the button. A person says yes first.
- **Comment on the ServiceNow ticket.** Such as where the cause is, or a question. A person says yes first.

What an agent asks for waits under **Requests**, and in the plugin's panel on the finding, until somebody who may follow the fix has read it. They see who can read it afterwards, can change the text, and say yes or no. A comment gets a link to the finding under it.

## What leaves Flawtrail

Everything goes to the instance you fill in, and nowhere else. Only released findings do.

| Setting | A ticket has |
|---|---|
| Title, severity, targets and a link (the default) | Title, reference, severity, CVSS, system, date to fix it by, up to 20 targets, a link to Flawtrail |
| The full write-up as well | Also the description, impact, steps to reproduce, recommendation and references, as far as there is room |

Work notes that Flawtrail writes automatically say what changed, with a link. They don't have the reason for accepting a risk, or anyone's name. A comment that an agent asked for says what the person who agreed to it had in front of them. Evidence, screenshots and discussions are never sent. Everything is plain text, and `[code]` in a finding, which ServiceNow would show as HTML, is broken up.

**Everyone who can read the table can read the ticket,** and ServiceNow may send it by e-mail. The write-up says how to exploit the hole, so choose the full text only when few people can read the table. In many organisations everybody in IT can read incidents.

From ServiceNow, the plugin reads the number, state, assignee and mark of a ticket, and the sys_id of the assignment group.

## Set it up

### The account

1. Make a user for Flawtrail alone, and tick **Web service access only**.
2. Give it the roles to read, create and change records in the table, and to write work notes. For incidents that is usually `itil`, or a smaller role that your administrators made for it. It also has to be able to read groups (`sys_user_group`) if you fill in an assignment group by name.

Then choose how it signs in:

- **User name and password.** Fill in both.
- **API key.** This needs the ServiceNow plugin “API Key and HMAC Authentication”. Under **System Web Services → API Access Policies**, make an **Inbound Authentication Profile** of the kind API key with the auth parameter `x-sn-apikey: Auth Header`. Then make a **REST API Key** for the user, and a **REST API Access Policy** for the **Table API** with that profile. Choose **API key** in the plugin's settings and paste the token of the key.

### The table

For **incident**, the defaults are right, unless your organisation changed the states. For another table, look at its form and fill in:

- **States that mean in progress** and **done,** as numbers or as people see them. For vulnerable items that can be `Under Investigation` and `Closed`.
- **Impact and urgency:** a line for each severity in Flawtrail. `high = 1, 2` gives a high finding impact 1 and urgency 2, and ServiceNow works out the priority. Empty the setting if the table doesn't have those fields.
- **Other fields:** a line for each field your ServiceNow wants filled in, with the name of the field and the stored value: `category = software`, or `caller_id =` and the sys_id of a person.
- **Field for comments** and **Field for Flawtrail's mark,** if the table calls them something else. A table that isn't made from Task has neither of the usual ones.

Then open the search (Ctrl K) and choose **Try the connection to ServiceNow**. It says whether the account can sign in, read the table, its fields and the group. It makes nothing, so whether the account may make a ticket shows with the first one.

If the instance is on your own network, the operator also has to allow its host in `PLUGIN_ALLOWED_HOSTS`.

### The business rule

You can leave it out. With it, a change is noticed at once. ServiceNow has to reach Flawtrail for this.

1. Make up a long, random text of letters and digits and fill it in as **Secret for incoming calls**. Save.
2. Copy the address under **Incoming calls** on the plugin's page.
3. In ServiceNow, open **System Web Services → Outbound → REST Message** and make one called `Flawtrail`, with the address as its endpoint. Under **Authentication**, choose **Basic**, and make a basic auth profile with the user name `flawtrail` and the secret as the password.
4. In that REST message, make an HTTP method called `changed`: **POST**, with the same endpoint.
5. Make a business rule on the table. Tick **Advanced**, choose **async** and **Update**, and set the condition to **State changes** and **Correlation ID starts with** `flawtrail-`. Give it this script:

```js
(function executeRule(current) {
  var message = new sn_ws.RESTMessageV2("Flawtrail", "changed");
  message.setRequestHeader("Content-Type", "application/json");
  message.setRequestBody(JSON.stringify({ sys_id: current.getUniqueValue() }));
  message.execute();
})(current);
```

The plugin checks the secret, uses the call only to know which ticket to look at, and asks ServiceNow itself what became of it. Tickets that were linked by hand have no mark, so for those it looks every 15 minutes, or you leave the second half of the condition out.

## When something fails

The message says what to do, with ServiceNow's own words where they help. When a ticket couldn't be made automatically, the finding's ServiceNow panel says why and has the button to try again. Everything else is under **Latest runs** on the plugin's page.

- **ServiceNow left out impact, urgency.** ServiceNow says nothing when a table doesn't have a field, or when the account may not fill it in. The plugin compares, and the ticket is made without it. Take the field out of the settings, or give the account the right.
- **ServiceNow wants something in “Business service”.** A data policy says that a field must be filled in. Add it under **Other fields**.
- **The address answers with a page instead of data.** A developer instance that sleeps does that, and so does a portal or single sign-on in front of the instance.
- **ServiceNow is getting too many requests.** The plugin leaves it alone for as long as it asks.

## What it doesn't do

- Move, resolve or reopen tickets. A work note says what happened, and people move the ticket.
- Change the ticket when the finding's text changes later.
- Send pictures or evidence. A picture in the write-up becomes its description.
- Link the ticket to a configuration item. You can give every ticket the same one under **Other fields**: `cmdb_ci =` and its sys_id.
- Sign in with OAuth. Flawtrail never shows a plugin a password or key, and with OAuth the plugin would have to handle the access token itself.
