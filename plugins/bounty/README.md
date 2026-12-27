# Bug bounty

For people who hunt bugs on HackerOne and Bugcrowd, and for the agents that hunt with them. It follows every report you handed in, says whose turn it is, and helps you hand in the next one.

Do you run a programme and want its reports in Flawtrail? That is what the plugins for [HackerOne](../hackerone/README.md) and [Bugcrowd](../bugcrowd/README.md) are for.

![Everything that waits for you, and every report](screenshots/reports.png)

## How it fits together

| In Flawtrail | In bug bounty |
|---|---|
| An engagement of the type *Bug bounty* | One programme |
| Its customer | The company behind it, if you want to keep several programmes together |
| A finding | One report, from the first note to the payout |
| The discussion of the finding | What the programme wrote to you |
| An AI agent on the engagement | One of your hunters |

## What it does

- **Your turn** lists what waits for you, the most pressing first: a question from a programme, a fix that doesn't hold, a finding that is ready to hand in, test data to remove, and reports that nobody has tried again for a while. The number is in the menu, and the list can go on your home page.
- **Programmes** shows what happens by itself in each one, with a switch for bringing in new reports and one for skipping triage. A programme that has no engagement yet gets one, with all its reports, when you press the button.
- **Reports** shows every finding with where it stands, your rating and theirs, when it was last seen working, and what it paid.
- **The panel on a finding** has the same for one report, with the button for the next step.
- **What they write comes into the discussion** of the finding, as internal comments with the name and time from HackerOne. Your own messages come along too.
- **Handing in** fills in the platform's form from the finding: the text, the requests and answers, their name for the weakness, and the asset from their scope. It tells you what is missing and what you may not want to send, such as a cookie.
- **Checks** note that you tried it again and whether it still works. So you know before they ask, and see at once when a fix doesn't hold.

It looks at both platforms every 15 minutes. **Fetch now** does it at once.

![Answering a programme](screenshots/answer.png)

### What each platform lets a program do

Flawtrail does as much as their APIs allow, and for the rest it copies the text and opens the right page.

| | HackerOne | Bugcrowd | Somewhere else |
|---|---|---|---|
| Where a report stands | By itself | By itself | You record it |
| What they write | The whole conversation | Only that somebody wrote. Read it there | You read it there |
| Scope and rules | Yes | Yes | No |
| Handing in | From Flawtrail | You paste it in their form | You paste it in their form |
| Answering | You paste it there | You paste it there | You paste it there |
| What it paid | By itself | You fill it in | You fill it in |

## For AI agents

This plugin is made to be used by agents. One that is on the engagement gets these tools, with `bounty_` in front:

| Tool | What it does |
|---|---|
| `next` | What has to be done now, and with which tool |
| `list_reports`, `read_report` | Where reports stand, and one with its whole conversation |
| `programme` | What is in scope, what they don't want, rewards and news. To be read before anything is tested |
| `connect_programme` | Says which programme an engagement is for, what to call it, and whether new reports come in automatically. Only you can have them skip triage |
| `prepare` | Fills in the form for a finding, and says what is still missing |
| `record_check` | Notes that it was tried again, and whether it still works |
| `left_behind` | Remembers test data that has to be removed later |
| `ask_person` | Asks you for what an agent can't do: a login, a phone number, a decision |
| `done` | Takes something off the list |
| `record_report`, `bring_in` | Notes a report that was handed in elsewhere, or makes findings of them |
| `hand_in`, `reply` | Ask you to hand in a report, or to send an answer |

An agent never hands in or answers by itself. What it wrote waits under **Your turn** and **Requests** until you have read it, changed it if it needs that, and said yes. Handing in is refused while something is missing, so you don't get half a report to read.

[Connect an AI agent](../../docs/AGENTS.md) says how to give it access. In Claude Code, the skill `/flawtrail:bug-bounty` tells it how to work: read the rules first, prove it with the least harm, check again before handing in, and what to do when a programme answers.

## What leaves Flawtrail

Everything goes to `api.hackerone.com` and `hacker-api.bugcrowd.com`, and nowhere else.

| When | What they get |
|---|---|
| Every 15 minutes | Questions about your own reports, with your token |
| You or an agent look at a programme | Its handle |
| You press **Hand it in** for a programme on HackerOne | What is in the window: title, text, impact, severity, weakness and asset |

Everything else you carry over yourself with copy and paste. Internal evidence is never part of a report, and neither are comments. Pictures and files aren't sent: their APIs take only text, so you add those there. Flawtrail puts that on your list.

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
| Days between checks | After how long an open report shows up as *Check it again*. 14 unless you change it |
| Bring what they write into the discussion | On. Off means you only see that they wrote |

### Your first programme

**You have handed something in there.** Open **Bug bounty**. Under *Programmes* is every programme you have reports at. Press **Bring in all** beside one, or **Bring in all programmes** at the top. Each gets an engagement of its own with you as its lead, and a finding for every report.

**You are just starting there.** Make an engagement of the type *Bug bounty*. Open it, choose **Bug bounty programme** in its menu and paste the address of the programme's page. For one that is on neither platform, choose *Somewhere else*.

An engagement that is called like a programme you have reports at is tied to it by itself. A finding with the same title as a report belongs to that report.

### What happens by itself

Each programme has two settings. Change them under **Bug bounty → Programmes**, or on the engagement under *Programme settings*.

| Setting | On | Off |
|---|---|---|
| Bring in new reports | A report you handed in outside of Flawtrail is a finding within 15 minutes, and followed from the start | It waits under *Programmes* until you press **Bring in** |
| Skip triage | A finding is accepted once the platform has a report for it. It gets its number right away. Turning this on also accepts the ones that wait | You accept each one in triage |

Both are on for programmes that you bring in with the button, and off for the others. An agent can't turn on *Skip triage*, and what it finds waits for you until it is handed in.

Is the programme's name on the platform of little use to you? Write your own under *What to call it* in the same window. The title of the engagement is yours too: change it under **Settings** in the engagement. Neither has to be the programme's name once they are tied together.

### Moving a folder of notes

Do you keep reports as Markdown files? Let an agent such as Claude Code do the moving. Make an engagement for each programme, connect the agent to Flawtrail, open it in the folder, and ask:

> Move these notes into Flawtrail. Make a finding for each report, with its steps and proof, in the engagement of its programme, and record which ones are handed in. Don't hand in anything.

The findings wait in triage until you have accepted them, or until they belong to a report where *Skip triage* is on. Your files stay as they are.

## When something fails

The screen says what is wrong with a platform, in its own words. The other one keeps going. Everything else is under **Latest runs** on the plugin's page.

| Message | What to do |
|---|---|
| HackerOne or Bugcrowd doesn't accept the token | Make a new one. Bugcrowd's stop working after a while |
| It has no programme … that your account can see | Check the handle. A private programme needs your invitation accepted first |
| It didn't answer, so nobody knows whether it arrived | Wait a few minutes. Flawtrail looks whether the report is there, so that it isn't handed in twice |

## What it doesn't do

- Work with more than one account on each platform. Everybody in this Flawtrail shares it, so what comes in belongs to that hacker.
- Show reports to people who can't open the engagement, or anything of this to system owners.
- Close, withdraw or publish a report.
- Change your finding's text or severity when the programme changes its rating. It shows both.
