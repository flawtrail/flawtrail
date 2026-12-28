# Security

Flawtrail holds the open weaknesses of the organisations that use it. Reports about
its own are very welcome.

## Reporting a vulnerability

**Please don't open a public issue.** On GitHub, go to the **Security** tab of
this repository and choose **Report a vulnerability**. Only the maintainers see
what you write there, and you can talk it through with them.

It helps to have:

- the version (**About Flawtrail** in the menu under your name) or the commit;
- what an attacker needs, such as a role, a plugin or a network position;
- steps or a request that show it, on an installation of your own;
- what they get out of it.

Leave out real findings, names and tokens from anyone's installation.

We read every report, tell you what we think, fix it, and publish an advisory
with the fix. You are named in it if you like. Please don't write about it
before the fix is out, or before 90 days have passed.

## What counts

Anything that lets someone see or do more than their role allows. We are
especially interested in:

- seeing findings, evidence or reports of an engagement you aren't on;
- agents, consultants, system owners or viewers reaching beyond their access;
- a plugin, theme or component getting out of its limits
  ([what those are](docs/PLUGIN-DEVELOPMENT.md#what-plugins-cant-do-and-what-is-left));
- stored scripts through findings, imports, evidence or reports;
- requests to internal systems through webhooks, plugins or repositories;
- signing in as someone else.

Please test on your own installation. `docs/DEMO.md` gets you one with example
data in a few minutes.

Known and not counted: what an administrator or whoever runs the server can do,
the example data's shared password, and the limits listed in the README.

## What a scanner says

The images of Flawtrail are built with the newest fixes, and one with a known vulnerability
that an update would close isn't released. Every week they are looked at again. Three
images are made by others, and there a scanner still finds something:

- **The browser that makes the PDFs** (browserless) has npm and a program called
  `pebble` in it. Neither is ever started.
- **LanguageTool** has a flaw in BusyBox, in downloads over FTP, and one in Micrometer,
  in measuring web servers. It does neither.
- **PostgreSQL** is the official image. It has a program called `gosu` in it, built with
  an older Go. Nobody starts it here, and Go's own checker (`govulncheck`) finds that it
  uses none of what is wrong in that Go. The flaw in BusyBox is there too, and the
  database downloads nothing.

The first two reach neither the internet nor the database. The optional
monitoring (`docker-compose.monitoring.yml`) has the newest versions there are, and
those were built with an older Go. Found something we should know? Please report it.

## Supported versions

Fixes go into the newest version. Until 1.0, older ones don't get them.
