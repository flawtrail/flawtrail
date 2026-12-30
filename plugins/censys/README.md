# Censys

Shows what the internet can see of your public addresses, from Censys: open ports, software, certificates, web pages and names. It goes into the asset inventory, on the addresses you already have there.

Censys scans the whole internet by itself. The plugin only reads what Censys has. It sends nothing to your addresses.

## What it does

- **A sync** looks up the public addresses of the customers you chose, one by one.
- **Look up in Censys**, under **More** on an address, does it for that one now.
- **A file from Censys** can be imported into the inventory instead: a host, a list of hosts or the results of a search, as JSON. That needs no key and asks nobody.

What it fills in on an address:

| In the inventory | From Censys |
|---|---|
| Services | Port, protocol, product, version, banner, and when Censys saw it |
| Software | Each product with its CPE name, how sure Censys is, and what it saw that says so |
| Certificates | Subject, issuer, names, dates and fingerprints |
| Web pages | Address, status, title and server, for each name that Censys asked |
| Names | From reverse DNS and forward DNS |
| Hosting | The organisation behind the network, its AS number and the country |
| Data from the source | Everything Censys answered, as it was written |

Censys also lists vulnerabilities that fit a version. The plugin **doesn't make findings of them** and doesn't show them as facts: nobody checked them. They are only in the data from the source.

What comes in follows the rules of the source. From the start, the ports, software, names and certificates that Censys sees on an asset you have count at once. New assets, other fields, and that something is open to the internet, wait for review.

## What a sync costs

Each address uses **one credit** at Censys. A free account has 100 credits a month.

What you may do with the answers is in [Censys' terms](https://censys.com/terms-of-service/), and depends on your account. In December 2026 they said that a free one isn't for commercial use. Read them before you use the plugin for customers.

Nothing is looked up before somebody has seen how many addresses it is, and started the first sync, under **Settings → Plugins → Censys → Lookups**. The same page shows how the last sync went and how much of today's limit is used.

- **Lookups a day at most** is 25 from the start. A sync that needs more goes on the next day. The day starts at midnight UTC.
- **An address isn't looked up again** before its last answer is 30 days old. You can change that.
- When two customers have the same address, it is looked up once.

## What leaves Flawtrail

**Only public addresses, and only those of the customers you chose.** Not whose they are, and nothing people wrote. A private address, such as 10.0.0.0/8, is never sent.

| To | What | When |
|---|---|---|
| api.platform.censys.io | One address at a time, with your API key and organisation ID | During a sync, and when somebody presses the button |

Censys can see that your account is interested in those addresses.

## Set it up

1. Make a personal access token on [platform.censys.io](https://platform.censys.io), under your account's settings. Fill it in as **API key**. With a paid plan, fill in the **Organisation ID** as well.
2. On the same page, under **Assets**, choose whose addresses it may look up, and how often it syncs. It reaches nobody's addresses before you do. What has to be reviewed is under **Settings → Asset inventory → Sources**.
3. Under **Settings → Plugins → Censys**, open **Lookups**, see how many it will be, and start the first sync.

### What it asks for

- **Read the asset inventory:** the public addresses it may look up. It can't read notes, people, screenshots or what else is known about an asset.
- **Add to the asset inventory:** what Censys says.

## When something fails

The Lookups page says what went wrong, and so does the source in the inventory. The sync tries again an hour later, or at once when you press **Try again now**.

- **Censys doesn't accept the API key.** Make a new one and fill it in.
- **Censys doesn't let this key look addresses up.** The account's role or plan doesn't include it.
- **There is nothing left to pay for lookups with.** The credits are used up. Pause the source, or lower the number a day.
- **Too many requests, or the plan's number is used up.** It waits by itself.
- **No answer about some addresses.** The next sync asks about those again.

## What it doesn't do

- Search Censys for new addresses. It only looks up those that are in the inventory.
- Look up domain names.
- Say that a port is closed because Censys doesn't mention it.

The Censys name and logo belong to Censys, Inc. and are used with their permission. They aren't part of this plugin's MIT licence. This plugin isn't made or supported by Censys.
