# The asset inventory

What a customer has on its networks and on the internet, kept in one place: addresses, hosts,
domains, applications and devices, with their ports, owners, tags and history. For every value
it says where it came from and when that was last seen.

It fills up from what you already do. Import a scan, let an agent report what it finds, connect
a register you have, or write it in by hand. When you plan the next test, what is known about
the targets is there.

It is a record of what was seen, not a permission. What may be tested is still
the scope of an engagement.

## Look around

Open **Asset inventory** in the menu. Choose a customer at the top left, or your own organisation. Below
it are its networks, its public addresses by provider and region, and its domains.

| Type | What it is |
|---|---|
| **IP address** | An address on the internet, or in one of the customer's networks |
| **Host** | A server or a machine that is known by its name |
| **Domain** | A domain name, and the names under it |
| **Application** | A website, a service or a program, wherever it runs |
| **Device** | A printer, a camera, a switch and the like |
| **Network** | A subnet or a range |

The same private address can be used in two offices. Those are two assets, each in a
network of its own.

**Exposure** says from where an asset can be reached: *Internet exposed*, *Restricted*, *Internal only*
or *Unknown*. A private address is exposed too when something publishes it, such as a gateway
or a VPN, and then its page says through what.

## Find what you look for

Write an address, the beginning of one, a whole network such as `10.42.16.0/24`, or a part of a name. Press
`/` to go to the search.

**Add filter** has the rest: ports, services, software, operating system, provider, region, findings, screenshots, sources, your own
fields and dates. Every choice says how many assets there are, and *is not* finds those without it.

**Save view** keeps the filters you have chosen, for yourself or for everybody who sees this inventory. It suggests a name from
them, such as *Servers in France and Canada*. A view stands in the list on the left. Point at it and press **…** to rename, share or
delete it, or use the buttons beside its title when it is open. Deleting a view deletes no assets.

The button with the columns, at the end of the filters, says what the list shows. Press a heading to sort by it, and once more to
turn the order round. **Screenshot** shows a small picture of each asset that has one.

On an asset's page, the network (ASN), provider, country, operating system and the like are links to every other asset with the same.

You can write filters in the search as well. It suggests them while you do:

