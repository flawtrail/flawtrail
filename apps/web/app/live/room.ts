import * as Y from "yjs";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import { colorBeside, type CollabStatus, type CollabUser } from "../composables/collab";

// The browser end of live editing: one Yjs
// document per room, kept in step with the server over /collab with the
// y-websocket framing. Rooms: finding:<id> (one fragment per narrative
// field) and report:<engagementId> (one fragment per report section); every
// editor on a page shares the room's document. Owns the socket, the sync
// handshake, awareness (who is here, where their caret is) and reconnection.

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const MSG_QUERY_AWARENESS = 3;
const MSG_CHANGED = 4;
const MSG_SAVED = 5;
/** The server closes with one of these when it is more than it takes: the text, or one message. */
const TOO_MUCH = [4413, 1009];
const HEARTBEAT_MS = 15_000;
/** A server answers at once. One that hangs never does, and there may be another. */
const ANSWER_MS = 10_000;

export class CollabProvider {
  readonly doc = new Y.Doc();
  readonly awareness: awarenessProtocol.Awareness;
  readonly status = ref<CollabStatus>("connecting");
  readonly synced = ref(false);
  readonly canEdit = ref(false);
  readonly peers = shallowRef<CollabUser[]>([]);
  readonly error = ref("");
  /** Edits made here that the server hasn't said are in its database. */
  readonly pending = ref(false);
  /** The server has them, but its database refuses. It goes on trying. */
  readonly failing = ref(false);
  /** Edits that closing this page would lose, or could. */
  readonly unsaved = computed(() => this.pending.value && (this.status.value !== "connected" || !this.canEdit.value || this.failing.value));

  /** Called when someone changed what isn't part of the document: facts, evidence, comments, sections. */
  onChanged: (() => void) | null = null;

