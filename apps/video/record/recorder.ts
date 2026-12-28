import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import type { CDPSession, Locator, Page } from "playwright-core";
import { APP_FPS, SHARP, VIEW, type Recorded } from "../film/shot.ts";

// Films the real app, one picture at a time. The time in the page stands still while a
// picture is taken and then goes on by a thirtieth of a second, so nothing depends on how
// fast this computer is. Everything that a person does goes through here, and is written
// down: where the hand was, when it pressed, when a key went down. The film draws the
// pointer from that, and lets a click be heard.

/** The same "random" numbers every time, so that a shot can be taken again. */
function dice(seed: string) {
  let n = createHash("sha256").update(seed).digest().readUInt32LE(0);
  return () => {
    n = (n + 0x6d2b79f5) | 0;
    let t = Math.imul(n ^ (n >>> 15), 1 | n);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}
type Point = { x: number; y: number };
/** ⌫ in a text is a slip of the finger that somebody takes back. */
const BACK = "⌫";

/** When each key goes down, in seconds. Words come in bursts, and a hand waits a little between them. */
function keysOf(text: string, random: () => number, speed: number): { at: number; key: string }[] {
  let at = 0;
  return [...text].map((key, i, all) => {
    const before = all[i - 1] ?? "";
    let wait = (0.6 + random() * 0.75) / speed;
    if (before === " ") wait *= 1.25;
    if (".,:".includes(before) && before) wait += 0.16 + random() * 0.2;
    // It takes a moment to see the slip. Taking it back is one key again and again.
    if (key === BACK) wait = before === BACK ? 0.085 : 0.3;
    if (before === BACK && key !== BACK) wait += 0.12;
    at += i ? wait : 0;
    return { at, key };
  });
}

export class Recorder {
  readonly shot: Recorded;
  private readonly page: Page;
  private readonly cdp: CDPSession;
  private readonly folder: string;
  private readonly pictures = new Map<string, number>();
  private readonly random: () => number;
  private at: Point;
  private down = false;
  private others: { page: Page; keys: { at: number; key: string }[] }[] = [];
  private spent = 0;

  private constructor(page: Page, cdp: CDPSession, folder: string, name: string, from: Point) {
    [this.page, this.cdp, this.folder] = [page, cdp, folder];
    this.shot = { name, frames: [], pointer: [], marks: {}, clicks: [], typed: [] };
    this.random = dice(name);
    this.at = from;
  }

  /** The page is open and quiet. From now on its clock only moves when a picture is taken. */
  static async start(page: Page, folder: string, name: string, from: Point): Promise<Recorder> {
    rmSync(`${folder}/${name}`, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    mkdirSync(`${folder}/${name}`, { recursive: true });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Animation.enable");
    await page.mouse.move(from.x, from.y);
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 50));
    return new Recorder(page, cdp, folder, name, from);
  }

  get now() {
    return this.shot.frames.length / APP_FPS;
  }

  /** One picture. */
  private async frame() {
    const began = performance.now();
    const now = this.now;
    await Promise.all(this.others.map(async (o) => {
      while (o.keys.length && o.keys[0]!.at <= now) await press(o.page, o.keys.shift()!.key);
    }));
    this.others = this.others.filter((o) => o.keys.length);
    await this.page.clock.runFor(this.shot.frames.length % 3 ? 33 : 34);
    // Counted from the top of the page, which may have been scrolled away.
    const { cssVisualViewport: seen } = await this.cdp.send("Page.getLayoutMetrics");
    // Asked for its own size, Chrome gives one no sharper than the window, whatever its deviceScaleFactor.
    const { data } = await this.cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 93, optimizeForSpeed: true, clip: { x: seen.pageX, y: seen.pageY, ...VIEW, scale: SHARP } });
    const hash = createHash("sha1").update(data).digest("base64");
    if (!this.pictures.has(hash)) {
      this.pictures.set(hash, this.pictures.size);
      writeFileSync(`${this.folder}/${this.shot.name}/${this.pictures.get(hash)}.jpg`, Buffer.from(data, "base64"));
    }
    this.shot.frames.push(this.pictures.get(hash)!);
    this.shot.pointer.push([Math.round(this.at.x * 10) / 10, Math.round(this.at.y * 10) / 10, this.down ? 1 : 0]);
    // Animations in the style sheet have a clock of their own, which can only be slowed down.
    this.spent = this.spent ? this.spent * 0.8 + (performance.now() - began) * 0.2 : performance.now() - began;
    if (this.shot.frames.length % 5 === 1) await this.cdp.send("Animation.setPlaybackRate", { playbackRate: Math.min(1, 1000 / APP_FPS / this.spent) });
  }

  async wait(seconds: number) {
    for (const end = this.now + seconds; this.now < end - 0.01; ) await this.frame();
  }
  /** Until something is there. Nobody wants to watch a server that builds a page for the first time, so a longer wait isn't filmed. */
  async until(locator: Locator) {
    for (let n = 0; n < 200; n++) {
      if (await locator.isVisible()) return;
      if (n < 8) await this.frame();
      else {
        await this.page.clock.runFor(33);
        await this.page.waitForTimeout(80);
      }
    }
    await this.page.screenshot({ path: `${this.folder}/${this.shot.name}/failed.png` });
    throw new Error(`${this.shot.name}: nothing came of ${locator}`);
  }
  mark(name: string) {
    this.shot.marks[name] = this.now;
  }

  /** The hand goes there: quickly at first, a little too far on a long way, and back. */
  async point(to: Locator | Point, spot: [number, number] = [0.5, 0.55]) {
    let goal: Point;
    let size = 40;
    if ("x" in to) goal = to;
    else {
      const box = (await to.boundingBox())!;
      size = Math.min(box.width, box.height * 2.5, 160);
      goal = { x: box.x + box.width * (spot[0] + (this.random() - 0.5) * 0.16), y: box.y + box.height * (spot[1] + (this.random() - 0.5) * 0.16) };
    }
    const far = Math.hypot(goal.x - this.at.x, goal.y - this.at.y);
    if (far < 3) return;
    const over = far > 260 ? 1 + 0.012 + this.random() * 0.016 : 1;
    const first = { x: this.at.x + (goal.x - this.at.x) * over + (this.random() - 0.5) * (far > 260 ? 7 : 0), y: this.at.y + (goal.y - this.at.y) * over };
    await this.stroke(first, 0.16 + 0.115 * Math.log2(far / size + 1), (this.random() - 0.42) * 0.11);
    if (over > 1) {
      await this.wait(0.05);
      await this.stroke(goal, 0.17, 0);
    }
  }
  private async stroke(to: Point, lasts: number, bend: number) {
    const from = this.at;
    const steps = Math.max(2, Math.round(lasts * APP_FPS));
    for (let n = 1; n <= steps; n++) {
      // Fastest before the middle, as a hand is.
      const t = (n / steps) ** 0.86;
      const way = t * t * t * (t * (t * 6 - 15) + 10);
      const side = Math.sin(way * Math.PI) * bend;
      this.at = { x: from.x + (to.x - from.x) * way - (to.y - from.y) * side, y: from.y + (to.y - from.y) * way + (to.x - from.x) * side };
      await this.page.mouse.move(this.at.x, this.at.y);
      await this.frame();
    }
  }
  async click(to: Locator, { spot, rest = 0.13 }: { spot?: [number, number]; rest?: number } = {}) {
    await this.point(to, spot);
    await this.wait(rest + this.random() * 0.1);
    this.down = true;
    this.shot.clicks.push(this.now);
    await this.page.mouse.down();
    await this.wait(0.1);
    await this.page.mouse.up();
    this.down = false;
    await this.frame();
  }

  /** Turns the wheel, a few notches, over whatever the hand is on. */
  async scroll(by: number, lasts = 0.8) {
    const steps = Math.round(lasts * APP_FPS);
    const way = (n: number) => 1 - (1 - n / steps) ** 3;
    for (let n = 1; n <= steps; n++) {
      await this.page.mouse.wheel(0, by * (way(n) - way(n - 1)));
      await this.frame();
    }
  }

  /** Types into whatever has the focus. `speed`: keys a second, about. */
  async type(text: string, speed = 13) {
    const began = this.now;
    const keys = keysOf(text, this.random, speed);
    this.shot.typed.push({ from: began, to: began + keys.at(-1)!.at + 0.1, who: "me" });
    while (keys.length) {
      while (keys.length && keys[0]!.at <= this.now - began) await press(this.page, keys.shift()!.key);
      await this.frame();
    }
  }
  /** Somebody else types at the same time, in a browser of their own. */
  meanwhile(page: Page, text: string, { after = 0, speed = 12 } = {}) {
    const began = this.now + after;
    const keys = keysOf(text, this.random, speed).map((k) => ({ ...k, at: k.at + began }));
    this.shot.typed.push({ from: began, to: keys.at(-1)!.at + 0.1, who: "other" });
    this.others.push({ page, keys });
  }

  async end(): Promise<Recorded> {
    await this.page.context().close();
    return this.shot;
  }
}

const press = (page: Page, key: string) => (key === BACK ? page.keyboard.press("Backspace") : key === "\n" ? page.keyboard.press("Enter") : page.keyboard.type(key));
