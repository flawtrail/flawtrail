// What a plugin can be allowed to do. Administrators read these sentences
// before they install, so they say what happens, not how.

export const PLUGIN_PERMISSIONS = {
  "read:engagements": "Read engagements: scope, team, dates and status",
  "read:people": "Read who works here: names, roles and consultancies, never email addresses",
  "read:away": "Read when people are on holiday, at a conference or in training",
  "read:systems": "Read systems",
  "read:findings": "Read released findings",
  "read:drafts": "Read findings that are still in triage or QA",
  "read:evidence": "Read evidence: requests, responses, tool output, plain text and screenshots",
  "read:report": "Read the text of reports",
  "write:remediation": "Set tickets and remediation status, and ask for retests",
  "write:comments": "Comment on findings",
  "write:notes": "Write in the journal of an engagement",
  "write:engagements": "Make an engagement when somebody who may plan them asks for it",
  "write:triage": "Add findings to triage",
  "write:accept": "Take findings out of triage, so that nobody has to accept them first",
  "write:inbox": "Report findings to the shared inbox, and see what became of its own reports",
  "write:templates": "Add finding templates",
  "write:away": "Keep up to date when people are away, for people it finds by their email address",
} as const;

export type PluginPermission = keyof typeof PLUGIN_PERMISSIONS;
export const ALL_PLUGIN_PERMISSIONS = Object.keys(PLUGIN_PERMISSIONS) as [PluginPermission, ...PluginPermission[]];

/** Every call a plugin can make to Flawtrail, with the permissions it takes (all of them). */
export const PLUGIN_METHODS = {
  "engagements.list": ["read:engagements"],
  "engagements.get": ["read:engagements"],
  "engagements.create": ["write:engagements"],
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
  "templates.add": ["write:templates"],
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
  // What the person chose to import, and nothing else.
  "files.part": [],
  // The hosts in the manifest decide what this may reach.
  "http.fetch": [],
} as const satisfies Record<string, readonly PluginPermission[]>;

export type PluginMethod = keyof typeof PLUGIN_METHODS;
export const isPluginMethod = (v: string): v is PluginMethod => Object.hasOwn(PLUGIN_METHODS, v);

/** The permissions a call still lacks. */
export const missingPermissions = (method: PluginMethod, granted: readonly string[]): PluginPermission[] => PLUGIN_METHODS[method].filter((p) => !granted.includes(p));
