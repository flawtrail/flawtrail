# Running and testing the demo

How to start Flawtrail with its example data, what to try as each kind of user,
how to run the automated tests, and how to stop everything again. Written so
that a person or an AI agent can test the app without help.

For a demo on the internet that anybody may walk into, see
[A public demo](OPERATIONS.md#a-public-demo) instead.

Commands run from the repository root. They work in bash and in PowerShell
except where both forms are given.

## 1. What you need

- Node.js 24 (22.18 or later works) and pnpm 11: `corepack enable` provides the
  pnpm version the repository pins.
- Docker, running. PostgreSQL runs in a container.
- Google Chrome, for PDFs and for the end-to-end tests. `pnpm install` also
  downloads a Chrome for the PDF worker. If that download was skipped, set
  `PUPPETEER_EXECUTABLE_PATH` in `.env` to an installed Chrome.
- Free ports: 3000 (the app), 3010 (plugins) and 5442 (PostgreSQL).
  Storybook, if you start it, uses 6106.

## 2. Start the demo

### First time on a new checkout

```sh
corepack enable
pnpm install
pnpm setup:env    # writes .env with random secrets
```

To choose the password yourself, set `SEED_ADMIN_EMAIL` and
`SEED_ADMIN_PASSWORD` (10 or more characters) in `.env` now. The browser tests
need them. Then create the database and the example data:

```sh
pnpm db:up      # PostgreSQL in Docker, on localhost:5442
pnpm db:seed    # the database, the example organisation, people, engagements and findings
```

Both are safe to run again. `db:seed` skips the example organisation when
engagements already exist, and refuses when the installation is in use. After
an update of the code, `pnpm db:setup` brings the database up to date.

### Every time

```sh
pnpm db:up    # if PostgreSQL isn't running
pnpm dev      # the web app on http://localhost:3000, the PDF worker and the plugin host
```

`pnpm dev` keeps running in the foreground. An agent should start it as a
background process and poll for readiness instead of waiting on it.

The demo is ready when `http://localhost:3000/api/health` answers with
status 200 and `"ok": true`. The first start usually takes 15 to 60 seconds.
Each page also compiles on its first visit, so the first load of a page can
take a few seconds.

- The worker prints a line containing `"msg":"worker started"`. Without the
  worker, the app works but PDFs never finish rendering.
- The plugin host prints `plugin host started`. Without it, plugins don't run
  and everything else works.
- A 503 from `/api/health` means the app can't reach the database: run
  `pnpm db:up`.

**Spelling and grammar** in the editors need a LanguageTool server. Start one
with the `docker run` line in `.env.example` and set `LANGUAGETOOL_URL` in
`.env` before `pnpm dev`. Without it, editors use the browser's own spell
checker. `docker start flawtrail-languagetool` brings it back after a restart.

## 3. Sign in

Open http://localhost:3000. The administrator is `SEED_ADMIN_EMAIL` from
`.env`, or else `admin@flawtrail.local`. The password is `SEED_ADMIN_PASSWORD`
from `.env`, or else the one that `pnpm db:seed` printed. **Every demo person
below uses the same password.**

| Person | Role | Useful for |
|---|---|---|
| `ingrid.solberg@nordlys.example` | Security lead | QA review, delivery, insights, library, report themes, agents. The other settings are for the administrator |
| `jonas.berg@nordlys.example` | Pentester | Writing findings; triage in PT-26-016 |
| `aisha.rahman@nordlys.example` | Pentester | Lead on PT-26-016, the engagement with agents |
| `lars.eriksen@fjordsecurity.example` | External consultant | Only PT-26-014 and PT-27-001 are visible |
| `sofie.lund@fjordsecurity.example` | External consultant | Same engagements as Lars |
| `maria.haugen@nordlys.example` | System owner | Customer portal and mobile app: released findings, fixes, retests, risk |
| `erik.dahl@nordlys.example` | System owner | Payments API |
| `ida.nygaard@nordlys.example` | Developer | In the group *Portal developers*, which fixes the customer portal. Can't accept a risk |
| `kari.vik@fjellnett.example` | Customer contact | Works at Fjellnett, a customer: only what was delivered there |
| `emil.aas@fjordsecurity.example` | External consultant | Works for one customer, Kystkraft: nothing of Nordlys Energi or Fjellnett |
| `ole.strand@nordlys.example` | Viewer (CISO) | Delivered reports and insights only |

Other system owners in the seed are `henrik.moe`, `tor.bakken`,
`nina.pedersen` and `silje.nilsen`, all at `@nordlys.example`.

**Sign-in is rate limited.** Only wrong passwords count, and `pnpm dev` allows ten times
as many:
- 20 per 10 minutes from one address;
- 8 per 15 minutes for one account from one address.

Sign each person in once and reuse the session, for example with
Playwright's `storageState`, instead of signing in again for every check.
The counts are in the database. This clears them:

```sh
docker compose exec postgres psql -U flawtrail -c 'DELETE FROM "Counter"' flawtrail
```

### The example data

The seeded organisation is *Nordlys Energi*. *Fjord Security* is a hired
consultancy, and the *Recon agent* and *API fuzzing agent* are its AI agents.
Nordlys also tests for other companies, its customers *Fjellnett*,
*Kystkraft*, *Aster AS*, *Orbit AS* and *Havsund Ferries*
([Testing for customers](CUSTOMERS.md)). The last three have an
[asset inventory](INVENTORY.md).

| Engagement | Status | What it shows |
|---|---|---|
| PT-26-011 Customer portal | Delivered (v1) | Released findings: fixes in progress, a retest waiting, a risk accepted |
| PT-26-014 Payments API | Reporting | Tested by the consultancy: findings in QA, a Nuclei import in triage, the report being written |
| PT-26-016 Smart meter backend and mobile app | Testing | Both agents on the team, with their submissions waiting in triage |
| PT-26-008 SCADA historian | Delivered | An OT assessment in the Flawtrail theme, with a dot on the cover for each finding: one fix in progress, one risk accepted until a vendor upgrade |
| PT-26-003 Intranet | Closed | Everything fixed and retested |
| FJELL-26-001 Customer pages | Delivered | For the customer Fjellnett, whose IT manager follows the fixes |
| KYST-26-001 Outage API | Testing | For the customer Kystkraft, with a consultant who sees nothing else |
| ASTER-26-001 Portal and data centre | Testing | For the customer Aster AS: targets and findings that are linked to its asset inventory |
| PT-27-001 Remote access VPN | Planned | Scope and checklists ready, testing not started |

## 4. What to test

Each item below describes what should happen. Anything else is worth
reporting.

### Security team (Ingrid, or the administrator)

- **Home** says what is waiting for you: findings in QA, triage submissions,
  retests and deadlines. Each item links to the work itself.
- **Engagements → PT-26-014 Payments API** has these tabs: Overview,
  Findings, Triage, Report, Attack paths, Scope, Checklists, Journal and Settings.
- **Engagements → Test requests** has three tests that people ask for: a new one, one to test
  again, and one that waits for an answer. Choose days and testers and press *Create
  engagement*. The new engagement lists what is still open from last time. *SCADA historian*
  should have been tested again already, and says so.
- **Journal → Activity log** in PT-26-014 has what the team ran. Add an entry, search,
  and press *Was this us?*.
- **A finding:**
  - Open one, edit its text, and wait for *Saved*. A reload keeps the change.
  - *Send to QA* moves a draft to review. A reviewer marks it *Ready*.
- **New finding:** start blank or from a template. Type *Stored XSS in the chat* as the
  title and *Similar findings* shows the one from PT-26-011, with its text to start from. CVSS, CWE, OWASP, affected
  targets and evidence (HTTP requests and screenshots) are all on the finding
  page.
- **Black out a password:** paste a screenshot on a finding page (click beside
  the text first), then *Black out or mark up*. Drag over the password and press
  *Use this picture*: only the new picture is uploaded. For one that is already
  there, use ⋯ beside it. That deletes the original, and says so if a delivered
  report still shows it.
  - Keys: `B` black out, `L` blur, `R` box, `A` arrow, `C` crop, `V` select. `Enter` adds a
    mark, the arrow keys move it, with `Shift` they change its size, and
    `Ctrl+Enter` saves.
- **Report tab:**
  - Sections on the left, a live page preview on the right. Drag the divider beside
    the preview to make it wider or narrower, or hide it with the cross.
  - The report includes only findings that are *Ready*.
  - *Deliver report…* freezes a numbered version and renders its PDF. This
    needs the worker running.
  - *⋯ → Customer letter…* on a delivered report is one page without details that the
    customer can show to others. It is off until the administrator turns it on under
    *Settings → Organisation and SLAs*. So are
    [reports by link](FIRST-STEPS.md#a-report-by-link).
  - [A password on the PDF](FIRST-STEPS.md#a-password-on-the-pdf) is turned on in the
    engagement's own *Settings*.
- **Asset inventory** (choose *Aster AS* above the list):
  - Open *Data centre Oslo* and then `10.42.16.24`: its ports, names, certificate, who
    to call and the findings on it. *Back* returns to the same place in the list.
  - Its **Screenshots** have the sign-in page from the spring and from now, beside each other with *Compare*. So have
    `status.aster.example` and `files.aster.example`. On `staging.portal.aster.example` a password is blacked out.
  - *Orbit AS* uses the same address for another machine. The two never mix.
  - **Review** has what waits for an answer: a new address, a value that two sources
    disagree on, a person nobody knows.
  - **Import** takes a file from Nmap and other port scanners, and shows what would
    change first.
  - **Engagements → ASTER-26-001 → Scope** says that updates are available: ServiceNow
    moved one server to another team. Accept it there, or keep what you have.
  - Settings → Asset inventory: fields, sources, history, and who sees it.
- **Insights:**
  - The period control changes every figure.
  - A table view is available.
  - CSV exports download.
- **Library** (templates, checklists, snippets, search synonyms, report components, custom
  fields), **Settings**, and the **Audit log**. Under *Components*, choose one and look at it in another
  theme or with 50 findings.
- **Themes as code:** Settings → Report themes → New theme → *Assurance*, or
  *Fathom*, *Perimeter* or *Flawtrail* for ones that draw their pages from the
  findings. *Stripes*, *Monogram* and *Mosaic* do that with your name and one
  colour: change the colour and see everything follow.
  - Settings shows what the theme declares: Brand, Cover, Pages, Contact page.
  - In *Code*, change `footer.vue` and watch the pages. Type a mistake: the
    preview keeps the last working version and *Publish* is off.
- **What a change does to reports:** change a colour in a theme, then ⋯ → *View
  changes*. Each page is shown before and after, and *Publish* says which reports get it.
  Untick one there, and it stays as it is. *Don't update the theme* in its Settings does the same.
- **Appearance** (administrator): Settings → Appearance. Pick a colour, warm greys, a menu in
  your colour or sharp corners, and see the example follow in light and in
  dark. Severity colours stay as they are. *Reset to default* undoes it.
  Settings → Display has each person's own text size, spacing and contrast.
- **Sharing a theme:** Settings → Report themes → a theme → ⋯ → *Share this
  theme*. The pages show Fjellvakt Security, an invented company, instead of
  yours. *Browse* shows the built-in themes, and those of others when
  Settings → Plugins → Sources looks for them.
- **Locking:** in PT-26-003 or another delivered engagement, ⋯ → *Lock…*. Type
  the passphrase back with one letter wrong: it says in which group. Afterwards its
  findings can't be opened or searched for, and old links lead to a page that says so. *Unlock* brings
  everything back. If you lose the passphrase, only starting over does, as in section 6.
  [How it works](OLD-ENGAGEMENTS.md).
- **Command palette:** `Ctrl+K`, or `Cmd+K` on a Mac.

### Importing findings (Jonas or Aisha, in PT-26-016)

- **Findings → New finding → Import from files**, then **Download an
  example**, and drop that file into the same window. Open the finding in the
  list to see where its text went, then import it.
- **… → Download findings** gives a ZIP of all findings. Drop it into another
  engagement: they come in with their screenshots. In the same engagement they
  are recognised by their titles and unticked.
- [Findings as Markdown files](MARKDOWN-FINDINGS.md) says how to write them.
- The same window takes a project from SysReptor or a report from Ghostwriter,
  and **Library → Finding templates → Import** takes their templates.
  [Moving here from SysReptor or Ghostwriter](IMPORTING.md) says which files,
  and what comes along.

### The inbox (Jonas, then Ingrid)

- As Jonas: **Findings → New finding**. Write a title and leave the engagement
  on *Not sure*. The report goes to the inbox, and **My reports** in the menu
  follows it. It isn't in **Findings** yet.
- As Ingrid or the administrator: **Inbox** lists it with the reports the demo
  comes with.
  - *Message broker answers without a password* says where it seems to belong,
    going by its address. *Invoice PDFs open for anyone with the link* has a
    system but no open engagement. Nobody knows the third.
  - *Accept…* asks for the engagement and the system. The report becomes a
    draft with a number, and is in **Findings** from then on. *Add to
    existing finding* gives its targets and evidence to an existing finding instead.
  - *Dismiss* takes a reason, which Jonas can read.
  - Keys: `j`, `k`, `x`, `a` and `d`, as in triage.

### Triage (Jonas or Aisha, in PT-26-016)

- Agent and scanner submissions are listed, with the agent or tool as the
  source.
- Keys:
  - `j` and `k` move through the list;
  - `a` accepts, and the submission becomes a draft finding with a number;
  - `d` dismisses, with an optional reason;
  - `m` merges into an existing finding;
  - `x` selects;
  - `Enter` opens the submission.
- **Import scan** reads Burp, Nessus, Nuclei, ZAP and SARIF files. A repeat
  of an existing finding adds its targets to that finding instead of creating
  a duplicate.

### Agents, through the API

1. As Ingrid or the administrator: **Settings → Agents and API keys**, and **Add API key** on
   the row of Recon agent. The key is shown once.
2. Call the API with `Authorization: Bearer <API key>`:

   ```sh
   curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/v1/me
   curl -H "Authorization: Bearer $TOKEN" http://localhost:3000/api/v1/engagements
   curl -X POST -H "Authorization: Bearer $TOKEN" -H "content-type: application/json" \
     -d '{"title":"Test submission","severity":"low","system":"METER","description":"Found while testing."}' \
     http://localhost:3000/api/v1/engagements/<engagement id>/findings
   ```

   `/api/v1/engagements` lists the engagement ids. The Recon agent is a
   member of PT-26-016 only.
3. The submission appears in PT-26-016's **Triage** tab, and the call appears
   in the **Audit log** under the agent's name.
   Something it can't place goes to `/api/v1/inbox` with the same fields and a
   `hint`, and appears in the **Inbox**.
4. The agent must not reach other engagements or the normal app API
   (`/api/...` outside `/api/v1`). Those calls are refused.
5. The same tools are available over MCP at `http://localhost:3000/api/mcp`
   with the same header.
6. Revoke the key afterwards on the same settings page.

`/api/v1` refuses a browser session (401) by design: it accepts API keys and connected apps only.

### Consultant (Lars)

- The engagement list shows only PT-26-014 and PT-27-001.
- Opening another engagement's address directly is refused.

### System owner (Maria)

- **Home** and **Findings** show *My findings*: released findings for the
  customer portal and the mobile app only.
- **A finding:**
  - assign people or a group to fix it;
  - see the deadline set by severity;
  - *Request a retest*;
  - *Accept risk* with a reason and an expiry date;
  - comment.
- **Systems → Request a test**: write something, leave the page, and find the draft again
  under **Engagements → Test requests**. Her request for the customer portal is there too, with
  where it stands.
- **Systems → Customer portal → Add** makes a colleague or a group a technical contact there.
- Owners can't edit the finding text and can't send it to QA.
- PT-26-011 shows the delivered report with *Download PDF*. Only roles that may download
  Word get to choose between the two.
- There are no Triage or Journal tabs. Internal comments and internal
  evidence are hidden.

### Viewer (Ole)

Delivered reports and insights only. Nothing can be edited.

### Across the app

- **Two people at once:** open the same finding as two different people in
  two separate browser profiles. Text, carets, facts, evidence and comments
  appear live for both. Reports work the same way.
- **Dark mode and text size:** *Appearance* in the account menu at the bottom of the
  sidebar, or *Use dark appearance* in the command palette.
- **Language:** *Settings → Your account → Language*. In Norwegian Bokmål, the menu,
  the home page, that page and emails change. The other pages are still in English.
- **Phone widths:** around 400px wide.
- **Passkeys:** add one under **Account and sessions** in the account menu (it asks for the
  password), sign out, and use *Sign in with a passkey*. An administrator can
  turn passkeys off under **Settings → Sign-in**.
- **Two-factor authentication:** turn it on under **Account and sessions** with any
  authenticator app, sign out, and sign in with the password and a code. The
  people in the seed have none. Once an administrator has one, they can ask
  everyone for it under **Settings → Sign-in**.
- **Spelling:** type "aplication" in an English finding. It gets a wavy
  underline; click it or press `F7` for suggestions.
- **Synonyms:** searching "XSS" also finds "cross-site scripting". The common
  terms are there from the start; whoever looks after the library
  changes them in **Library → Search synonyms**.
- **Email** (administrator): **Settings → Email** needs a mail server. This one
  keeps everything to itself:
  `docker run --rm -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.27`.
  Fill in server `127.0.0.1`, port `1025`, encryption *None* and any address to
  send from. When the app itself runs in Docker, the server is
  `host.docker.internal`, and `127.0.0.1:` has to go from the command. *Send me a
  test email*, turn email on, then deliver PT-26-014 and read two or three minutes
  later at http://localhost:8025 what the owners of its system get. Everyone
  chooses under **Settings → Notifications** what they hear about.
- **Webhooks** (administrator): **Settings → Webhooks**. Addresses on this
  machine are refused unless `WEBHOOK_ALLOWED_HOSTS` allows them.
- **Plugins** (administrator): **Settings → Plugins → Browse**. Install
  *Example* to see everything a plugin can add: a panel and buttons on
  findings, a widget for the home page, a screen in the sidebar, an import
  format, an export, a report component, tools for AI agents and a warning before delivery. *Toolbox* and *More scanners* contact nothing, so they are
  safe to try too.
- **Status and API reference** (administrator): **Settings → Status** and
  **Settings → API reference**. Status says "not reporting" for a service that
  has been silent for three minutes.

Known limitations are listed at the end of the [README](../README.md#known-limitations-and-next-steps).
Don't report those as bugs.

The **AI assistant** is off until someone sets up a provider in **Settings →
AI assistant**. That also adds *Draft with AI* under **New finding**,
*Suggest facts with AI* to the details of a finding, a field for an advisory
to *Find affected* and *Ask in plain words* to the asset inventory, and
*Design assistant* to the theme and component designers, where a logo, screenshots and
PDFs can go with the description. It needs an API key, and real calls are
billed. Leave it off unless you were asked to test it. The end-to-end suite
tests it against a local stand-in, so nothing is billed.

### Reporting a problem

For each problem, give:
- who was signed in;
- the page address;
- the steps you took;
- what you expected and what happened instead;
- a screenshot, and any browser console error or failed request.

## 5. Automated tests

```sh
pnpm test                                # unit tests in every package (about 2,000)
E2E_CHANNEL=chrome pnpm test:e2e         # Playwright, desktop and phone, in your installed Chrome
```

In PowerShell, start the end-to-end tests with
`$env:E2E_CHANNEL="chrome"; pnpm test:e2e`.

- **Server:** the end-to-end suite uses the app on port 3000. When nothing
  is running there, it starts the web app itself, without the PDF worker.
- **Data:** the suite needs the seeded example data. Tests that change data
  clean up after themselves, but their activity stays in the audit log.
- **Sign-ins:** each run signs in four people first, and some tests get a password wrong
  on purpose. If the rate limit ever refuses a run, the command at the end of *Sign in*
  clears the counts.
- **Expected skips:** on the phone project, about 100 tests are skipped. Those
  test the API, the keyboard or shared settings and run once, on desktop.
- **Without `E2E_CHANNEL`:** Playwright uses its own browser build. That needs
  a one-time `pnpm --filter @flawtrail/web exec playwright install chromium`.

## 6. Reset the demo data

```sh
pnpm db:reset    # wipes the database, builds it again and adds the example data
```

This deletes everything in the database. Everyone must sign in again
afterwards, including saved test sessions.

**If you are an AI agent, ask the user before you run it.** Outside a terminal
the command refuses to run without `--yes`.

Uploaded files in `.data/uploads` are not deleted, but nothing refers to them
after a reset.

## 7. Stop the demo

```sh
pnpm demo:stop             # stops the app, the worker and PostgreSQL
pnpm demo:stop --keep-db   # stops the app and the worker; leaves PostgreSQL running
```

`demo:stop` stops every Node process that runs from this checkout:
- the web app;
- the PDF worker and the Chrome it drives;
- the plugin host;
- Storybook;
- a dev server that Playwright started.

It then stops the PostgreSQL container. A LanguageTool container keeps running
until `docker stop flawtrail-languagetool`. Editor tooling and other projects are
left alone. The data stays in the Docker volume, so `pnpm db:up` and
`pnpm dev` bring the demo back as it was.

Use it even when `pnpm dev` ran in a background shell. Stopping that shell
often leaves the Node processes running, and on Windows it always does. In
an interactive terminal, `Ctrl+C` stops `pnpm dev`, and then
`docker compose stop postgres` stops the database.

Check that it stopped:
- `http://localhost:3000/api/health` no longer connects;
- `docker compose ps` lists nothing running.

`docker compose down -v` removes the containers and **deletes the database
volume**. Don't use it to stop the demo.
