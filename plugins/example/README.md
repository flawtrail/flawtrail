# Example

Uses every way a plugin can extend Flawtrail, once. It is meant to be read next to `docs/PLUGIN-DEVELOPMENT.md` and does nothing useful on its own.

![The panel beside a finding](screenshots/panel.png)

- **Finding page:** a panel and two buttons.
- **Home page:** a widget with the findings you see, by severity.
- **Sidebar:** a screen of its own that counts findings by severity.
- **Import and export:** a small text list, and a list of titles.
- **Before delivery:** a warning about long titles.
- **Report components:** a stamp.
- **Incoming webhooks:** adds a note to an engagement when the sender signs it with your secret.
- **AI agents:** two tools, one that reads and one that asks first.

It contacts nothing, unless you fill in a test address and press “Send to the test address”, or say yes to a note that an agent wants to send there.

## For AI agents

A plugin can bring tools for agents. This one has two, of the two kinds most plugins need:

- **Count findings** (`count_findings`) only reads, so the agent gets its answer at once: how many released findings it can see, by severity.
- **Send a note to the test address** (`send_note`) sends something out of Flawtrail, so it asks first. Nothing happens until a person has said yes.

Each tool has two parts. `plugin.json` describes it for the agent: what it does, how far it may go (its `level`) and what to fill in. `src/server.ts` has the code, under `tools` with the same name.

This is what happens when an agent uses `send_note`:

1. `reviews.send_note` runs. Without a test address it throws, and the agent reads why. Otherwise it says where the note goes.
2. The request waits under **Requests**. A person reads the note and where it goes, changes the text if they like, and presses **Send** or says no.
3. Only after a yes does `tools.send_note` run, with the text as that person left it.

The tests in `test/plugin.test.ts` go through the same steps.
