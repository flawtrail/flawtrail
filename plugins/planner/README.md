# Planning

Shows who tests what and when, on one time line, warns when somebody is booked twice or away, and assigns testers.

![Eight people over three months, with holidays, a conference and training: two people are booked twice, and two while they are away](screenshots/planning.png)

**Nothing leaves Flawtrail.** The plugin contacts nothing. It reads engagements (their dates, status and team), who can test, and when they are away. It can't change any of it by itself: *Assign* opens a window of Flawtrail's own, where you choose and save.

## What it shows

**Planning** in the sidebar has a row for each person and a bar for each engagement, from its first day to its last. Switch to **Engagements** for a row for each engagement with its testers. You can show 4 weeks, 3 months or 6 months.

- Everyone whose role is about testing has a row, also with nothing planned, so you see who is free. People who plan, such as security leads, get one once they test something.
- Point at a bar, or go to it with the keyboard, to see the dates, status, role, customer, type and team. Click it to open the engagement.
- Planned, running and reporting engagements are always there. Delivered and closed ones are grey. Cancelled ones are left out.
- When your organisation uses time away, holidays, conferences and training are on the row of whoever is away, as a striped bar. **Time away** at the top is where you add your own. It is a window of Flawtrail's, and an administrator turns the whole thing on there.
- On a phone it is a list with the dates in words. What is wrong is counted under a name, and a tap shows it in full.

**On your home page**, the widget *Needs planning* shows [what needs attention](#what-needs-attention) without opening the time line. Add it with **Edit → Add widgets**.

It remembers for each person which rows and how much time they chose last.

### Assigning somebody

- **Assign** at the top asks which engagement, then who and when.
- The button beside a person puts that person on the team of the engagement you choose.
- The button beside an engagement opens its team and dates.

![The window for a team and its dates, which says that somebody is on another test and on holiday](screenshots/assign.png)

The window lists everyone whose role lets them write findings, by role: pentesters first, then external consultants and any roles your organisation made itself, and people who plan last. It says who is free in the days you chose, and what the others are on: another test, a holiday or a conference. In the calendar, those days are red, with the reason below. Opened from an engagement, that goes for its whole team. You can still choose those days. Nothing is saved until you press *Save*, and the plan follows at once.

You see these buttons where you may change the team in Flawtrail anyway: security leads everywhere, and a lead on their own engagements until those are delivered.

**Being on a team lets somebody open the engagement**, and taking them off ends that at once. That is why the window is Flawtrail's and not the plugin's.

### What needs attention

Above the time line, only when there is something. On a phone it is one number beside the dates. Each one opens a list with links, and a button to change the team or the dates.

| It says | When |
|---|---|
| Booked twice | Somebody tests two things on the same day, today or later |
| Booked while away | Somebody is on holiday, at a conference or in training during a test they lead or do, today or later |
| Without a tester | The dates are set, but the team has no lead or tester |
| Past the last day | The last day is over, but the engagement is still planned or in testing |
| Without dates | The first or the last day is missing, or the last one is before the first |

These cover all your open engagements, also the ones outside the time you are looking at.

## What counts as booked twice

Two engagements with the same person as **lead or tester**, on at least one day in common. The last day of a test counts as a working day. When one test ends on Friday and the next starts on Monday, that is fine.

- **Leads count, because they test.** In Flawtrail, leads and testers are the roles that write findings, and many tests have only a lead.
- **QA reviewers and observers don't count.** A reviewer's work comes after the testing, and an observer reads along. Their bars have a dashed outline and never give a warning.
- **Agents have no row.** An AI agent can test several things at once. It is named with the rest of the team.
- **Reporting counts.** The days were planned for that test, until they are over.
- **Delivered and closed don't count.** The testing is done.
- **Weekends count like other days,** since some tests have to run then.

## Who sees what

You see the engagements you can open in Flawtrail, and nothing else. A consultant sees their own, a security lead sees all of them. So **an empty row doesn't mean that somebody is free**: they can be on something you can't open. For the same reason two people can see different warnings.

The screen is there for people who test or who can see every engagement, not for system owners. Somebody from outside sees no other people than those on their own engagements. Engagements that are kept away from plugins aren't on it for anyone.

## For AI agents

Agents get two tools. Both only read:

- **See who is booked** lists who leads or does which tests in a period. Engagements that are over aren't in it.
- **See what needs planning** lists [what needs attention](#what-needs-attention), without who is booked while away.

An agent sees the engagements it is on and the people on them. It sees no others, and not when somebody is away. So it can't know who is free, and the tool tells it not to say so. What an agent reads goes to whoever runs that agent.

## What it can't do

- It can't make engagements, and it doesn't assign AI agents. Both are done under **Engagements**.
- Bars can't be dragged. Change the dates in the window.
- It doesn't know about sick leave or part-time work. Time away is only there when people add it, with the button or from the menu under their name, or when a plugin brings it from another system.
- It counts whole days, not hours. Two small tests in the same week are a warning, also when there is time for both.
- It reads up to 30,000 engagements, the open ones first. With more it says that some are missing.

### What it asks for

- **Read engagements:** the dates, status and team are the plan.
- **Read who works here:** names, roles and consultancies, for the rows of people with nothing planned.
- **Read when people are away:** the dates, and whether it is a holiday, a conference or training. Flawtrail knows no reasons, and nothing at all until an administrator turns it on.
