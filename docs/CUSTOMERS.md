# Testing for customers

A consultancy tests for many customers, and none of them may see that the others
exist. In Flawtrail each customer has its own systems, engagements and people,
with a wall around them. You work across all of them, with one library, one set of
themes and one planner.

If you only test what is your own, you never meet any of this. There is no
**Customers** in the menu until the first one is there.

## The first customer

1. Open **Settings → Customers** and press **New customer**. You need a role that
   sees and manages every engagement, such as Security lead.
2. Give it a name and a key. The key begins the codes of its engagements:
   `FJELL-26-001`. Each customer has a count of its own, so a code says nothing
   about how many others you have.
3. Choose the report theme its engagements start with, if it isn't your default.
4. Press **New engagement** on the customer's page. Only its own systems can be
   chosen there, and only colleagues who work for it can lead it.

The report says **Prepared for** and the customer's name on the cover. In a header,
a footer or a theme written as code, it is `{customer}`.

Have you tested for them before? **⋯ → Move to this customer** on the customer's page
takes systems and engagements that are already in Flawtrail. What hangs together moves together,
and you see the whole list first.

## Let the customer in

**Add** beside *Works at …* on the customer's page makes an account for somebody
who works there. From then on they see what you delivered, with its fixes,
deadlines and discussion, and can download the report themselves, as a PDF. To let them
have it as Word too, give their role *Download reports as Word*. If the PDF
[has a password](FIRST-STEPS.md#a-password-on-the-pdf), they see it beside the download.

For somebody who needs the report once and no account, there is
[a report by link](FIRST-STEPS.md#a-report-by-link).

| Role | What they see | What they do |
|---|---|---|
| **Customer contact** | Everything delivered to their company | Assign findings, request retests, accept risk, comment |
| **System owner** | Findings on the systems they own, and the whole report of an engagement that has one of them | The same, for those systems |
| **Developer** | Findings they were asked to fix, and those on systems they work on | Work on the fix, request a retest, comment |
| **Viewer** | Everything delivered to their company | Reads |

They can also [request a test](ASKING.md) of their own systems, once you turn that on.

A customer can have as many people as it likes, in different roles. They choose who
fixes what among their own people, one by one or [as a group](GROUPS.md). Email about new findings and deadlines goes to the
owners of the system and to every customer contact.

Whatever their role says, people at a customer never see:

- an engagement before its report is delivered, not even that it is planned, unless they
  [asked for the test](ASKING.md) themselves: then they see the days and who leads it;
- drafts, triage, internal comments and internal evidence;
- the customer's notes, which are for your own people;
- your library, planner, themes, or anybody who works for another customer.

Did you write an internal comment that they should read after all? **Share with owners and
assignees**, in the menu of your own comment, shares that one, once the finding is released. What was
said around it stays internal: if it answers an internal comment, they are told that it
does, but not what that says or who wrote it.

Do you let accounts be created on first sign-in, under **Settings → Sign-in**? Such
an account is a colleague of yours. So list only your own domains there, and add the
people of a customer under People before they sign in.

## Colleagues who work for some customers

A colleague normally gets in to every customer that their role lets them in to. For
somebody who shouldn't, such as a freelancer or a hired consultancy, open them under
**Settings → People** and set **Customer access** to **Selected customers**.

They then see those customers only: nothing of the others, and nothing that is your
own organisation's. Whatever their role allows that reaches over every customer, such
as managing people, plugins or the audit log, doesn't count for them. The page says
which of it that is.

## What the walls hold

The walls are checked on the server, for every request, in one place
([how](ARCHITECTURE.md#access-packagesdbsrcaccessts)). For something of another
customer, the answer is the same as for something that doesn't exist. That goes for
pages, search, numbers, files, pictures, exports, emails, live editing and the API.
A test asks every address of the API with another customer's ids.

There is one exception, for your own people: a system's key is unique in the whole
installation. A colleague who works for some customers only, and makes a system with a
key that another customer already has, is told that the key is taken, but not by whom.

An engagement and its systems always belong to the same customer. So do a finding,
its system, and whoever is asked to fix it. A group of a customer has only people of that
customer in it, and yours who work for it. One of your own can work on a customer's system:
only those in it who may see that customer get anything from it.

## What customers share

It is one installation, with one database. These are yours, and reach over all
customers:

- **The library:** finding templates, checklists and snippets. Take a customer's
  name and addresses out before you save a finding as a template.
- **Plugins and webhooks:** what an administrator installs or sets up gets news of
  every customer, unless an engagement is closed to plugins under its Settings.
- **Settings:** fix deadlines, roles, sign-in and the AI provider are the same for
  all. AI and plugins can be turned off for one engagement.
- **Backups:** there is one, with everybody in it.

Does a contract say that a customer's data must be in a database of its own, or in
another country? Give that customer an installation of its own. Several can run on
one server: each in its own folder, with its own `COMPOSE_PROJECT_NAME`, `WEB_PORT`
and `POSTGRES_PORT` in `.env`.
