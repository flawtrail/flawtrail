import type { AssetList } from "../report";
import { isRow } from "./build";

/** How much is in one block. */
const BLOCK = 1024 * 1024;
/** Blocks that are kept as they are, once somebody has read in them: whoever goes through a list reads in one for a while. */
const OPEN = 4;

/** What makes a block smaller, and what makes it whole again. */
export interface Squeeze {
  pack(block: Uint8Array): Uint8Array;
  unpack(packed: Uint8Array): Uint8Array;
}

/**
 * The assets of a large file, as bytes: 500,000 of them are many gigabytes as objects, and whoever takes them in
 * only looks at a few hundred at a time. Each call of at() makes the asset anew. With `squeeze` a block is also made
 * smaller as soon as it is full, which takes some twenty times less room.
 */
export class PackedAssets implements AssetList {
  private readonly blocks: Uint8Array[] = [];
  /** The one that is being filled. */
  private last = new Uint8Array(BLOCK);
  private free = 0;
  /** Those that were read in last, by their number. */
  private readonly open = new Map<number, Uint8Array>();
  /** Which block each is in, and where it begins and ends there. */
  private readonly block: number[] = [];
  private readonly from: number[] = [];
  private readonly to: number[] = [];
  /** The ports that a scan looked at can be thousands, and are the same for all of its hosts: each such list is kept once. */
  private readonly scans = new Map<string, number>();
  private readonly scanned: string[] = [];
  private readonly scan: number[] = [];
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();

  constructor(private readonly squeeze?: Squeeze) {}

  get length(): number {
    return this.block.length;
  }
  push(asset: unknown): void {
    const { scanned, ...rest } = isRow(asset) ? asset : {};
    const ports = scanned === undefined ? "" : JSON.stringify(scanned);
    let scan = ports ? this.scans.get(ports) : -1;
    if (scan === undefined) this.scans.set(ports, (scan = this.scanned.push(ports) - 1));
    this.scan.push(scan);
    const bytes = this.encoder.encode(JSON.stringify((isRow(asset) ? rest : asset) ?? null));
    if (this.free + bytes.length > this.last.length) {
      if (this.free) this.blocks.push(this.squeeze?.pack(this.last.subarray(0, this.free)) ?? this.last);
      // What was made smaller is a copy, so the same room is filled again.
      if (!this.squeeze || bytes.length > this.last.length) this.last = new Uint8Array(Math.max(BLOCK, bytes.length));
      this.free = 0;
    }
    this.last.set(bytes, this.free);
    this.block.push(this.blocks.length);
    this.from.push(this.free);
    this.to.push((this.free += bytes.length));
  }
  at(index: number): unknown {
    const i = index < 0 ? this.length + index : index;
    if (!(i in this.block)) return undefined;
    const asset: unknown = JSON.parse(this.decoder.decode(this.whole(this.block[i]!).subarray(this.from[i], this.to[i])));
    const scanned = this.scanned[this.scan[i]!];
    return scanned && isRow(asset) ? { ...asset, scanned: JSON.parse(scanned) as unknown } : asset;
  }
  private whole(n: number): Uint8Array {
    if (n === this.blocks.length) return this.last;
    if (!this.squeeze) return this.blocks[n]!;
    const block = this.open.get(n) ?? this.squeeze.unpack(this.blocks[n]!);
    // The one that was read in last goes last, and the first of them makes room.
    this.open.delete(n);
    this.open.set(n, block);
    if (this.open.size > OPEN) this.open.delete(this.open.keys().next().value!);
    return block;
  }
}
