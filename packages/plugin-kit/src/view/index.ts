// For a plugin's own screens (views/<id>.ts). A screen runs in a frame with
// no cookies, no storage and no network. This is its only way out: it can ask
// its own backend (`calls` in definePlugin) and a few things of the page.

export interface ViewContext {
  customerId?: string | null;
  view?: string;
  snapshot?: { collection: string; document?: string };
  engagementId: string | null;
  findingId: string | null;
  /** `timeAway`: they can add when they are away, so a button for `flawtrail.timeAway()` makes sense. */
  person: { name: string; timeAway: boolean };
  /** The language of the person's browser, like en-GB. */
  language: string;
  /** Where in the screen they are, as `flawtrail.go` was told. "" at the start. */
  at: string;
}

export interface FlawtrailView {
  /** Resolves once Flawtrail has connected, with where the screen is shown. */
  readonly ready: Promise<ViewContext>;
  /** Runs calls.<name> in the plugin's backend, with the rights of whoever is looking. */
  call<T = unknown>(name: string, input?: unknown): Promise<T>;
  /** Collection and record ids only. The host binds every operation to this installed plugin. */
  documents<T>(collection: string, operation: "list" | "get" | "create" | "update" | "delete" | "history" | "revision" | "thumbnail" | "links", options?: { document?: string; version?: string; query?: Record<string, string | number | undefined>; body?: unknown }): Promise<T>;
  snapshot(document: string, png: Blob): Promise<void>;
  exportFile(name: string, data: Blob): Promise<void>;
  toast(message: string, tone?: "success" | "error"): void;
  /** A page in Flawtrail (/findings/…), or an https address, which people confirm first. */
  open(href: string): void;
  /**
   * Goes to a place in a screen that is a page, such as a tab or a record. `at`
   * is up to 200 characters of your own. It stands in the address as ?at=…, so
   * Back works, a reload stays there, and /plugins/<plugin>/<screen>?at=… links
   * to it. Draw in `onGo`, which hears of it however somebody got there.
   * `replace`: without a step for Back.
   */
  go(at: string, o?: { replace?: boolean }): void;
  /** Register a save callback while edits are pending. Clear with null once saved. */
  unsaved(save: (() => Promise<boolean>) | null): void;
  /** Page views only, directly after a click. The host keeps its own exit control.
   * Pass null to restore the normal layout. No browser fullscreen permission. */
  focusMode(onExit: (() => void) | null): Promise<void>;
  onGo(draw: (at: string) => void): void;
  /**
   * Opens Flawtrail's own window for who tests an engagement and when. The person
   * who looks chooses and saves there, with their own rights, so this needs no
   * permission. Without `engagement` they choose that too; `person` is put on
   * the team for them to check. Resolves when it closes, with whether something
   * was saved. Only right after a click.
   */
  assign(o?: { engagement?: string; person?: string }): Promise<boolean>;
  /**
   * Opens Flawtrail's own window where the person who looks adds and removes when
   * they are away. Resolves when it closes, with whether something changed. The
   * plugin hears nothing else, so this needs no permission. Only right after a click.
   */
  timeAway(): Promise<boolean>;
  /**
   * Opens Flawtrail's own window where people read and change what a tool will
   * do, and say yes: one of the plugin's tools that has a button, with `input`
   * filled in, or what an agent asked for (`requests.list` in the backend).
   * Resolves when it closes, with whether it was decided. Only right after a click.
   */
  review(o: { tool: string; input?: Record<string, unknown> } | { request: string }): Promise<boolean>;
  /**
   * Opens Flawtrail's own window where somebody accepts one of the plugin's
   * reports in the shared inbox as a finding. `report` is its id from
   * `inbox.list`. They need the right to triage the inbox (`person.canTriage`
   * in the backend), and choose the engagement and the rest themselves. Resolves
   * when it closes, with whether it was accepted. Only right after a click.
   */
  accept(report: string): Promise<boolean>;
  /** Tells the page around it that something changed, so that the number in the menu is asked for again, and in Settings the formats for importing. */
  changed(): void;
  /** Only right after a click. */
  copy(text: string): Promise<void>;
  /** Only right after a click. */
  download(fileName: string, text: string): Promise<void>;
}

declare global {
  // eslint-disable-next-line no-var
  var flawtrail: FlawtrailView;
}

export const flawtrail: FlawtrailView = globalThis.flawtrail;
