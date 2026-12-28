# Bug bounty

For people who hunt bugs on HackerOne and Bugcrowd, and for the agents that hunt with them. It follows every report you submitted, says what you have to do, and helps you submit the next one.

Do you run a programme and want its reports in Flawtrail? That is what the plugins for [HackerOne](../hackerone/README.md) and [Bugcrowd](../bugcrowd/README.md) are for.

![What there is to do, and every report](screenshots/reports.png)

## How it fits together

| In Flawtrail | In bug bounty |
|---|---|
| An engagement of the type *Bug bounty* | One programme |
| Its customer | The company behind it, if you want to keep several programmes together |
| A finding | One report, from the first note to the payout |
| The discussion of the finding | What the programme wrote to you |
| An AI agent on the engagement | One of your hunters |

## What it does

- **To do** lists what waits for you, the most pressing first: a question from a programme, a fix that doesn't work, a finding that is ready to submit, findings that wait in triage, a programme that changed its scope, test data to remove, and reports that nobody has tried again for a while. The number is in the menu, and the list can go on your home page.
- **The scope of a programme** is on the *Scope* page of its engagement, and follows when the programme changes it. See [The scope](#the-scope).
- **Programmes** has a switch for the scope, one for importing new reports automatically and one for skipping triage. A programme that has no engagement yet gets one, with all its reports, when you press the button.
- **Reports** shows every finding with its status, your rating and theirs, when it was last seen working, and what it paid. The ones in triage are there too.
- **The panel on a finding** has the same for one report, with the button for the next step.
- **What they write is imported into the discussion** of the finding, as internal comments with the name and time from HackerOne. Your own messages come along too.
- **Submitting** fills in the platform's form from the finding: the text, the requests and answers, their name for the weakness, and the asset from their scope. It tells you what is missing and what you may not want to send, such as a cookie or a note for the team. When it had to guess their name for the weakness, it says so.
- **Pictures and files** are in the window when you submit or answer, to copy or save, and you add them there yourself. Bugcrowd takes nothing from another program, and HackerOne takes a report exactly as you wrote it only without files: with files, its own AI would rewrite it.
- **Nothing goes out twice.** Before it sends, Flawtrail checks whether HackerOne has a report with the same title at that programme that belongs to no finding here. Then it doesn't send, and says which one it is. Press **Already submitted** on the finding and give the number.
- **Checks** note that you tried it again and whether it still works. So you know before they ask, and see at once when a fix doesn't work.

It looks for reports every 15 minutes, and at the scope of each programme every hour. **Fetch now** looks for reports at once.

![Answering a programme](screenshots/answer.png)

### What each platform lets a program do

Flawtrail does as much as their APIs allow, and for the rest it copies the text and opens the right page.

| | HackerOne | Bugcrowd | Somewhere else |
|---|---|---|---|
| Status of a report | Automatic | Automatic, but not that it is a duplicate | You record it |
| What they write | The whole conversation | Only that somebody wrote. You paste it | You paste it |
| Scope | Automatic | Automatic | You fill it in |
| Rules | For agents | For agents | No |
| Submitting | From Flawtrail | You paste it in their form | You paste it in their form |
| Answering | You paste it there | You paste it there | You paste it there |
| What it paid | Automatic | You fill it in | You fill it in |

### What Bugcrowd doesn't tell

**What they wrote.** Bugcrowd's API only tells that somebody wrote. Press **Paste what they wrote** on the finding, and paste one answer or the whole conversation. It goes into the discussion of the finding as an internal comment, with who pasted it and when. Paste the conversation again after the next answer, and only what is new is added.

**Where it really stands.** The API doesn't say that a report is a duplicate, for example. It looks like any other that nobody has decided about. Press **Change** beside the report, or **Update** on its finding, choose where it stands, and add the reason if you like. Flawtrail shows who set it and what Bugcrowd still says. When Bugcrowd says something new, that counts again.

An agent can do both with `record_report`.

**Drafts.** What you only began on Bugcrowd isn't a report, so Flawtrail leaves it out until you submit it there. Did an earlier version make a finding of a draft? The finding stays, and says that it is only a draft on Bugcrowd.

## The scope

As soon as an engagement belongs to a programme on HackerOne or Bugcrowd, the programme's targets are on its *Scope* page: what is in scope, what isn't, and in the notes what the programme says about each and whether it pays for it. A target that takes reports without paying for them is in scope, with *No bounty* in its notes. Everybody on the engagement sees them, and so does every agent before it tests.

- **When the programme changes its scope**, Flawtrail changes it too, within an hour. *To do* and the panel on the engagement say what is out of scope now and what is new, until you press **Got it**. The activity of the engagement keeps it.
- **What you wrote there yourself is yours.** Flawtrail never changes or removes it. A target that you have already doesn't appear twice. Do you have it out of scope and the programme has it in scope? Then both are there, and the page says so.
- You can't change the programme's targets, because the next fetch would undo that, but you can choose their system.
- **To stop it**, turn off *Keep the scope up to date* for the programme. Its targets stay as they are, and you can change them. The same happens when the engagement no longer belongs to the programme, when it is delivered or closed, and when the plugin is removed. Turn it on again, and those that you didn't change follow once more.
- When a platform doesn't answer, or suddenly lists nothing at all, everything stays, and the panel on the engagement says so.
- Flawtrail takes up to 1,000 targets of a programme, first of all everything that is out of scope. If there are more, the first line says how many are only on the programme's page.

## Rules for testing

Every programme has its own: a header that each request has to have, a highest request rate, no scanners. They stand somewhere in a long text. Press **Rules for testing** on the engagement and fill in what theirs say, or let an agent read the page and do it. Everybody on the engagement sees them, and every agent gets them before it tests.

Write which accounts to use, and never their passwords. Flawtrail refuses what looks like a password, a token or a key.

## For AI agents

This plugin is made to be used by agents. One that is on the engagement gets these tools, with `bounty_` in front:

| Tool | What it does |
|---|---|
| `next` | What has to be done now and with which tool, which findings wait in triage or have no text yet, and the rules for testing |
| `list_reports`, `read_report` | Reports with their status, and one with its whole conversation |
| `programme` | The rules for testing, what is in scope, what they don't want, rewards, news, and their names for the weaknesses. To be read before anything is tested |
| `record_rules` | Saves the rules for testing |
| `connect_programme` | Says which programme an engagement is for, what to call it, and whether new reports come in automatically. Only you can have them skip triage, or stop the scope from following |
| `prepare` | Fills in the form for a finding, and says what is still missing |
| `record_check` | Notes that it was tried again, and whether it still works |
| `left_behind` | Remembers test data that has to be removed later |
| `ask_person` | Asks you for what an agent can't do: a login, a phone number, a decision |
| `done` | Takes something off the list |
| `record_report` | Links a finding to a report that was submitted elsewhere, corrects its status, and saves what they wrote |
| `bring_in` | Imports reports that have no finding |
| `hand_in`, `reply` | Ask you to submit a report, or to send an answer, with pictures if it needs them |

An agent never submits or answers on its own. What it wrote waits under **To do** and **Requests** until you have read it, changed it if it needs that, and said yes. Submitting is refused while something is missing, so you don't get half a report to read.

The text of a finding becomes the report. What is only for you, such as what is left to do or which account it used, an agent writes in a comment on the finding, and comments never leave Flawtrail.

[Connect an AI agent](../../docs/AGENTS.md) says how to give it access. In Claude Code, the skill `/flawtrail:bug-bounty` tells it how to work: read the rules first, prove it with the least harm, check again before submitting, and what to do when a programme answers.

## What leaves Flawtrail

Everything goes to `api.hackerone.com` and `hacker-api.bugcrowd.com`, and nowhere else.

| When | What they get |
|---|---|
| Every 15 minutes | Questions about your own reports, with your token |
| Every hour | The handles of the programmes you have engagements for, to read their scope |
| You or an agent look at a programme | Its handle |
| You or an agent get a report for HackerOne ready | Its handle, and a question about your own reports |
| You press **Submit report** for a programme on HackerOne | What is in the window: title, text, impact, severity, weakness and asset |

Everything else you carry over yourself with copy and paste. Internal evidence is never part of a report, and neither are comments. Pictures and files aren't sent, so you add those there. Flawtrail puts that on your list.

## Set it up

You need a token for each platform you use. One is enough. An administrator fills them in under **Settings → Plugins → Bug bounty**. They are stored encrypted, and no agent can read them.

### HackerOne

1. Sign in as the hacker, open **User settings → API token** and create one.
2. Fill in your username and the token.

### Bugcrowd

1. Open [API credentials](https://bugcrowd.com/settings/api_credentials) in your settings and create a token. Bugcrowd wants to have verified who you are first.
2. Fill in both parts with the colon between them, as Bugcrowd shows it. It stops working after the time you chose there, 90 days if you left it alone.

### The settings

| Setting | What it does |
|---|---|
| HackerOne username, HackerOne API token | Both, or neither |
| Bugcrowd API token | Empty if you don't use Bugcrowd |
| Days between checks | How long an open report can go without a check before it shows up under *To do*. 14 unless you change it |
| Import their messages into the discussion | On. Off means you only see that they wrote |

### Your first programme

**You have submitted a report there.** Open **Bug bounty**. Under *Programmes* is every programme you have reports at. Press **Import all** beside one, or **Import all programmes** at the top. Each gets an engagement of its own with you as its lead, and a finding for every report.

**You are just starting there.** Create an engagement of the type *Bug bounty*. Open it, choose **Bug bounty programme** in its menu and paste the address of the programme's page. For one that is on neither platform, choose *Somewhere else*.

An engagement with the same name as a programme you have reports at is connected to it automatically. A finding with the same title as a report belongs to that report.

### What happens automatically

Each programme has three settings. Change them under **Bug bounty → Programmes**, or on the engagement under *Programme settings*.

| Setting | On | Off |
|---|---|---|
| Keep the scope up to date | The scope of the engagement is the one of the programme, and follows it | The targets stay as they are, and you change them yourself |
| Import new reports | A report you submitted outside of Flawtrail is a finding within 15 minutes, and followed from the start | It waits under *Programmes* until you press **Import** |
| Skip triage | A finding is accepted once the platform has a report for it. It gets its number right away. Turning this on also accepts the ones that wait | You accept each one in triage |

*Keep the scope up to date* is on for every programme. The other two are on for programmes that you import with the button, and off for the others. An agent can't turn on *Skip triage*, and what it finds waits for you until it is submitted. It can't stop the scope from following either.

Is the programme's name on the platform of little use to you? Write your own under *What to call it* in the same window. The title of the engagement is yours too: change it under **Settings** in the engagement. Neither has to be the programme's name once they are connected.

### Moving a folder of notes

Do you keep reports as Markdown files? Let an agent such as Claude Code do the moving. Create an engagement for each programme, connect the agent to Flawtrail, open it in the folder, and ask:

> Move these notes into Flawtrail. Make a finding for each report, with its steps and proof, in the engagement of its programme, and record which ones are submitted. Don't submit anything.

The findings wait in triage until you have accepted them, or until they belong to a report where *Skip triage* is on. Your files stay as they are.

## When something fails

The screen says what is wrong with a platform, in its own words. The other one keeps going. Everything else is under **Recent runs** on the plugin's page.

| Message | What to do |
|---|---|
| HackerOne or Bugcrowd doesn't accept the token | Create a new one. Bugcrowd's expire |
| It has no programme … that your account can see | Check the handle. A private programme needs your invitation accepted first |
| It didn't answer, so nobody knows whether it arrived | Wait a few minutes. Flawtrail checks whether the report is there, so that it isn't submitted twice |

## What it doesn't do

- Work with more than one account on each platform. Everybody in this Flawtrail shares it, so what comes in belongs to that hacker.
- Show reports to people who can't open the engagement, or anything of this to system owners.
- Close, withdraw or publish a report.
- Change your finding's text or severity when the programme changes its rating. It shows both.
