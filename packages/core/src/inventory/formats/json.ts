import { FILE_LIMITS, FileError, type Reader } from "./types";

// JSON in pieces. Tools write it in three ways, and some do it a bit wrong: an object on each line, one list of
// objects (Masscan's has a comma too many when it was stopped), or an object with a long list in it. The objects come
// out one by one.

export interface JsonEvents {
  /** A member of the outermost list, an object on a line of its own, or a member of a list that was asked for. */
  item(value: unknown, list: string): void;
  /** The outermost object, without the lists whose members came out one by one. */
  object?(value: Record<string, unknown>): void;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
/** A first line that is longer than this belongs to a file with everything on one line. */
const FIRST_LINE = 1024 * 1024;

export class JsonReader implements Reader {
  /** It ended in the middle of something. */
  cut = false;
  /** Lines or values that aren't JSON. */
  bad = 0;
  private way: Reader | null = null;
  private start = "";

  constructor(
    private readonly lists: ReadonlySet<string>,
    private readonly on: JsonEvents,
  ) {}

  feed(text: string): void {
    if (this.way) return this.way.feed(text);
    this.start += text;
    const from = this.start.trimStart();
    const end = from.indexOf("\n");
    if (end >= 0 || from.length > FIRST_LINE) this.choose(end < 0 ? null : from.slice(0, end), from);
  }

  end(): void {
    if (!this.way) this.choose(this.start.trim(), this.start.trimStart());
    this.way!.end();
  }

  private choose(line: string | null, all: string): void {
    const first = line?.startsWith("{") ? parsed(line) : undefined;
    const lines = isObject(first) && !Object.keys(first).some((k) => this.lists.has(k) && Array.isArray(first[k]));
    this.start = "";
    this.way = lines ? new Lines(this.line) : new Structure(this.lists, this.on, this);
    this.way.feed(all);
  }

  private readonly line = (line: string, last: boolean): void => {
    if (!line.trim()) return;
    const v = parsed(line);
    if (v !== undefined) this.on.item(v, "");
    else if (last) this.cut = true;
    else this.bad++;
  };
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Text line by line. `last`: the file ended without the line being ended. */
export class Lines implements Reader {
  private rest = "";
  constructor(private readonly on: (line: string, last: boolean) => void) {}
  feed(text: string): void {
    let at = 0;
    for (let nl = text.indexOf("\n"); nl >= 0; nl = text.indexOf("\n", at)) {
      const line = this.rest + text.slice(at, nl);
      this.rest = "";
      at = nl + 1;
      this.on(line.endsWith("\r") ? line.slice(0, -1) : line, false);
    }
    this.rest += text.slice(at);
    if (this.rest.length > FILE_LIMITS.piece) throw new FileError("broken");
  }
  end(): void {
    if (this.rest) this.on(this.rest, true);
    this.rest = "";
  }
}

/** Lists and objects over many lines: finds where each value ends, and leaves reading it to JSON.parse. */
class Structure implements Reader {
  private text = "";
  /** Where the search goes on, and where the value began that we are in (-1: in none). */
  private at = 0;
  private from = -1;
  private depth = 0;
  private quoted = false;
  /** What is around us: a list (with its name) or the outermost object. */
  private readonly around: ({ list: string } | { members: [string, unknown][]; key: string | null })[] = [];

  constructor(
    private readonly lists: ReadonlySet<string>,
    private readonly on: JsonEvents,
    private readonly said: { cut: boolean; bad: number },
  ) {}

  feed(piece: string): void {
    const drop = this.from >= 0 ? this.from : this.at;
    this.text = this.text.slice(drop) + piece;
    this.at -= drop;
    if (this.from >= 0) this.from = 0;
    if (this.text.length > FILE_LIMITS.piece + piece.length) throw new FileError("broken");
    while (this.at < this.text.length) if (!(this.from >= 0 ? this.toEnd() : this.next())) return;
  }

  end(): void {
    // A number or a word at the very end has nothing after it.
    if (this.from >= 0 && !this.depth && !this.quoted) this.value(this.text.slice(this.from));
    else if (this.from >= 0) this.said.cut = true;
    if (this.around.length) this.said.cut = true;
    this.finish();
  }

  /** What was read of the outermost object still counts when the end is missing. */
  private finish() {
    for (const a of this.around.splice(0)) if ("members" in a) this.on.object?.(Object.fromEntries(a.members));
  }

  /** Between two values. */
  private next(): boolean {
    const c = this.text.charCodeAt(this.at);
    const here = this.around.at(-1);
    // Spaces, commas, a byte order mark, and the sign that some put before each line.
    if (c <= 32 || c === 44 || c === 0xfeff || (c === 58 && here && "members" in here)) {
      this.at++;
      return true;
    }
    if (c === 93 /* ] */ || c === 125 /* } */) {
      this.at++;
      const closed = this.around.pop();
      if (!closed) this.said.bad++;
      else if ("members" in closed) this.on.object?.(Object.fromEntries(closed.members));
      return true;
    }
    if (!here && c === 91 /* [ */) {
      this.around.push({ list: "" });
      this.at++;
      return true;
    }
    if (!here && c === 123 /* { */ && this.lists.size) {
      this.around.push({ members: [], key: null });
      this.at++;
      return true;
    }
    if (here && "members" in here && here.key !== null && c === 91 && this.lists.has(here.key)) {
      this.around.push({ list: here.key });
      here.key = null;
      this.at++;
      return true;
    }
    this.from = this.at;
    return true;
  }

  /** To the end of the value that began at `from`. False: it isn't here yet. */
  private toEnd(): boolean {
    const { text } = this;
    for (let i = this.at; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (this.quoted) {
        if (c === 92 /* \ */) {
          if (i + 1 >= text.length) {
            this.at = i;
            return false;
          }
          i++;
        } else if (c === 34) {
          this.quoted = false;
          if (!this.depth) return this.done(i + 1);
        }
      } else if (c === 34) this.quoted = true;
      else if (c === 91 || c === 123) this.depth++;
      else if (c === 93 || c === 125) {
        if (!this.depth) return this.done(i);
        if (!--this.depth) return this.done(i + 1);
      } else if (!this.depth && (c === 44 || c <= 32 || c === 58)) return this.done(i);
    }
    this.at = text.length;
    return false;
  }

  private done(end: number): boolean {
    // Something that is neither a value nor a sign we know: go on after it.
    const to = end > this.from ? end : end + 1;
    this.value(this.text.slice(this.from, to));
    this.at = to;
    this.from = -1;
    return true;
  }

  private value(raw: string): void {
    const v = parsed(raw);
    const here = this.around.at(-1);
    if (here && "members" in here) {
      if (here.key === null) {
        if (typeof v === "string") here.key = v;
        else this.said.bad++;
        return;
      }
      if (v === undefined) this.said.bad++;
      else here.members.push([here.key, v]);
      here.key = null;
    } else if (v === undefined) this.said.bad++;
    else this.on.item(v, here?.list ?? "");
  }
}
