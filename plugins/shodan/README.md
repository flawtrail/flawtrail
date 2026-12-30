# Shodan

Shows what the internet can see of your public addresses, from Shodan: open ports, software, certificates and web pages. It goes into the asset inventory, on the addresses you already have there.

Shodan scans the internet by itself. The plugin only reads what Shodan has. It sends nothing to your addresses.

## What it does

- **A sync** looks up the public addresses of the customers you chose, one a second.
- **Look up in Shodan**, under **More** on an address, does it for that one now.
- **A download from Shodan** can be imported into the inventory instead: the results of a search, as JSON. That needs no key and asks nobody. Unpack a file that ends in `.gz` first.

What it fills in on an address:

| In the inventory | From Shodan |
|---|---|
| Services | Port, protocol, product, version, banner, and when Shodan saw it |
| Software | Products by their CPE name |
| Certificates | Subject, issuer, names, dates and fingerprint |
| Web pages | Status, title, server, technologies, and where a visitor is sent |
| Names | The host names that Shodan knows |
| Hosting | The cloud provider and region, or the network behind the address, its AS number and the country |
| Data from the source | Everything Shodan answered, as it was written, without pictures of web pages |

Shodan also lists CVEs that fit a version. The plugin **doesn't make findings of them** and doesn't show them as facts: nobody checked them. They are only in the data from the source.

What comes in follows the rules of the source. From the start, the ports, software, names and certificates that Shodan sees on an asset you have count at once. New assets, other fields, and that something is open to the internet, wait for review.

## What a sync costs

Looking up an address uses no query credits, but Shodan answers only one a second. 1,000 addresses take about 20 minutes.

Nothing is looked up before somebody has seen how many addresses it is, and started the first sync, under **Settings → Plugins → Shodan → Lookups**. The same page shows how the last sync went.

- **Lookups a day at most** is 1,000 from the start. A sync that needs more goes on the next day. The day starts at midnight UTC.
- **An address isn't looked up again** before its last answer is 7 days old. You can change that.
- When two customers have the same address, it is looked up once.

## What leaves Flawtrail

**Only public addresses, and only those of the customers you chose.** Not whose they are, and nothing people wrote. A private address, such as 10.0.0.0/8, is never sent.

| To | What | When |
|---|---|---|
| api.shodan.io | One address at a time, with your API key | During a sync, and when somebody presses the button |

Shodan can see that your account is interested in those addresses. It wants the key in the address of the request. Flawtrail puts it there itself: it isn't in logs or error messages, and it never goes to another host.

## Set it up

1. Copy the **API key** from [your Shodan account](https://account.shodan.io) and fill it in.
2. Under **Settings → Asset inventory → Sources**, open **Shodan** and choose the customers. It reaches nobody's addresses before you do. There you also choose how often it syncs and what has to be reviewed.
3. Under **Settings → Plugins → Shodan**, open **Lookups**, see how many it will be, and start the first sync.

### Keys from the server

Whoever runs the server can set `SHODAN_API_KEY` in Flawtrail's environment instead. The settings then say **From the environment**, without showing the value. What you fill in here goes first.

### What it asks for

- **Read the asset inventory:** the public addresses it may look up. It can't read notes, people, screenshots or what else is known about an asset.
- **Add to the asset inventory:** what Shodan says.

## When something fails

The Lookups page says what went wrong, and so does the source in the inventory. The sync tries again an hour later, or at once when you press **Try again now**.

- **Shodan doesn't accept the API key.** It was changed on your Shodan account. Fill in the new one.
- **Shodan doesn't let this key look addresses up.** The plan doesn't include it.
- **Too many requests.** Something else uses the same key. It waits by itself.
- **No answer about some addresses.** The next sync asks about those again.

## What it doesn't do

- Search Shodan for new addresses, or ask it to scan one.
- Look up domain names.
- Say that a port is closed because Shodan doesn't mention it.
