/** Something that is typed, and what the terminal says then. */
export interface Step {
  typed: string;
  answer: string;
}
/** Steps in a terminal, and what comes of them. The answers are the tool's own. */
export interface Session {
  does: string;
  steps: Step[];
  /** Where it ends up, and what is there then. */
  where: string;
  got: { title: string; text: string }[];
}

export const RUN: Session = {
  does: "Run a tool",
  steps: [
    {
      typed: "flawtrail run -- nmap -sV meter-api.nordlys.example",
      answer: `Starting Nmap 7.95 ( https://nmap.org ) at 2027-02-09 14:02 CET
Nmap scan report for meter-api.nordlys.example (203.0.113.20)
Host is up (0.011s latency).
Not shown: 998 filtered tcp ports (no-response)
PORT     STATE SERVICE  VERSION
443/tcp  open  ssl/http nginx 1.26.2
8443/tcp open  ssl/http Node.js Express framework

Nmap done: 1 IP address (1 host up) scanned in 241.30 seconds
flawtrail: logged in PT-26-016.`,
    },
  ],
  where: "In the activity log",
  got: [
    { title: "Who", text: "Aisha Rahman, with the command line tool" },
    { title: "When", text: "14:02 to 14:06" },
    { title: "Command", text: "nmap -sV meter-api.nordlys.example" },
    { title: "Target", text: "meter-api.nordlys.example" },
    { title: "How it went", text: "Exit code 0" },
    { title: "What it wrote", text: "Stays on your computer" },
  ],
};
export const SCAN: Session = {
  does: "Bring in a scan",
  steps: [
    {
      typed: "nuclei -l hosts.txt -jsonl | flawtrail import -",
      answer: `File   Scanner  New  Updated  Known  Left out
stdin  nuclei   2    0        1      0

What is new waits in triage.`,
    },
  ],
  where: "In triage",
  got: [
    { title: "New", text: "Two findings, with what Nuclei saw as proof" },
    { title: "Known", text: "One was there from the last scan. It isn't made twice" },
    { title: "Also reads", text: "Burp Suite, Nessus, ZAP and SARIF" },
  ],
};
export const SESSIONS: Session[] = [
  RUN,
  {
    does: "Hand in a finding",
    steps: [
      {
        typed: "cat finding.md",
        answer: `---
title: Any customer can read the readings of others
severity: high
cwe: 639
affected:
  - GET /v2/readings?meterId={id}
---

## Description
The API checks **who** calls, but not whose meter it is.`,
      },
      { typed: "flawtrail new finding.md", answer: "Submitted to the triage queue of PT-26-016. A tester will review it." },
    ],
    where: "In triage",
    got: [
      { title: "Title", text: "Any customer can read the readings of others" },
      { title: "Severity", text: "High, as the file says" },
      { title: "Affected", text: "GET /v2/readings?meterId={id}" },
      { title: "Proof", text: "Pictures and requests in the file go along" },
      { title: "Waits for", text: "A person who accepts it" },
    ],
  },
  SCAN,
  {
    does: "Answer a customer",
    steps: [
      {
        typed: 'flawtrail log at "2027-02-09 14:05" --target meter-api.nordlys.example',
        answer: `Yes, this looks like us
One entry about that address within 15 minutes of it.

When              Took  Who           Tool  Target                     What          Outcome
2027-02-09 14:02  4m1s  Aisha Rahman  nmap  meter-api.nordlys.example  nmap -sV me…  Exit code 0`,
      },
    ],
    where: "Nothing changes",
    got: [
      { title: "It reads", text: "What the team has in the log around that time" },
      { title: "In a script", text: "The exit code is 0 for yes, 10 for maybe and 11 for nothing in the log" },
      { title: "It never says no", text: "That nobody wrote it down doesn't mean that nobody did it" },
    ],
  },
];
/** A password in a command, and what is left of it. */
export const HIDDEN: Step = {
  typed: "flawtrail run --dry-run -- curl -u admin:hunter2 https://app.example/admin",
  answer: `This would be sent. Nothing was run, and nothing was sent.

Server      https://pentest.example.com
Engagement  PT-26-014
Tool        curl
Command     curl -u admin:… https://app.example/admin
Target      https://app.example/admin
Also        when it starts and ends, and its exit code
Its output  not sent. Add --output to send the end of it

Hidden: a password.`,
};

/** The ways to install it, each with its logo. The guide (docs/COMMAND-LINE.md) has the same commands, word for word. */
export const INSTALLS = [
  { name: "pipx", logo: "simple-icons:pipx", colour: "text-ink", code: "pipx install flawtrail-cli", says: "Update it with pipx upgrade flawtrail-cli." },
  { name: "uv", logo: "simple-icons:uv", colour: "text-[#a73bb3] dark:text-[#de7be6]", code: "uv tool install flawtrail-cli", says: "Update it with uv tool upgrade flawtrail-cli." },
  { name: "Go", logo: "simple-icons:go", colour: "text-[#007f9c] dark:text-[#35c4e4]", code: "go install github.com/flawtrail/flawtrail-go/cmd/flawtrail@latest", says: "Go builds it from the source. The same line updates it." },
];
/** The finished files, for whoever has neither. */
export const RELEASES = "https://github.com/flawtrail/flawtrail-go/releases";
/** The first minute with it, as the guide has it. */
export const FIRST_MINUTE = `flawtrail login https://pentest.example.com   # opens your browser: press Allow
flawtrail use PT-26-014                       # the engagement for this folder
flawtrail run -- nmap -sV app.example         # runs as always, and is in the activity log
flawtrail new finding.md                      # hands in a finding`;

/** The libraries, each with a heading of its own in the guide, where the code is taken from. */
export const LIBRARIES = [
  { name: "Python", logo: "simple-icons:python", colour: "text-[#3776ab] dark:text-[#6aa9dc]", language: "python", install: 'pip install "flawtrail[sign-in]"', to: "https://github.com/flawtrail/flawtrail-python#readme", says: "Python 3.10 or newer. The same with await is there too." },
  { name: "Go", logo: "simple-icons:go", colour: "text-[#007f9c] dark:text-[#35c4e4]", language: "go", install: "go get github.com/flawtrail/flawtrail-go", to: "https://pkg.go.dev/github.com/flawtrail/flawtrail-go", says: "The command line tool is made with it." },
];
