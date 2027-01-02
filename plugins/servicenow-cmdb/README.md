# ServiceNow CMDB

Reads configuration items from ServiceNow into the asset inventory: which servers and applications there are, who looks after them, which environment they are in and whether they are still in use.

**It only reads.** It changes nothing in ServiceNow, and it isn't the same as [ServiceNow](https://github.com/flawtrail/flawtrail/tree/main/plugins/servicenow), the plugin that makes tickets. You can use one without the other, each with an account of its own.

## What it does

- **A sync** reads the classes you chose. By itself it reads what changed since the last time, and all of them once a week.
- **An item with an IP address** goes on that address in the inventory. One without becomes a host, a device, an application or a domain, as you say for its class.
- **The same item is found again** by its sys_id, also when it got another name. If the inventory doesn't know it yet, it is found by its address, host name or domain, and only among the same customer's assets.

| In the inventory | From ServiceNow |
|---|---|
| Asset owner | `owned_by` |
| Support team | `support_group` |
| Environment | `environment`, or else `used_for` |
| Hostname | `fqdn`, or else `host_name` or the name |
| Operating system | `os`, `os_version` |
| Retired | What you say counts as retired |
| Data from the source | All fields that were read, as people see them in ServiceNow |

What comes in follows the rules of the source. From the start, everything waits for review, also that something is retired.

### Other fields

Under **Settings → Asset inventory → Sources → ServiceNow CMDB** you say which field in ServiceNow goes where. Write the name of the field, not its label. The next sync asks for it and reads everything again.

| For | A field that many have |
|---|---|
| Business criticality | `busines_criticality` (ServiceNow spells it like that) |
| System | The field with your application or service, such as `u_application`. It has to say the name or the key of a system in Flawtrail |
| Asset owner, by email address | `owned_by.email` |
| Location | `location` |

There you can also say what a value is called here, such as `1 - most critical` = Critical.

### People and groups

The name of a person or group is compared with those in Flawtrail. One that isn't known here stays as a name, and somebody can say who it is in the review. The plugin **never makes an account**, and being the owner of an asset **gives nobody access** to anything.

### Whose an item is

- **One customer chosen for the source:** everything belongs to it, unless you fill in **Companies and customers**.
- **Several:** fill in which company in ServiceNow is which customer, one on each line: `Aster = Aster AS`. Without that nothing is read, because a wrong guess would show one customer's servers to another.

Items of a company that isn't in the list are left out. The Sync page says how many.

### Retired

An item is retired when one of the fields under **What counts as retired** has one of its values. From the start that is operational status 6, install status 7 and the life cycle stage End of Life.

If another item that is in use has the same address, the address stays as it is.

## What leaves Flawtrail

**Nothing about your assets, findings or customers.** The plugin sends only questions to the instance you fill in, and nowhere else: which class, which fields, your filter, what changed since when, and for retired items whether something else has their address now. Those are addresses that came from ServiceNow in the first place.

## Set it up

1. In ServiceNow, make a user for this alone. Tick **Web service access only**, and give it a role that can read the classes and nothing else. Often that is `cmdb_read`. To see the names of owners and groups, it has to be able to read `sys_user` and `sys_user_group` too.
2. Fill in the **instance address**, and the **user name and password** or an **API key**. With an API key, ServiceNow has to accept it for the Table API in the header `x-sn-apikey`.
3. Choose the **classes**. `cmdb_ci_server` brings Linux and Windows servers with it. `cmdb_ci_appl` brings applications.
4. Under **Settings → Asset inventory → Sources**, open **ServiceNow CMDB** and choose the customers. It reaches nobody's inventory before you do. There you also choose how often it syncs and what has to be reviewed.
5. Under **Settings → Plugins → ServiceNow CMDB**, open **Sync**, see how many items it is, and start the first one.

If the instance is on your own network, the operator also has to allow its host in `PLUGIN_ALLOWED_HOSTS`.

### What it asks for

- **Add to the asset inventory:** what ServiceNow says. It can't read what is there already.

## When something fails

The Sync page says what went wrong, with ServiceNow's own words where they help. It tries again an hour later and goes on where it was, or at once when you press **Try again now**.

- **The account may not read a class.** Give its role read access.
- **The address answers with a page instead of data.** An instance that sleeps does that, and so does a portal or single sign-on in front of it.
- **A field stays empty.** ServiceNow says nothing about a field that the class doesn't have, or that the account may not read.
- **The filter finds everything.** ServiceNow also leaves out a part of a query that it doesn't understand. Try the filter in a list there first.

## What it doesn't do

- Notice that an item was deleted in ServiceNow. Set it to retired first. Otherwise its data gets old in the inventory, and is marked as such.
- Read relations between items, or which service a server belongs to, unless a field on the item says so.
- Sign in with OAuth.

It was tested against an imitation of the Table API, not against a real ServiceNow yet.
