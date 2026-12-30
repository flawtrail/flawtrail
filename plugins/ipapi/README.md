# ipapi

Shows who hosts your public addresses, and where: provider, network, country and city. It asks [ipapi.is](https://ipapi.is) and fills it in in the asset inventory.

**It says nothing about exposure.** That an address belongs to a cloud provider doesn't mean that it is in use, or that anybody can reach it. The plugin never says so, and an address doesn't count as seen because of it.

## What it does

- **A sync** looks up the public addresses of the customers you chose, one by one.
- **Look up in ipapi**, under **More** on an address, does it for that one now.

What it fills in on an address: **provider**, **region** or city, **AS number** with its name, and **country**. The list of public addresses can be grouped by these.

It knows more, but the inventory has no place for that from the start. Make a field for it under **Settings → Asset inventory → Custom fields**, and say under **Sources → ipapi** that it comes from:

| Name | What it is |
|---|---|
| `organisation` | Who the network belongs to |
| `organisation_type` | Such as hosting, isp, business or education |
| `city`, `state` | Where it is, roughly |
| `datacenter` | It is in a data centre: true or false |
| `vpn`, `proxy`, `tor` | It is known as one of these |
| `mobile`, `satellite` | It belongs to such a network |

What comes in follows the rules of the source. From the start, everything waits for review.

## How many lookups

| | Lookups a day | What it says |
|---|---|---|
| Without an API key | About 25 | Provider, network and city, but not the country, and none of the names above but `organisation`, `city` and `state` |
| With a free key | 1,000 | Everything |

Nothing is looked up before somebody has seen how many addresses it is, and started the first sync, under **Settings → Plugins → ipapi → Lookups**.

- **Lookups a day at most** is 500 from the start. A sync that needs more goes on the next day. The day starts at midnight UTC.
- **An address is looked up again after 28 days.** It can't be more than 30: ipapi.is allows its answers to be kept for 30 days, and then they have to be renewed or deleted.

That is also why the plugin doesn't keep the whole answer. What it filled in stays on the asset until the next lookup, and the asset's history shows what stood there before. If you stop using the plugin and have to delete what came from ipapi.is, empty those fields.

## Why ipapi.is

Its free account may be used for commercial work, everything goes over an encrypted connection, and it says who hosts an address. Of two others with a similar name, one allows free use only when it isn't commercial, and sends that unencrypted. The other doesn't allow its answers to be kept for more than a day.

An organisation can have one free account there. Read [its terms](https://ipapi.is/terms.html) before you use it.

## What leaves Flawtrail

**Only public addresses, and only those of the customers you chose.** Not whose they are, and nothing people wrote. A private address, such as 10.0.0.0/8, is never sent.

| To | What | When |
|---|---|---|
| api.ipapi.is | One address at a time, and your API key if you filled one in | During a sync, and when somebody presses the button |

## Set it up

1. Optional: make a free account on [ipapi.is](https://ipapi.is) and fill in its **API key**.
2. Under **Settings → Asset inventory → Sources**, open **ipapi** and choose the customers. It reaches nobody's addresses before you do. There you also choose how often it syncs and what has to be reviewed.
3. Under **Settings → Plugins → ipapi**, open **Lookups**, see how many it will be, and start the first sync.

Whoever runs the server can set `IPAPI_API_KEY` in Flawtrail's environment instead of filling the key in. The settings then say **From the environment**, without showing the value. What you fill in goes first.

### What it asks for

- **Read the asset inventory:** the public addresses it may look up. It can't read notes, people, screenshots or what else is known about an asset.
- **Add to the asset inventory:** what ipapi.is says.

## When something fails

The Lookups page says what went wrong, and so does the source in the inventory. The sync tries again an hour later, or at once when you press **Try again now**.

- **ipapi.is doesn't accept the API key.** Copy it again from your account there.
- **The lookups are used up.** It goes on the next day. A free key gives more of them.

Where an address is, is a guess by whoever keeps the register. It can be the provider's office and not the data centre.
