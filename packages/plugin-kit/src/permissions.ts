// What a plugin can be allowed to do. Administrators read these sentences
// before they install, so they say what happens, not how.

export const PLUGIN_PERMISSIONS = {
  "read:document-links": "List names and links of systems and images for documents",
  "read:customers": "Read customer names for plugin documents",
  "read:documents": "Read this plugin’s documents and history in accessible workspaces",
  "write:documents": "Create, edit and delete this plugin’s documents as the current user",
  "read:engagements": "Read engagements: scope, team, dates and status",
  "read:people": "Read who works here: names, roles and consultancies, never email addresses",
  "read:away": "Read when people are on holiday, at a conference or in training",
  "read:systems": "Read systems",
  "read:findings": "Read released findings",
  "read:drafts": "Read findings that are still in triage or QA",
  "read:evidence": "Read evidence: requests, responses, tool output, plain text and screenshots",
  "read:report": "Read the text of reports",
  "read:inventory-services": "Compare observed port numbers, protocols and states on assets this source has already linked, including internal assets, during scheduled sync",
  "read:inventory": "Read which public addresses and domains of the customers you choose it may look up, never notes, people or private addresses",
  "write:remediation": "Set tickets and remediation status, and request retests",
  "write:comments": "Comment on findings",
  "write:notes": "Write in the journal of an engagement",
  "write:engagements": "Create engagements when requested by somebody who can plan them",
  "write:scope": "Keep the scope of engagements up to date, without changing what people wrote there",
  "write:triage": "Add findings to triage",
  "write:accept": "Accept findings from triage without a person's approval",
  "write:inbox": "Report findings to the shared inbox, and follow or dismiss its own reports there",
  "write:templates": "Add finding templates",
  "write:away": "Update people's time away, matched by email address",
  "write:inventory": "Add to the asset inventory of the customers you choose, as far as its rules there allow",
} as const;

export type PluginPermission = keyof typeof PLUGIN_PERMISSIONS;
export const ALL_PLUGIN_PERMISSIONS = Object.keys(PLUGIN_PERMISSIONS) as [PluginPermission, ...PluginPermission[]];

/** Every call a plugin can make to Flawtrail, with the permissions it takes (all of them). */
export const PLUGIN_METHODS = {
  "engagements.list": ["read:engagements"],
  "engagements.get": ["read:engagements"],
  "engagements.create": ["write:engagements"],
  "engagements.syncScope": ["write:scope"],
  "engagements.leaveScope": ["write:scope"],
  "people.list": ["read:people"],
  "people.away": ["read:people", "read:away"],
  "people.syncAway": ["write:away"],
  "systems.list": ["read:systems"],
  "systems.get": ["read:systems"],
  "findings.list": ["read:findings"],
  "findings.get": ["read:findings"],
  "findings.update": ["read:findings", "write:remediation"],
  "findings.requestRetest": ["read:findings", "write:remediation"],
  "evidence.list": ["read:findings", "read:evidence"],
  "report.get": ["read:engagements", "read:report"],
  "comments.add": ["read:findings", "write:comments"],
  "notes.add": ["write:notes"],
  "triage.add": ["write:triage"],
  "triage.accept": ["read:findings", "read:drafts", "write:accept"],
  "inbox.add": ["write:inbox"],
  "inbox.list": ["write:inbox"],
  "inbox.attach": ["write:inbox"],
  "inbox.dismiss": ["write:inbox"],
  "templates.add": ["write:templates"],
  "inventory.source": ["write:inventory"],
  "inventory.targets": ["read:inventory", "write:inventory"],
  "inventory.observe": ["write:inventory"],
  "inventory.serviceStates": ["write:inventory", "read:inventory-services"],
  "inventory.report": ["write:inventory"],
  "documents.list": ["read:documents"],
  "storage.get": [],
  "storage.set": [],
  "storage.add": [],
  "storage.delete": [],
  "storage.list": [],
  // Only its own.
  "requests.list": [],
  "schedules.start": [],
  "secrets.has": [],
  "secrets.matches": [],
  "secrets.sign": [],
  "secrets.verify": [],
  // Its own keys, and what it holds during this run.
  "keys.public": [],
  "keys.sign": [],
  "keys.verify": [],
  "keys.encrypt": [],
  "keys.decrypt": [],
  "bytes.from": [],
  "bytes.join": [],
  "bytes.slice": [],
  "bytes.read": [],
  "bytes.drop": [],
  // What the person chose to import, and nothing else.
  "files.part": [],
  // The hosts in the manifest decide what this may reach.
  "http.fetch": [],
} as const satisfies Record<string, readonly PluginPermission[]>;

export type PluginMethod = keyof typeof PLUGIN_METHODS;
export const isPluginMethod = (v: string): v is PluginMethod => Object.hasOwn(PLUGIN_METHODS, v);

/** The permissions a call still lacks. */
export const missingPermissions = (method: PluginMethod, granted: readonly string[]): PluginPermission[] => PLUGIN_METHODS[method].filter((p) => !granted.includes(p));
