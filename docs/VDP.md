# A page for vulnerability reports

Somebody outside your company finds a vulnerability in one of your systems. Where do they send it?
[Flawtrail VDP](https://github.com/flawtrail/vdp) is a page of your own for that. They don't need an
account, they can stay anonymous, and the report is encrypted in their browser, so that only you can
read it. A page like this is often called a VDP, for *vulnerability disclosure policy*.

It is a small server of its own, with its own repository. With the plugin
[Letterbox](../plugins/letterbox/README.md) the reports come into Flawtrail, where you reply to them and edit
the page. You can also use it without Flawtrail, with a command line tool.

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
documentation. In Flawtrail you don't need the file: Letterbox has a form for all of it, with a preview, and
can import and download `page.yaml`.

## Put it online

Run the page on a server of its own, not next to Flawtrail. If somebody breaks in, encrypted files are all
they find. The server is one container and one folder, without a database.
[Hosting](https://github.com/flawtrail/vdp/blob/main/docs/HOSTING.md) has the details: Docker, certificates,
your own proxy, limits and backups.

### With Flawtrail

This needs Flawtrail 0.1.0-beta.16 or newer.

1. Install **Letterbox** under **Settings → Plugins → Browse**. Flawtrail makes the keys.
2. Press **Save a copy** in its settings, and keep the file in a password manager. Without a copy, nobody can
   read the reports if Flawtrail's database or its `SECRETS_KEY` is lost, and that includes us.
3. Open **Letterbox → Setup** and follow the steps. It has the commands for the server, with your public key in
   them, and finds the page when it runs.
4. Fill in the page under **Letterbox → Page**, and publish it.

Flawtrail asks the page for reports every 5 minutes. The page doesn't know where Flawtrail is, so nothing has to
be opened in your firewall.

### With the command line tool

Your keys are made on your own computer, and stay there:

```sh
pnpm desk setup https://security.example.com "Example"
```

This makes the keys and a page to start from, and prints the two settings that the server needs. Neither
of them is secret.

**Keep a copy of `desk/keys.json` in a safe place**, such as a password manager. Without it nobody can
read the reports, and that includes us. Letterbox can use the same file, if you want to
[move to Flawtrail later](../plugins/letterbox/README.md#set-it-up).

## Read a report and reply

**In Flawtrail**, a new report lands in the [inbox](DEMO.md#the-inbox-jonas-then-ingrid) with its files. Accept
it there as a finding, or dismiss it. Under **Letterbox** you reply, change the status and the severity, and see
what waits for you and which of the dates you promised are close.

![A report in Letterbox: what the reporter wrote, the conversation, and both severities side by side](images/letterbox.png)

**With the command line tool**, on the computer that has the keys:

```sh
pnpm desk fetch
pnpm desk reply NE-2026-001 "Thank you, we see it too." \
  --status confirmed --severity high
```

The first one downloads and decrypts what is new, attachments too. The second one replies. The reporter
got a private link when they sent the report, and sees your reply there, with the status, your rating
next to theirs, and when they will hear from you again.

Use one of the two, not both: each deletes a report from the server when it has fetched it.

## What the encryption protects

| If somebody breaks into the server | |
|---|---|
| Can they read the reports that are there? | No. They are encrypted with a key that only you have |
| Can they reply in your name? | Not to anybody who has sent a report already. Your replies are signed where the keys are |
| Can they read what is written later? | **Yes, if they change the code that the page sends to browsers.** That is true of every page that encrypts in the browser |

The keys are in Flawtrail if you use Letterbox, and on your own computer if you use the command line tool. In
Flawtrail they are stored encrypted, and not even the plugin sees them. Whoever runs Flawtrail can get at them,
as at everything else in it.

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