  private ws: WebSocket | null = null;
  private opening = false;
  private closed = false;
  /** The server doesn't take what is written here, and wouldn't the next time either. */
  private refused = false;
  private attempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private lastMessageAt = 0;
  /** The first heartbeat that wasn't answered yet. */
  private askedAt = 0;
  /** Edits sent over this connection. The server counts them too. */
  private sent = 0;
  private wake: (() => void) | null = null;
  private changedTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    readonly room: string,
    readonly user: CollabUser,
  ) {
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.awareness.setLocalStateField("user", user);
    this.doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === this) return;
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      this.pending.value = true;
      if (this.send(encoding.toUint8Array(enc))) this.sent++;
    });
    this.awareness.on("update", ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
      if (origin === "local") {
        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MSG_AWARENESS);
        encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [...added, ...updated, ...removed]));
        this.send(encoding.toUint8Array(enc));
      }
      this.refreshPeers();
    });
  }

  connect() {
    if (this.closed || this.ws || this.opening) return;
    if (!this.wake) {
      this.wake = () => {
        if (document.visibilityState !== "visible") return;
        this.tick();
        if (!this.ws && this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
          this.attempts = 0;
          void this.open();
        }
      };
      document.addEventListener("visibilitychange", this.wake);
      window.addEventListener("online", this.wake);
    }
    void this.open();
  }

  destroy() {
    this.closed = true;
    if (this.wake) {
      document.removeEventListener("visibilitychange", this.wake);
      window.removeEventListener("online", this.wake);
    }
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    if (this.changedTimer) clearTimeout(this.changedTimer);
    awarenessProtocol.removeAwarenessStates(this.awareness, [this.doc.clientID], "local");
    this.ws?.close();
    this.ws = null;
    this.awareness.destroy();
    this.doc.destroy();
    this.status.value = "closed";
  }

  private async open() {
    if (this.closed || this.refused || this.ws || this.opening) return;
    this.opening = true;
    let t: { ticket: string; path: string; canEdit: boolean };
    try {
      t = await $fetch("/api/collab", { method: "POST", body: { room: this.room }, timeout: ANSWER_MS });
    } catch (e) {
      this.opening = false;
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 401 || status === 403 || status === 404) {
        this.error.value = status === 401 ? "Your session has expired. Sign in again to keep editing." : "Live editing isn't available here.";
        this.status.value = "offline";
        return;
      }
      this.status.value = "reconnecting";
      this.scheduleReconnect();
      return;
    }
    this.opening = false;
    if (this.closed) return;
    this.canEdit.value = t.canEdit;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}${t.path}?ticket=${encodeURIComponent(t.ticket)}`);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    this.lastMessageAt = Date.now();
    this.askedAt = 0;
    setTimeout(() => ws.readyState === WebSocket.CONNECTING && ws.close(), ANSWER_MS);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.attempts = 0;
      this.sent = 0;
      this.failing.value = false;
      this.error.value = "";
      this.status.value = "connected";
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeSyncStep1(enc, this.doc);
      this.send(encoding.toUint8Array(enc));
      // As something new: this server may have heard from another that we left.
      this.awareness.setLocalState(this.awareness.getLocalState());
      if (this.heartbeat) clearInterval(this.heartbeat);
      this.heartbeat = setInterval(() => this.tick(), HEARTBEAT_MS);
    };
    ws.onmessage = (ev: MessageEvent) => {
      if (this.ws !== ws) return;
      this.lastMessageAt = Date.now();
      this.receive(new Uint8Array(ev.data as ArrayBuffer));
    };
    ws.onclose = (ev: CloseEvent) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.refused = TOO_MUCH.includes(ev.code);
      this.afterClose();
    };
  }

  private tick() {
    const ws = this.ws;
    if (!ws) return;
    const now = Date.now();
    const answered = this.lastMessageAt >= this.askedAt;
    // Gone without closing the connection.
    if (ws.readyState === WebSocket.OPEN && !answered && now - this.askedAt > ANSWER_MS) {
      this.ws = null;
      try {
        ws.close();
      } catch {
        /* closing */
      }
      this.afterClose();
      return;
    }
    if (answered) this.askedAt = now;
    this.awareness.setLocalState(this.awareness.getLocalState());
  }

  private afterClose() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
    if (others.length) awarenessProtocol.removeAwarenessStates(this.awareness, others, this);
    if (this.closed) return;
    if (this.refused) {
      this.error.value = "This text has become too large.";
      this.status.value = "offline";
      return;
    }
    this.status.value = "reconnecting";
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (this.closed || this.reconnectTimer) return;
    const delay = Math.min(15_000, 1000 * 2 ** this.attempts) + Math.random() * 300;
    this.attempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.closed && !this.ws) void this.open();
    }, delay);
  }

  private receive(data: Uint8Array) {
    const dec = decoding.createDecoder(data);
    const type = decoding.readVarUint(dec);
    if (type === MSG_SYNC) {
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      const sub = syncProtocol.readSyncMessage(dec, enc, this.doc, this);
      // The answer to a first step holds everything the server doesn't have yet.
      if (encoding.length(enc) > 1 && this.send(encoding.toUint8Array(enc))) this.sent++;
      if (sub === syncProtocol.messageYjsSyncStep2) this.synced.value = true;
    } else if (type === MSG_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(this.awareness, decoding.readVarUint8Array(dec), this);
    } else if (type === MSG_QUERY_AWARENESS) {
      this.sendAwareness();
    } else if (type === MSG_SAVED) {
      const ok = decoding.readVarUint(dec) === 1;
      const upTo = decoding.readVarUint(dec);
      this.failing.value = !ok;
      if (ok && upTo >= this.sent) this.pending.value = false;
    } else if (type === MSG_CHANGED) {
      // Several changes in a row are fetched once.
      if (this.changedTimer) clearTimeout(this.changedTimer);
      this.changedTimer = setTimeout(() => this.onChanged?.(), 250);
    }
  }

  private sendAwareness() {
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_AWARENESS);
    encoding.writeVarUint8Array(enc, awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.doc.clientID]));
    this.send(encoding.toUint8Array(enc));
  }

  private send(msg: Uint8Array): boolean {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(msg);
      return true;
    }
    return false;
  }

  private refreshPeers() {
    const byId = new Map<string, CollabUser>();
    for (const [clientId, state] of this.awareness.getStates()) {
      if (clientId === this.doc.clientID) continue;
      const u = state?.user as CollabUser | undefined;
      if (!u?.id || u.id === this.user.id) continue;
      byId.set(u.id, u);
    }
    this.peers.value = [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
    // The editors on the page write the first colour there again when they open.
    const mine = this.awareness.getLocalState()?.user as CollabUser | undefined;
    if (!mine) return;
    const color = colorBeside({ ...this.user, color: mine.color }, this.peers.value);
    if (color !== mine.color) this.awareness.setLocalStateField("user", { ...mine, color });
  }
}
