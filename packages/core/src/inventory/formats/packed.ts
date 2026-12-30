import type { AssetList } from "../report";
import { isRow } from "./build";

/** How much is in one block. */
const BLOCK = 1024 * 1024;

/**
 * The assets of a large file, as bytes: 200,000 of them are several gigabytes as objects, and whoever takes them in
 * only looks at a few hundred at a time. Each call of at() makes the asset anew.
 */
export class PackedAssets implements AssetList {
  private readonly blocks: Uint8Array[] = [];
  /** Which block each is in, and where it begins and ends there. */
  private readonly block: number[] = [];
  private readonly from: number[] = [];
  private readonly to: number[] = [];
  private free = 0;
  /** The ports that a scan looked at can be thousands, and are the same for all of its hosts: each such list is kept once. */
  private readonly scans = new Map<string, number>();
  private readonly scanned: string[] = [];
  private readonly scan: number[] = [];
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();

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
    let last = this.blocks.at(-1);
    if (!last || this.free + bytes.length > last.length) {
      last = new Uint8Array(Math.max(BLOCK, bytes.length));
      this.blocks.push(last);
      this.free = 0;
    }
    last.set(bytes, this.free);
    this.block.push(this.blocks.length - 1);
    this.from.push(this.free);
    this.to.push((this.free += bytes.length));
  }
  at(index: number): unknown {
    const i = index < 0 ? this.length + index : index;
    if (!(i in this.block)) return undefined;
    const asset: unknown = JSON.parse(this.decoder.decode(this.blocks[this.block[i]!]!.subarray(this.from[i], this.to[i])));
    const scanned = this.scanned[this.scan[i]!];
    return scanned && isRow(asset) ? { ...asset, scanned: JSON.parse(scanned) as unknown } : asset;
  }
}
