# Contributing

Thank you for helping. Bug reports, fixes, documentation, translations and plugins
are all welcome. [Translating Flawtrail](docs/TRANSLATING.md) says how to add a
language or put a word right.

Found a security vulnerability? Please follow [SECURITY.md](SECURITY.md) instead of
opening an issue. Everybody who takes part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Before you write code

- **A bug or a small fix:** just send it.
- **A new feature:** open an issue first, so nobody builds something that
  doesn't fit. [Core or plugin?](docs/CORE-OR-PLUGIN.md) explains where features
  belong. Anything about one named product or file format is a plugin, and
  [you can build one](docs/PLUGIN-DEVELOPMENT.md) without changing Flawtrail.

## Get it running

You need Node.js 24, Docker and Chrome.

```sh
corepack enable
pnpm install
pnpm setup:env      # .env with random secrets
pnpm db:up          # PostgreSQL in Docker
pnpm db:seed        # example data; prints the password everyone in it shares
pnpm dev            # http://localhost:3000
```

[docs/DEMO.md](docs/DEMO.md) says who to sign in as and what to try.
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) explains how it fits together.

## Before you build a component

```sh
pnpm storybook      # http://localhost:6106
```

Storybook shows the buttons, fields, badges, notices and other parts we already
have, in light and dark. Look there first. If something almost fits, change it
rather than make a second one.

A new shared component needs a story with its name, in `apps/storybook/stories`.
Shared means `packages/ui`, the components of the report in `packages/renderer`,
and `app`, `home`, `insights` and `sec` in `apps/web/app/components`. A test says
which one has no story. A part of a single page doesn't need one, but it is welcome if
others may want to use it.

## Check your change

```sh
pnpm typecheck
pnpm test
pnpm audit
```

Tests that need PostgreSQL make a database of their own next to yours, such as
`flawtrail_test`, and never open the one you work in.

For the browser tests, set `SEED_ADMIN_EMAIL=admin@flawtrail.local` and a
`SEED_ADMIN_PASSWORD` in `.env` **before** `pnpm db:seed`. With `pnpm dev` running:

```sh
E2E_CHANNEL=chrome pnpm test:e2e      # PowerShell: $env:E2E_CHANNEL="chrome"; pnpm test:e2e
```

The tests of the plugin list and of theme updates are skipped unless `.env` has the
`PLUGIN_` settings that `.github/workflows/checks.yml` writes there.

GitHub runs the rest on every pull request, but the browser tests only before a
release. So run those yourself when you change a page or the API. When you change how
people write together, `apps/web/e2e/several-servers.spec.ts` says how to run it with two
web servers. When you change how pictures, reports or lists are read, `apps/web/e2e/load/run.ts`
says how to measure a copy with hundreds of engagements and screenshots.

A few things the tests insist on:

- every request that changes something records it in the audit log;
- pages show no console errors, in light or dark mode, on a desktop or a phone;
- everybody can use every page: WCAG 2.2 AA, checked with axe over each page
  (`apps/web/e2e/accessibility.spec.ts`) and with the keyboard alone (`by-keyboard.spec.ts`).
  What can be dragged needs another way too;
- access is decided on the server. Hiding a button is not enough.

Please add a test for what you change. For anything people see, add a screenshot
to the pull request, with example data only.

## Changing the database

1. Change `packages/db/prisma/schema.prisma`.
2. `pnpm db:migration --name what-it-does` writes the SQL to
   `packages/db/prisma/migrations` and says what would be lost. Read it. A
   renamed column comes out as one dropped and one added, which loses what was in
   it, so write that one by hand. Leave `BEGIN;` first and `COMMIT;` last, so a
   failed update leaves nothing half done.
3. `pnpm db:setup` applies it, and `pnpm db:check` compares the result with the
   schema.

People have data they can't recreate. So a migration only adds, or moves data
before it removes anything, and one that has been released is never changed: write
the next one. Say in the changelog what someone updating has to know.
[How a release is made](docs/RELEASING.md) is written down too.

## Words

Write for someone who has never seen Flawtrail: short sentences, the words people
use, no exclamation marks. Say what happens, and in an error what to do next.
Comments explain why. The code says what.

Texts are in `locales/en`, not in the code: `$t("home.queue.empty")` in the app, `sayError`
in the API. After a change there, run `pnpm i18n:sync`, which tells the other languages, and
`pnpm i18n:check`. You don't have to translate anything. Files whose texts are still in the
code are in `apps/web/texts-left.txt`; a new one can't be added. The website has its texts in
`apps/website/locales`.

## Licence of what you send

You keep the copyright. What you send gets the licence of the part it changes:

- **Flawtrail itself:** the [AGPL, version 3](LICENSE). The project owner may also
  offer Flawtrail under other terms, such as a paid licence for a company that can't
  use the AGPL. That takes a yes from everyone who wrote a part of it, so please
  read the [contributor agreement](CLA.md), one page, and tick its box in your
  pull request. A change without it won't be merged.
- **`packages/plugin-kit`, `plugins`, `themes` and `ai/flawtrail`:** the
  [MIT licence](packages/plugin-kit/LICENSE), without the agreement.

Don't paste code whose licence doesn't allow that, and don't add anything from an
employer or a customer without their yes.
