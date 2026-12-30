# Data retention

An engagement from three years ago still says how to get into a system, and often nobody has
fixed all of it. Nobody needs it every day either. There are two things you can do:

- [Lock it](#lock-one-away): everything secret becomes one encrypted file, and only a
  passphrase opens it again. Somebody does this by hand, one engagement at a time.
- [Delete parts after a time](#delete-after-a-time): evidence and drafts go so many months after the
  report was delivered. Off unless you turn it on.

Neither works in a [public demo](OPERATIONS.md#a-public-demo).

## Lock one away

Open an engagement whose report is delivered, and choose **Lock** under its three dots or in
its **Settings**. Its lead can do this, and whoever manages all engagements, if their role
has *Lock and unlock delivered engagements*. *Admin* and *Security lead* have it. An agent
or a connected app never can.

1. Read what goes and what stays. Findings that are still open are counted, and you have to say
   that you mean them too. Write why, if you want: the team can read that afterwards.
2. You get a **passphrase**: seven groups of five letters and digits, without those that look alike.
   Put it in your password manager or on paper, somewhere a colleague can find it too.
3. Type it back from there, all of it. Nothing happens before that.

> **Only the passphrase can unlock it.** Flawtrail shows it once and doesn't keep it. If you lose it,
> the engagement is gone for good. Whoever runs the server can't open it, and neither can we.

Locking takes from some seconds to some minutes, and you can close the page. The file is
written, read back and compared with what it was made from. Only then is anything deleted here. If something
goes wrong before that, the engagement is as it was and says why.

### What goes, and what stays

| In the encrypted file, and deleted here | Can still be read |
|---|---|
| Findings with their texts, earlier versions, retests and who fixes them | How many there were of each severity, and when each was released, due and fixed |
| Evidence, screenshots and other files | The code, title, type, customer, systems, dates and team |
| Comments, the journal, the [activity log](ACTIVITY-LOG.md), checklists, scope and attack paths | That it is locked, who did it, when and why |
| The report, its delivered PDFs and [their password](FIRST-STEPS.md#a-password-on-the-pdf), the customer letter | In the audit log: who did what kind of thing, and when |
| What somebody wrote when they [asked for the test](ASKING.md) | |
| What plugins keep about it: tickets, and values stored for it or its findings | |

Deleted, and not in the file either: [links to the report](FIRST-STEPS.md#a-report-by-link). They
don't work again after unlocking. Make a new one if somebody needs it.

Not reached by this:

- What has left Flawtrail: downloads, emails, tickets in other systems, messages in a chat.
- [Backups from before](OPERATIONS.md#what-is-locked-or-deleted). The dialog says for how long yours are kept.
- Something a plugin stored for all engagements together, and its own log, which goes after two weeks.
- A picture that another engagement uses too. It stays there.
- What the [asset inventory](INVENTORY.md) knows about the customer: assets, their details and their screenshots, also those that it took
  over from this engagement. Which findings an asset is linked to goes in the file.

### Numbers afterwards

- **Insights:** what was found and fixed, how fast, and how much of it in time stays the same.
- **Open, overdue and risk** don't count it any more, on the home page, a system's page and in
  Insights. Nobody can work on what is in there, and nobody is reminded of a deadline or of an accepted risk
  that ends. That is why you are asked about open findings first.
- **Last tested** and the history on a system's page stay.
- The engagement and its systems can't move to another customer until it is unlocked.

An old link to one of its findings, an export or its report leads to its page, which says that it is locked. So does
the search for a finding's number. Agents and the API get the answer 423. Owners and
assignees hear that it is locked, and not why or by whom.

### Open it again

Press **Unlock** on its page and type the passphrase. Capitals, spaces and hyphens don't matter, and
a slip of the pen is pointed out before it counts as an attempt.

- **Read-only for 24 hours.** The same people as before can read everything and download the report. Nobody can
  change anything. Then it is locked again with the same passphrase, or sooner with **Lock now**.
- **Permanently.** Everything is as it was, and work can go on. Lock it again later, and you get a new passphrase.

What changed in the meantime counts:

- The team, the systems and the customer are those of today. Somebody who left the team doesn't get in again.
- Where a person's account is gone, whoever unlocks it stands in as the author, and nobody stands in as
  the one who has to fix something. A group, plugin or template that is gone is left out. The audit log
  says how many.
- Deadlines are those from before. What is overdue is overdue again.

After ten wrong passphrases in a quarter of an hour you have to wait. Each is in the audit log, and
a [webhook](WEBHOOKS.md) can listen for `wrong_passphrase`.

## Delete after a time

Under **Settings → Data retention**, choose how many months after delivery, and what goes:

| | |
|---|---|
| **Evidence** | Screenshots, requests and other files. The delivered PDFs stay, with the pictures printed in them |
| **Comments, notes and drafts** | Discussions, the journal, and earlier versions of the findings |
| **Activity log** | Commands, targets and output that testers and agents wrote down. The delivered PDFs stay, with the entries printed in them |
| **Audit log details** | It keeps who did what kind of thing, and when |
| **Entire engagement** | Everything, also when it is locked. It waits while released findings are open |
| **Reminder to lock it** | Deletes nothing. Locking needs somebody who keeps the passphrase, so people are asked to do it |

A customer can have a time of its own, or none at all, for example because of a contract. That is on the
customer's page, under **Data retention**.

**Nothing goes without a warning.** 30 days before, and 7 days before once more, the lead and the
administrators get an [email](OPERATIONS.md#email), if email is on. The engagement's page says it too, and
**Upcoming** in the settings lists all of them. So also after you turn it on for the first time, the
first deletion is 30 days away. The same goes when you change what is deleted.

**Keep longer** from any of these places: choose a day, three years away at most, and write why. A report
that is delivered again starts its time from the beginning.

What is deleted can't be brought back, except from a backup that still has it. The audit log says
what kind of thing was deleted and how many, and never what it was.
