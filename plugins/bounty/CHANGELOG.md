# Changelog

## 1.6.1

A line marks what is chosen of *Open* and *Closed*, and a switch that is off stands out better from the page.

## 1.6.0

- **The scope of a programme is in its engagement.** What is in scope and what isn't comes from HackerOne
  or Bugcrowd as soon as an engagement belongs to a programme, with what the programme says about each
  target and whether it pays for it. Engagements that you have already get theirs with the first fetch.
- **It follows when the programme changes it**, within an hour. *To do* and the panel on the engagement say
  what is out of scope now and what is new, and it stays there until you have seen it.
- What you wrote in the scope yourself stays as it is. *Keep the scope up to date*, in *Programme settings*
  and under *Programmes*, turns it off for one programme. Its targets then stay, and you can change them.
- A button always does what it says. When the page got news while you pressed one, such as *Import* during a
  fetch, nothing happened.
- The plugin asks for a new permission, to keep the scope of engagements up to date. It needs Flawtrail
  0.1.0-beta.18.

## 1.5.0

- **What Bugcrowd answered can be kept.** Its API only tells that somebody wrote. Paste one answer or
  the whole conversation with *Paste what they wrote* on the finding, or let an agent save it. It goes
  into the discussion with who pasted it and when, and *To do* knows what they asked. Paste the
  conversation again later, and only what is new is added.
- **Correct the status of a report**, also as *Not applicable*, *Informational*, *Not reproducible* or
  *Out of scope*, and with a reason. An agent can do it too. The report says who set it and what the
  platform still says, and what the platform says next counts again.
- **Rules for testing** on each engagement: the headers to send, the highest request rate, whether
  scanning is allowed, which accounts to use, what never to do, and the link. You or an agent fill
  them in, and agents get them before they test. What looks like a password, a token or a key is
  refused.
- Agents see which findings came in from a platform without a text, so that they can write it.
- When an agent asks you to submit a report with pictures, it knows that they don't go along and
  where you find them, and can tell you.

## 1.4.1

Usual words for what it does. You *submit* a report instead of handing it in, and *import* reports
instead of bringing them in. *Your turn* is called *To do*, and a report shows its *Status* and whether
it is waiting for you or for them. The names of the tools for agents are the same.

## 1.4.0

- **The same report isn't sent twice.** Did somebody hand it in on HackerOne while it waited for your
  yes? Flawtrail looks for a report with the same title at the programme, when you open the window and
  again before it sends. It says which report that is, and you press *It is handed in already* on the
  finding. When HackerOne doesn't answer, the window opens all the same, but nothing is sent.
- The window says why pictures and files don't go along: with files, HackerOne would have its own AI
  rewrite the report.

## 1.3.0

- Findings in triage are easy to see: under *Your turn* with one line for each engagement, among
  the reports, and in what agents get. Each one says that it is in triage.
- An answer can have pictures and files with it. The window shows them, and those of a report that
  you hand in, so that you can copy or save them there.
- What you only began on Bugcrowd is no longer taken for a report. A finding that was made of such
  a draft stays, and says so.
- You can say that a report is a duplicate, for which Bugcrowd's API has no word. *Change* beside
  a report on the Bug bounty page does it.
- Agents see the programme's own names for weaknesses. A name that was chosen by its CWE or by a
  few words is always said, and one that isn't on their list gets the ones that come close.
- It warns when a note for the team seems to be in the text of a report.

## 1.2.0

- **Programmes** on the Bug bounty page shows each programme with two switches: *Bring in new
  reports* and *Skip triage*. The same two are on the engagement, under *Programme settings*.
- *Skip triage* accepts findings that HackerOne or Bugcrowd has a report for, also those that wait
  already. They get their number and can be worked on. Only a person can turn it on.
- A programme without an engagement needs one press: it makes the engagement, brings in every report
  and follows them from then on. Several programmes can be done together.
- *Bring in* on that page does it right there, and says how far it is. A long list no longer waits
  15 minutes for its next part.
- It has two new permissions: to make engagements when you ask for one, and to take findings out of
  triage.

## 1.1.0

- Brings in new reports automatically, for each engagement that you choose: tick it under Bring
  them in, or under Bug bounty programme. They go to triage, where you accept each one.
- A programme can have a name of your own.

## 1.0.0

The first public version.