| Write | To find |
|---|---|
| `port:443` | Assets with port 443 open. `port:8000-8999` is a range, `port:161/udp` is UDP, and `port:none` has nothing open |
| `service:ssh`, `software:nginx` | What runs on them |
| `software:nginx<1.25.4` | A version of it. [How to write versions](#versions) |
| `os:debian`, `hostname:web*` | The operating system, or the hostname. `os:FortiOS<7.2.6` compares versions too |
| `exposure:exposed` | From where it can be reached: `exposed`, `restricted`, `internal` or `unknown` |
| `tag:PCI` | Assets with this tag. `tag:PCI,Office` has both |
| `owner:platform`, `system:portal`, `environment:Production` | Who answers for it, and what it belongs to. `owner:none` has nobody |
| `provider:aws`, `region:eu-north-1`, `country:NO`, `asn:64500` | Where it is hosted. `country:norway` is the same as `country:NO` |
| `finding:open`, `finding:critical` | Assets with a finding that isn't fixed. `finding:any` has the fixed ones too |
| `source:nmap` | What a source has reported |
| `screenshot:any` | Assets with a screenshot. `screenshot:none` has those without |
| `seen:7d`, `new:2w`, `changed:1m` | Seen, first seen or changed in the last days (`d`), weeks (`w`), months (`m`) or years (`y`) |
| `expires:30d` | Assets with a certificate that runs out within 30 days, or already has |
| `state:archived`, `state:any` | What is in the archive, or everything |
| `rack:B12` | A field of your own, by its key |

- A comma means *or*: `port:80,443`. Only between tags it means *and*.
- `-` in front means *not*: `-tag:PCI`, `-software:nginx`. `-seen:30d` hasn't been seen for 30 days.
- `*` stands for anything, and quotation marks keep words together: `tag:"PCI DSS"`.
- Filters after each other all have to fit. Port, service and software then mean one and the same service:
  `port:8443 software:nginx` is nginx on 8443, not nginx somewhere on that host.

You only find what you may see. A filter on a finding, an owner or a source that you may not see finds nothing.

### Versions

| Write | To find |
|---|---|
| `software:nginx<1.25.4` | Versions before 1.25.4. The signs are `<`, `<=`, `>`, `>=` and `=` |
| `software:nginx>=1.3.9<1.25.4` | From 1.3.9 and before 1.25.4 |
| `software:nginx>=1.3.9<1.20.2,nginx>=1.21<1.25.4` | One of two ranges |
| `software:nginx=2.4.x` | Any 2.4 |
| `software:"Apache httpd<2.4.60"` | A name with a space |
| `software:nginx<1.25.4?` | Those where nobody can tell: no version is known, or only a part of it, such as 1.25 |
| `software:nginx?` | All without a known version |

They are compared as versions and not as text, so 1.9 is before 1.25, and `<=9.6` has 9.6p1 in it. In the **Software** filter, choose
one product and write a version under **Before version**.

An asset whose version nobody knows is never among those before 1.25.4. Search for it too, with the question mark.

### Which assets does a new vulnerability affect?

Press **Find affected** above the list, or beside **Affected assets** on a finding. Write the software and the affected versions as
the advisory has them, such as `1.3.9 - 1.25.3` or `< 1.25.4`, and **Find hosts**. You get two lists:

- **Affected by version**, with how many are internet exposed, and who owns them
- **Version not known, check these**, where the inventory can't say

Software that you give no versions for has a list of its own, with every host that runs it.

Open each as a list, or save it as a view. From a finding, tick the ones it is about and link them. Nothing is linked before you do.

**A version is a hint, not proof.** Debian, Ubuntu, Red Hat and others put a fix into the version they have and keep its number, so
a host can look affected and be fixed. A vulnerability can also need a module or a setting that the inventory doesn't know of.

**With the [AI assistant](../README.md) on**, you can paste the advisory, or let it read the finding. It fills in the software and
the versions, and says what you have to check yourself. Check it against the advisory. A version that doesn't stand in the text is left out.

### Ask in plain words

With the AI assistant on, the button beside the search takes a question such as *web servers in France without an owner*, and
writes the filters for it. You see them, and can change them. If something can't be searched for, it says what.

**What is sent to the AI provider:** what you wrote or pasted, and which filters there are. From a finding, its title,
description, impact and recommendation, but not the affected targets, the steps or the evidence. Nothing from the inventory is sent: no
addresses, names, owners or tags. It takes the permission to use AI, and an engagement that is kept from AI stays that way.

## Change many at once

Tick **Select all on this page** and then **Select all** for everything the filters find. Change the tags of all of
them, or archive or restore them. You see how many change before anything does.

More than 2,000 are changed in the background by the [worker](OPERATIONS.md). The page says how far it is. You can leave
it, and **Stop** keeps what is changed so far.

## Export

**Export** above a list downloads everything that the filters find, however much that is. Tick some assets first, and
**Export** in the bar that appears takes only those. On the page of an asset, **⋯** has **View as JSON** and downloads of
that one.

| Format | What is in it |
|---|---|
| **Spreadsheet (CSV)** | One row for each asset: names, exposure, owner, open ports, tags, and your own fields |
| **Open ports (CSV)** | One row for each open port, with the service, its version and its web addresses |
| **JSON** | Everything about them in [Flawtrail's own format](INVENTORY-FORMAT.md), which can be imported again |
| **IP addresses** | One on each line, for `nmap -iL` and `masscan -iL`. Nmap needs `-6` for IPv6 addresses, so give it those in a list of their own |
| **Addresses with ports** | `10.42.16.24:443` for each open TCP port, for httpx and Nuclei. IPv6 is written as `[2001:db8::24]:443` |
| **Web addresses** | `https://portal.aster.example` for each website, under the names it answers to |
| **Host names** | Every name that leads to them |

- **An asset with nothing to put in a list isn't in it**, such as an address without open ports. You are told how many
  that was. A network isn't in the list of addresses, only the addresses that are known in it.
- **A list has all open ports of an asset**, also when you filtered on one of them.
- **You get what you see on the page**, and nothing else: no fields that are hidden from you, and never notes, findings,
  screenshots, the history, or what a source sent.
- **It takes the permission *Export***. *Security lead* and *Pentester* have it, and you can give it to people at a customer.
- **Each export is in the audit log**: who, whose assets, the format, how many, and the filters or the first 50 assets.

For scripts there is `GET /api/v1/inventory/export`, with the same filters as the search:

```sh
curl "https://pentest.example.com/api/v1/inventory/export?customer=ASTER&exposure=exposed&format=ports" \
  -H "Authorization: Bearer $FLAWTRAIL_TOKEN" -o targets.txt
```

What is in an inventory was seen. It doesn't say that you may test it, so check the scope before you give a list to a scanner.

## Where a value comes from

Several sources can say something about the same field. This is who wins:

1. What a person set by hand, until a person changes it or lets go of it.
2. The source that leads the field, if an administrator chose one.
3. Whoever saw it last.

The others aren't thrown away. Press a value to see what every source says about it, and when.

A source that says something else than what a person set doesn't change it. It becomes a suggestion under
**Review**.

## Who sees it

A new installation is careful. Administrators have everything, *Security lead* and *Pentester* see
all assets, and nobody else sees any. Change it under **Settings → Asset inventory → Access &
retention**, where every role stands against these seven:

| Permission | What it opens |
|---|---|
| **See assets of their systems** | Only assets that belong to a system they can open. An asset without a system isn't shown to them |
| **See all assets** | The whole inventory of every customer they work for |
| **Export** | [Downloading](#export) the assets they see. Each download is in the audit log |
| **Add and change** | Assets, tags, notes and screenshots, and importing scans |
| **Review** | Accept or refuse what sources suggest, and merge duplicates |
| **See originals** | Screenshots before anything was blacked out, and what sources sent |
| **Set up** | These settings |

These are the same roles as under **Settings → Roles**, so a change in one place is a change in the
other. It takes the permission to manage people and roles, and nobody can give more than they have.

- **People at a customer** can only be given the first three. They see their own company's
  inventory, only the fields you made visible to the customer, and only the screenshots
  somebody shared. Notes, sources and history are for your own people.
- **Being the owner of an asset** gives nobody access to it.
- **API keys and agents** see nothing until a key is
  [given the inventory](AGENTS.md#when-it-works-in-the-asset-inventory).

All of this is checked on the server, for lists, counts, filters, search, history and the API. For an
asset somebody may not see, the answer is the same as for one that doesn't exist.

## Settings

**Settings → Asset inventory**, or the gear in the inventory itself. It takes the permission *Set up*.

| Tab | What you decide there |
|---|---|
| **General** | Whether scans imported for findings are offered to the inventory too, and which customers have settings of their own |
| **Asset types** | Which types are shown, their columns, the order of their details, and when they are old |
| **Custom fields** | Fields of your own |
| **Tags & exposure** | Suggested tags, tags from networks, and what counts as internet exposed |
| **Enrichment** | What findings and engagements may tell the inventory |
| **Sources** | What each agent, scanner and plugin may do |
| **Screenshots** | File types, sizes, how long they are kept, and sharing |
| **Access & retention** | Which roles can do what, and how much history is kept |

### One customer that is different

Choose a customer at the top right of the settings. Each part then says whether it is the same
as for every customer, or only for this one. Change something and save, and that part belongs to this customer. A later
change for everybody doesn't touch it. **Use the same as for every customer** goes back.

Fields and the rules of sources are the same for every customer. A source has a list of the
customers it reaches.

### When an asset is old

Each type has two limits, and both can be *Never*:

- **Mark as old when it isn't seen.** 30 days, unless you say otherwise. The asset stays where it is, with a mark beside
  the date.
- **Move to the archive when it isn't seen.** Never, unless you say otherwise. An archived asset comes
  back by itself when a source sees it again. One that somebody added by hand, and that no source knows, stays.

Exposure gets old too. When no source has confirmed for 90 days that something can be reached
from the internet, it is *Unknown* again. That is written in the asset's history. What a person set stays.

### Hide a type

Turn off **Show in the inventory** for a type you don't use. It goes from lists, tabs, counts, search
and forms. Nothing is deleted, and sources go on updating it, so everything is there when you turn it on again.

## History

An asset's page has a **History** with what changed, when, and who or what said so. **Changes** in the
list has the same for a whole network or customer. Seeing the same thing again isn't a change: that only
moves *Last seen*. A new asset is one line with its first ports, however much was found on it.

Open a change to see the value before and after, and what the source sent. **Go back to this value** makes an earlier one
count again. It is then held, like any value set by hand.

You decide how much of it is kept, under **Settings → Asset inventory → Access & retention**:

| Keep | What stays |
|---|---|
| **The last changes** | A number for each asset. With 5, each keeps its last 5 changes. It begins at 100 |
| **Some months** | Whatever is younger than that |
| **Everything** | All of it, until the asset is deleted |

It can be different for each customer. If a shorter history would delete something, you are told how many
changes, on how many assets, and how old the oldest is, before you save. It can't be brought back.

Older changes are deleted within a few minutes after you save, and once a day from then on. The [worker](OPERATIONS.md) does it, so it has to run.
The history says what happened to an asset. Who did what in Flawtrail is in the audit log,
which this setting doesn't touch.

### On the home page

[Edit your dashboard](FIRST-STEPS.md#make-the-home-page-yours) and look under **Asset inventory**:

| Widget | Shows | For |
|---|---|---|
| **Recently changed assets** | The last change on each asset in the last 30 days, and who or what said so | Your own people |
| **New assets** | What was found in the last 14 days, and from where it can be reached | Everybody who sees assets |
| **Internet exposed** | How many addresses and hosts are exposed, internal or unknown, and what is new in the last 30 days | Everybody who sees assets |
| **Certificates expiring** | Expired, or expiring within 30 days, and where they are used | Everybody who sees assets |
| **Suggestions to review** | What waits for an answer, by source | Those who may review |

They cover every inventory you see, and each asset says whose it is when there is more than one. A press on a number or on
*View all* opens the list behind it. One large import doesn't fill *Recently changed assets*: it gets three lines at the
most while something else changed too. The widget is hidden when nothing changed.

### What sources sent

Beside the history, Flawtrail keeps each source's own answer, so you can see later why the inventory says what
it says. Passwords, tokens and other secrets are taken out before it is saved, and anything
over 256 kB is cut short. It is kept for 12 months, and only people who may see originals can
open it. All of that can be changed or turned off in the same place.

## Fields of your own

**Settings → Asset inventory → Custom fields → Add field**. Give it a name and a type, and the
preview shows it as people will meet it.

- **Types:** text, number, date, link, yes or no, one or several choices, a person, a group, a system,
  another asset, and an address, network or domain. A person or group is always
  somebody who is in Flawtrail already.
- **Applies to:** all assets, or some types.
- **Required** is for people. A scan can still add an asset without it.
- **Visible to the customer:** people at the customer see it on their own assets. It is off until you
  turn it on.
- **Filter in lists** gives the field a filter above the list.
- **Who may fill it in:** every source, or some of them. People always can.

The **key** is what the API, agents and imports call the field. It can't be changed. The name can be, and
nothing is lost when you do.

Drag the fields into the order you want them, or press the handle and use the arrow keys.

**Changing a field that is in use.** You are told how many assets it is about first. A field can become another type only if
every value fits the new one. Otherwise you get examples of those that don't.

**Taking a field away.** Archive it: the values are kept, nobody sees them, and nothing new comes in until you
restore it. Only a field without values can be deleted. *Asset owner*, *Support team* and
*Environment* come with Flawtrail and can't be deleted, but they can be archived.

## Importing

**Add → Import a file** takes scans from Nmap, Masscan, Nessus and other tools, a spreadsheet, or a list of
addresses. You see what would change before anything does. When you import a scan for an engagement, its hosts
can go here at the same time.

- [Which files, and how it goes](IMPORTING.md#files-for-the-asset-inventory)
- [Flawtrail's own JSON and CSV](INVENTORY-FORMAT.md), for your own scripts

## Agents and API

An agent can look things up and report what it finds, over MCP or REST. Reading and adding are two permissions of an
API key, each for the customers you choose.

- [Let an agent work in the inventory](AGENTS.md#when-it-works-in-the-asset-inventory)
- [From the command line or a pipeline](COMMAND-LINE.md#the-asset-inventory)

## Sources and review

Everything that adds to the inventory is a source: each agent, each scanner's files, each plugin. Under **Settings → Asset
inventory → Sources** you decide what each one may do by itself.

| It may | What that is |
|---|---|
| **Add assets** | Those that aren't in the inventory yet. Also saying that one is gone |
| **Report ports and names** | Ports, software, names, DNS records and certificates on assets that are there |
| **Say what is exposed** | It never takes away what somebody else has said |
| **Add tags** | It never removes one |
| **Fill in fields** | Owner, environment, provider and your own fields, with exceptions for some of them |

For each of them you choose **At once**, **Review** or **Never**. What needs a review waits under **Review** in the
inventory, where people with that permission accept it, keep what is there, or write something else.

**Whose inventory it reaches.** A source is refused for every customer that isn't on its list. An
agent's API key has a list too, and both have to allow it.

**Fields it leads.** Say that your register leads *Support team*, and what it says counts over every
scanner, whoever spoke last. Only one source can lead a field, and a value set by hand still wins.

**Field mapping.** Another system calls things by other names. Say that its `u_env` is your *Environment*, and that its
`P` is your `Production`. A path such as `support.group` reaches into a record.

**Try it** takes a record as the other system has it, or the newest it sent, and shows what would be
added, changed or left waiting. Nothing is saved.

### Answer what waits

**Review** lists what waits, by asset. Each shows what is there now beside what was suggested, who says so, and why
it has to be asked.

| Answer | What happens |
|---|---|
| **Accept**, or **Use the suggestion** | It counts, also over a value that somebody set by hand |
| **Keep what is here** | Nothing changes, and the same suggestion doesn't come back |
| **Another value** | You write what it should be. It is held, like any value set by hand |
| **It is another asset** | For a new asset: it is one you have already. It is found under both names from then on |
| **Dismiss** | It isn't added, and the same suggestion doesn't come back |

A name nobody here has becomes a question about who that is. Choose a person or a group, and tick **Remember this** to
have it known the next time. No accounts are made.

Tick several to answer them together. You see what will change first, and one that can't be answered doesn't stop the
others. If somebody else was quicker, you are told so and nothing is done twice. With
single-key shortcuts on, `J` and `K` move, `X` ticks, `A` accepts, `D` keeps or dismisses, and `Enter` opens the details.

### How a source is doing

**Sources** in the inventory itself shows when each one last worked, when a plugin asks again, how many of its assets it
hasn't said anything about for a while, and its latest runs. Open a run to see which assets it added or changed, and why a
record was left out.

- **Pause** stops it until you resume it.
- **Disconnect** stops it for every customer. What it said stays, with its history and its name.
- **Try again** asks a plugin that had trouble at once. The others send by themselves.

Changing any of this takes the permission *Set up*.

### Observations

Open **Observations** on an asset to see how its sources compare. The count includes open and
acknowledged discrepancies. Filter to **Source changes** for informational updates. The tab appears
after the first observation. Only internal users with access to that inventory can see the comparisons.

**History** shows when a discrepancy appeared, changed, was acknowledged, resolved or reopened.
Acknowledging it records a review. It stays active until the source explicitly confirms a match.
If a source stops reporting, check the last confirmation date. The history policy for that customer
also applies to observation events. The latest state and first and last confirmations remain.

### NetBox

In **Settings → Plugins → NetBox**, use a read-only token. Under **Asset inventory → Sources**, grant access to
the intended customers. Open the plugin’s **Sync** page, map each tenant and choose **Sync now**. Unmapped
tenants and unassigned records stay out unless selected. See the [connection guide](../plugins/netbox/README.md)
for private instances, token formats and source fields.

Open a host’s **Dependencies** tab to find its hypervisor, addresses and services. In the plugin’s **Drift** tab,
compare NetBox with ports observed by other sources, or choose **Source changes** to see what changed between
completed reads. A missing record remains in the inventory until you review it.

## Two that are one, or one that is two

Both are in the menu of an asset's page, for people who may review.

**Merge with another asset** puts everything known about two assets on one of them: ports, names, findings, notes,
screenshots, tags and history. You choose which one stays, and see which values will count before you merge. Links to
the other one lead to the one that stays, and so does whatever its sources send next.

**Undo merge** is in the history of the one that stays, however long ago it was. What came along goes back, and you are told what
changed or was deleted since and can't go with it.

**Separate** moves ports, names or another system's identifiers to a new asset, or to one you have.

## Screenshots

Paste a screenshot on an asset's page, or let an agent or a plugin add it. Something in it can be blacked
out. The team then sees that copy, and only people who may see originals can open the one before it.

Only the team sees a screenshot until somebody shares it. Under **Settings → Asset inventory → Screenshots** you
decide which files are taken, how long they are kept, whether sources may add any, and whether
they can be shared at all. A copy on a finding or in a report stays when the
screenshot is deleted.

The original of a blacked-out screenshot stays as long as the screenshot, unless you choose a number of days there. Then
it is deleted for good so many days after something was blacked out, and the blacked-out picture stays.

## Findings and engagements

A finding can be linked to the assets it is about, and an engagement can take over what the
inventory knows about its targets.

**A finding on an asset is only shown to people who can open the finding.** For everybody else it isn't there: not in the list
on the asset, not in a filter, a number, a suggestion or an export, and not for their API keys. A screenshot that was copied
between the two doesn't say so either.

Neither changes the inventory unless you turn that on, under **Settings → Asset
inventory → Enrichment**, for findings and engagements each:

| Details go to the inventory | What happens |
|---|---|
| **Off** | Nothing in the inventory changes. This is how it begins |
| **After review** | What an approved finding or an engagement says about its assets waits until somebody decides |
| **At once** | The details you choose change at once on assets that are there. A new asset, and anything that would replace another value, still waits |

You choose from which customers, about which types and which details. A finding can only give a hostname, software, a system and tags.
Its text, evidence and requests never go to the inventory.

Before you let details through, remember who reads the inventory: people who can't open the finding or the
engagement will see those details, and that they came from *Findings* or *Engagements*.

## Plugins

A plugin can bring assets from a register you have, or ask a service what it sees on your public addresses. It starts
with nobody's assets. An administrator chooses whose it may see on the plugin's own page, under **Assets**, and how often it
looks them up by itself. **Look up in …** in the menu of an address asks about that one address. While the plugin has no access to this
customer yet, that is where an administrator can give it.

- [Plugins for the asset inventory](PLUGINS.md#plugins-for-the-asset-inventory)
- [Write one](PLUGIN-DEVELOPMENT.md#what-flawtrail-offers)

## Large inventories

It is tested with 500,000 addresses, 1.4 million changes and a scan of all of them in one file. Most lists and searches
answer within a few tenths of a second then, and the slowest in about one.

- **A large file takes minutes.** On the computer we test with, a scan of 65,536 hosts takes about a minute and a half to
  add, and one of 500,000 about ten. More than 2,000 assets go in through the [worker](OPERATIONS.md), so you can leave the page.
- **An export of 480,000 addresses takes half a minute** as a spreadsheet, and less than a minute as JSON. It is sent while it is
  read, so the server needs no more memory for a large one.
- **The worker needs memory for it:** about 800 MB for 500,000 hosts. It has 1 GB in the Helm chart.
- **Searches use `pg_trgm`**, an extension that comes with PostgreSQL. Flawtrail turns it on if it may. If the database's
  owner isn't allowed to, searches for a part of a name take longer, and everything else is the same.

## When a customer is deleted

A customer can be deleted while it has no systems, engagements or people. Its inventory goes with it: assets, history,
screenshots, views and settings. You are told how many assets that is before you confirm. The rules of sources stay, without that customer.

Do you only want one asset out of the way? Archive it. It keeps its history and can be restored.
