---
name: write-plugin
description: Writes, changes and checks plugins for Flawtrail - buttons and panels on findings, widgets for the home page, scanner importers, exports, checks before delivery, events, schedules and screens. Use when the user wants a Flawtrail plugin, wants Flawtrail to talk to another system such as a ticket tracker or chat, wants to import a scanner format it doesn't know, or works on a folder with a Flawtrail plugin.json.
license: MIT
---

# Write a plugin for Flawtrail

A plugin is a folder with a `plugin.json`, a backend in TypeScript and perhaps a screen.
It becomes one file that an administrator installs. It runs in a sandbox and reaches only
what its `plugin.json` asks for and an administrator allowed.

## Before you write

1. Find the Flawtrail source: the plugin tools are part of it. If you aren't in a copy, ask
   where one is, or whether you may clone `https://github.com/flawtrail/flawtrail`, and
   run `pnpm install` there.
2. Read `docs/PLUGIN-DEVELOPMENT.md` there, all of it. It is the truth about what exists,
   and changes with the version. Don't write from memory.
3. Read `plugins/example`, which uses every feature once, and the official plugin that is
   most like yours: `jira`, `github-issues`, `azure-devops` and `servicenow` for tickets, `slack` and `teams` for messages, `scanners` for a
   scanner format, `bloodhound` for a large import, `hackerone` for something that is fetched
   regularly, `markdown-export` for an export, `attack` for something that reports show,
   `planner` for a screen of its own, `letterbox` for files, encryption and keys, `censys` for
   looking up what is in the asset inventory, `servicenow-cmdb` for bringing assets from a register.
4. Does it belong in a plugin at all? `docs/CORE-OR-PLUGIN.md` says when it doesn't.

Then say in a few lines what it will do, which permissions and hosts it needs and what
leaves Flawtrail. Ask before you go on if something of that is the user's to decide.

## Make it

```sh
pnpm plugin new plugins/my-plugin       # makes the folder
pnpm plugin check plugins/my-plugin     # checks it and shows what it asks for
pnpm plugin build plugins/my-plugin     # makes the file to install
```

What people get wrong most:

- **It isn't Node.** No `fs`, `Buffer`, `crypto`, `setTimeout`, `Intl` or global `fetch`.
  Everything goes through `flawtrail`, the second argument of each handler.
- **Nothing survives between runs.** Keep it in `flawtrail.storage`.
- **A report runs no code of yours.** It shows what you stored with a finding or an
  engagement under a key that `report` in `plugin.json` names. Whoever can open the report
  can read that, so put nothing internal in it (*What reports show* in the guide).
- **There are limits** for time, memory and calls, and they are short for a button. Work
  through a large input in parts.
- **Ask for as little as you can.** Each permission and host is read by a person who
  decides whether to trust it. `{site}` in `hosts` is an address that an administrator types.
- **Never put a secret in the code.** Use a setting of the type `secret`. The backend never
  sees its value: Flawtrail adds it to requests to the hosts it is for.
- **Errors are for people:** throw an `Error` with a sentence that says what to do.
- **Treat every answer from outside as unknown.** Check its shape before you use it, and
  don't put it in a link or a screen unchecked.
- **A version is one file for good.** Raise `version` after somebody installed it, also when
  only the README or the icon changed. An official one also says what is new, under that
  version in its `CHANGELOG.md`.
- **People update plugins without updating Flawtrail.** When it uses something that came with
  a certain version, set `minFlawtrail` in `plugin.json` to that version.

## Prove that it works

- Write tests in `test/` with the test kit (*Tests* in the guide): the normal way, an
  answer that is wrong or empty, a person without the right, and what is sent outside.
  Run `pnpm --filter @flawtrail/plugins exec vitest run my-plugin`.
- Run `pnpm plugin check` again. It should ask for nothing that you can't explain.
- Try it in a running Flawtrail when there is one: *Allow your own plugins* under
  **Settings → Plugins → Rules**, then **Install from a file**. That is a safety setting, so
  the user turns it on, not you.
- The README says first what the plugin does and what leaves Flawtrail. Use made-up data in
  pictures.

Say at the end what you tested and what you couldn't, such as the real service behind it.
