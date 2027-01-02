# NetBox

Keep Flawtrail’s asset inventory in sync with a hosted or self-hosted NetBox. Map each tenant to a customer, inspect dependencies on an asset or in the graph, and compare declared services with independent observations.

## Connect

1. Create a dedicated NetBox account with **view** access to tenants, devices, virtual machines, prefixes, IP addresses and services. Restrict it to the intended records. Create a token with writes disabled.
2. Under **Settings → Plugins → NetBox**, enter the instance URL, including any reverse proxy path, for example `https://inventory.example.org/netbox`. Select **Bearer** for a v2 token or **Token** for a legacy v1 token. Paste just the token into the secret field.
3. For a private instance, add its exact host and non-default port (for example `netbox.internal:8443`) to `PLUGIN_ALLOWED_HOSTS` on the Flawtrail web server and restart it. Use a resolvable name from the web server’s network. Use HTTPS and trust your private CA on that server. Keep plain HTTP to isolated local tests.
4. Enable the plugin. Under **Settings → Asset inventory → Sources**, give NetBox access to the intended customers. Set the review rules and automatic interval there. Allow device, host, network, IP and application records where appropriate.
5. Open **NetBox → Sync → Tenant mapping**. Select a customer for each tenant you want. Everything starts skipped, including records with no tenant. Save, then select **Sync now**. This also enables the configured interval. Choose **Pause** to stop automatic runs.

The worker must be running. It checks the interval every 15 minutes and can continue a large sync over several turns. Saving mappings pauses the schedule. Changing the instance requires a new mapping. Check the mapping again after restoring NetBox from a backup or changing tenant IDs.

## What arrives

| NetBox | Flawtrail | Dependency |
| --- | --- | --- |
| Device | Device | |
| Virtual machine | Host | Runs on its assigned device |
| Prefix | Network | |
| IP address | IP | Part of its interface’s device or VM |
| Service | Application named for the service and parent | Runs on its device or VM |

External IDs include the instance, tenant, resource type and NetBox ID. The plugin checks each returned tenant and service parent. It links only parents in the same mapping. A VRF identifies the address space. IPs keep their DNS names where supplied. Duplicate identities in one tenant and network stop the comparison for review.

Map source fields such as `site`, `role`, `platform`, `rack`, `cluster`, `vrf`, `vlan`, `manufacturer`, `model`, `serial`, `owner`, `status`, `ports` and `url` in the source settings. For a scalar custom field like `cost_center`, map `custom_cost_center`. Map only non-sensitive fields. The plugin skips common secret-like field names and does not import free-form comments or configuration.

## Review drift

**Services** shows independently observed open ports missing from NetBox and declared ports reported closed or missing. A service with an explicit IP list applies to those addresses. Otherwise it applies to the parent’s assigned addresses. A declaration never records a port as open. Unobserved or filtered ports do not establish drift. Results depend on the coverage and age of your observations.

**Source changes** compares the two most recent completed reads. A record that disappears may have been deleted, moved or hidden by a permission change. Flawtrail keeps the existing asset and relationships for review. No deletion is inferred. A failed read leaves the last comparison intact. Deliveries already accepted by Flawtrail remain subject to the source’s rules.

**Records** and **Dependencies** count the input to those rules. Review pending or rejected deliveries in Asset inventory. First approve any pending assets, then sync again to compare their services.

### On the asset and in MCP

The next successful sync publishes each comparison on the corresponding asset. Acknowledged
discrepancies still count as active. An explicitly open or closed port that agrees with NetBox
resolves a previous discrepancy. Missing evidence never closes one. Changes to records are
informational observations. No earlier plugin runs are backfilled.

For a customer-wide list, call `list_inventory_observations` with `customer`, `source: "netbox"`
and `kind: "undocumented_port"` or `"unavailable_service"`. For changes to NetBox, filter by
`status: "recorded"`. Use `get_asset_observations` with `asset` and an optional `observationId`
for its timeline.

## Access and storage

The plugin sends only GET requests to the configured NetBox API. The host injects the token. Pages are requested from the configured base URL regardless of the pagination link in a reply. The plugin requests `write:inventory` to deliver assets to Flawtrail and `read:inventory-services` to compare port, protocol and state for IDs already linked by this source in the selected customer. It does not run a scanner.

Staged pages expire after one day. The last completed baseline and comparison expire after 90 days. A new sync after expiry establishes a fresh baseline. Mappings and working snapshots stay in the plugin’s private store. Published observations and history follow the inventory’s access and retention rules. Removing a mapping stops future imports and leaves earlier deliveries in the inventory.
