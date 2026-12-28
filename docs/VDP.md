# A page for vulnerability reports

Somebody outside your company finds a vulnerability in one of your systems. Where do they send it?
[Flawtrail VDP](https://github.com/flawtrail/vdp) is a page of your own for that. They don't need an
account, they can stay anonymous, and the report is encrypted in their browser, so that only you can
read it. A page like this is often called a VDP, for *vulnerability disclosure policy*.

It is a small server of its own, with its own repository. You can use it without Flawtrail.

> **This is version 0.1, and no one outside the project has reviewed the encryption yet.** Try it out,
> but don't use it for real reports before that has happened.

![The page of an invented power company: a button to report a vulnerability, response times by severity, and what is in scope](images/vdp.png)

## Try it

You need [Node.js](https://nodejs.org) 24, [pnpm](https://pnpm.io) and Git.

```sh
git clone https://github.com/flawtrail/vdp && cd vdp
pnpm install
pnpm dev nordlys     # or kelpie, or havdal: three invented companies
```

It prints the address of the page. Report something there, then run the command it prints to read the
report as the company would.

## Make it yours

One file, `page.yaml`, has everything the page says and how it looks:

```yaml
name: Nordlys Energi
address: https://security.nordlys.example

look:
  colour: "#0f5c4d"
  menu: colour

response:
  first: { critical: 24 hours, high: 3 days }
  fixed: { critical: 7 days, high: 30 days }

scope:
  - asset: portal.nordlys.example
  - asset: Smart meters
    note: They can cut the power.
    in scope: false

messages:
  - kind: away
    from: 12-22
    until: 01-04
```

- **Only the name and the address are required.** What you leave out isn't on the page, so it promises
  nothing that you haven't written.
- **Severity** can be a level, CVSS 4.0, CVSS 3.1, or all three. CVSS is asked as questions that make
  sense to somebody who has never used it.
- **Messages** say that you are on holiday, that you already know about something, or that you don't take
  reports at the moment. Holidays also move the date that you promise to answer by.
- **Your own CSS, logo and typeface** go next to the file.

[Everything you can set](https://github.com/flawtrail/vdp/blob/main/docs/PAGE.md) is in the page's own
documentation.

## Put it online

Your keys are made on your own computer, and stay there:

```sh
pnpm desk setup https://security.example.com "Example"
```

This makes the keys and a page to start from, and prints the two settings that the server needs. Neither
of them is secret. The server is one container and one folder, without a database.
[Hosting](https://github.com/flawtrail/vdp/blob/main/docs/HOSTING.md) has the rest: Docker, certificates,
your own proxy, limits and backups.

- **Keep a copy of `desk/keys.json` in a safe place**, such as a password manager. Without it nobody can
  read the reports, and that includes us.
- **Run the page on a server of its own**, not next to Flawtrail. If somebody breaks in, encrypted files
  are all they find.

## Read a report and reply

A plugin that brings the reports into Flawtrail is on its way. Until then there is a command line tool, on
the computer that has the keys:

```sh
pnpm desk fetch
pnpm desk reply NE-2026-001 "Thank you, we see it too." \
  --status confirmed --severity high
```

The first one downloads and decrypts what is new, attachments too. The second one replies. The reporter
got a private link when they sent the report, and sees your reply there, with the status, your rating
next to theirs, and when they will hear from you again.

To follow the vulnerability in Flawtrail, choose *Findings → New finding*, paste the text, and leave the
engagement on *Not sure*. It then waits in the [inbox](DEMO.md#the-inbox-jonas-then-ingrid) until somebody
has decided where it belongs.

## What the encryption protects

| If somebody breaks into the server | |
|---|---|
| Can they read the reports that are there? | No. They are encrypted with a key that only you have |
| Can they reply in your name? | Not to anybody who has sent a report already. Your replies are signed on your computer |
| Can they read what is written later? | **Yes, if they change the code that the page sends to browsers.** That is true of every page that encrypts in the browser |

People who don't want to rely on the page can encrypt their report themselves, with
[age](https://age-encryption.org) and the public key that the page shows.
[How the encryption works](https://github.com/flawtrail/vdp/blob/main/docs/PROTOCOL.md) has every detail,
for whoever wants to review it. Please do, and
[tell us what you find](https://github.com/flawtrail/vdp/blob/main/SECURITY.md).

## Or a bug bounty platform?

They go together. HackerOne and Bugcrowd bring you people who look for vulnerabilities, and handle the
payments. A page of your own is for everybody else who comes across something. The plugins for
[HackerOne](../plugins/hackerone/README.md) and [Bugcrowd](../plugins/bugcrowd/README.md) bring their
reports into the inbox.
