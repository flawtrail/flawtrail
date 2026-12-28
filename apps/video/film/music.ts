import { BEAT, BEATS, CLICKS, DEALT, FPS, PILE, SWEPT, WALL, beatOf, from } from "./time.ts";

// The music, written out and played by this file: no recordings, so nobody has to be asked
// and everybody can change it. It is made for the cut: one beat is exactly BEAT frames, and
// what happens on the screen happens on one.

export const RATE = 48_000;
/** Samples in a beat, and in a sixteenth. */
const Q = (RATE * BEAT) / FPS;
const STEP = Q / 4;
const LENGTH = Math.ceil(Q * BEATS);

type Stereo = [Float32Array, Float32Array];
const track = (): Stereo => [new Float32Array(LENGTH), new Float32Array(LENGTH)];
const hz = (note: number) => 440 * 2 ** ((note - 69) / 12);

/** The same "random" numbers every time. */
let seed = 1;
const noise = () => {
  seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) | 0;
  return seed / 2_147_483_648;
};

/** Adds a sound to a track: `at` and `lasts` in beats, `wave` gives a sample for each moment in seconds. */
function put([left, right]: Stereo, at: number, lasts: number, gain: number, wave: (t: number) => number, side = 0) {
  const from = Math.round(at * Q);
  const n = Math.min(Math.round(lasts * Q), LENGTH - from);
  for (let i = 0; i < n; i++) {
    // The last few milliseconds go to nothing, so that no end clicks.
    const s = wave(i / RATE) * gain * Math.min(1, (n - i) / 200);
    left[from + i]! += s * Math.min(1, 1 - side);
    right[from + i]! += s * Math.min(1, 1 + side);
  }
}

/** A filter that can be moved while it sounds, without a jump. */
function filter() {
  let [a, b] = [0, 0];
  return (x: number, cutoff: number, resonance = 0.7) => {
    const g = Math.tan((Math.PI * Math.min(cutoff, RATE * 0.45)) / RATE);
    const k = 1 / resonance;
    const high = (x - (g + k) * a - b) / (1 + g * (g + k));
    const band = g * high + a;
    const low = g * band + b;
    a = g * high + band;
    b = g * band + low;
    return { low, band, high };
  };
}
/** A saw without the edge a computer gives it. */
function saw(f: number, phase = Math.abs(noise())) {
  const d = f / RATE;
  return () => {
    phase = (phase + d) % 1;
    let v = 2 * phase - 1;
    if (phase < d) v -= -((phase / d - 1) ** 2);
    else if (phase > 1 - d) v -= ((phase - 1) / d + 1) ** 2;
    return v;
  };
}

/* The drums */

const drums = track();
const synths = track();
const room = track();
/** When the kick is heard: everything else makes way for it. */
const kicks: number[] = [];

function kick(at: number, gain = 1) {
  kicks.push(at);
  let phase = 0;
  put(drums, at, 0.75, 0.8 * gain, (t) => {
    phase += (46 + 190 * Math.exp(-t * 38)) / RATE;
    return Math.tanh(2.1 * Math.sin(2 * Math.PI * phase)) * Math.exp(-t * 7.5) + noise() * 0.35 * Math.exp(-t * 420);
  });
}
function clap(at: number, gain = 1) {
  const [body, air] = [filter(), filter()];
  const wave = (t: number) => {
    const hands = [0, 0.011, 0.021].reduce((n, d) => n + (t >= d ? Math.exp(-(t - d) * 190) : 0), 0) * 0.6 + (t > 0.026 ? Math.exp(-(t - 0.026) * 19) : 0);
    const n = noise();
    return (body(n, 1500, 1.1).band * 1.1 + air(n, 5200).high * 0.22) * hands;
  };
  put(drums, at, 0.6, 1.15 * gain, wave);
  put(room, at, 0.6, 0.5 * gain, wave);
}
function snare(at: number, gain = 1) {
  const f = filter();
  let phase = 0;
  put(drums, at, 0.35, 0.75 * gain, (t) => {
    phase += (185 + 90 * Math.exp(-t * 60)) / RATE;
    return Math.sin(2 * Math.PI * phase) * Math.exp(-t * 26) * 0.7 + f(noise(), 2600).high * Math.exp(-t * 23) * 0.5;
  });
}
function hat(at: number, gain = 1, open = false) {
  const f = filter();
  put(drums, at, open ? 0.45 : 0.2, 0.3 * gain, (t) => f(noise(), 8200).high * Math.exp(-t * (open ? 14 : 75)), at % 1 === 0.5 ? 0 : 0.25);
}
function crash(at: number, gain = 1) {
  const [l, r] = [filter(), filter()];
  put(drums, at, 5, 0.24 * gain, (t) => l(noise(), 4600).high * Math.exp(-t * 2.1), -0.7);
  put(drums, at, 5, 0.24 * gain, (t) => r(noise(), 5400).high * Math.exp(-t * 2.1), 0.7);
}

/* What goes up, comes down, and lands */

function riser(from: number, to: number, gain = 1) {
  const f = filter();
  const whole = ((to - from) * Q) / RATE;
  let phase = 0;
  const wave = (t: number) => {
    const x = t / whole;
    phase += (110 * 2 ** (2.4 * x)) / RATE;
    return (f(noise(), 400 * 2 ** (4.2 * x), 1.6).band * 0.75 + Math.sin(2 * Math.PI * phase) * 0.14) * x * x;
  };
  put(synths, from, to - from, 0.5 * gain, wave);
}
function impact(at: number, gain = 1) {
  let phase = 0;
  const f = filter();
  put(drums, at, 4, 0.75 * gain, (t) => {
    phase += (38 + 60 * Math.exp(-t * 9)) / RATE;
    return Math.tanh(1.6 * Math.sin(2 * Math.PI * phase)) * Math.exp(-t * 2.6);
  });
  put(room, at, 1, 0.9 * gain, (t) => f(noise(), 1800 * Math.exp(-t * 6) + 200).low * Math.exp(-t * 9));
}
/** Somebody's power goes off: everything that hums runs down. */
function powerDown(at: number, lasts: number) {
  const [a, b, f] = [{ phase: 0 }, { phase: 0 }, filter()];
  const whole = (lasts * Q) / RATE;
  const turn = (o: { phase: number }, f: number) => (o.phase = (o.phase + f / RATE) % 1) * 2 - 1;
  put(synths, at, lasts, 0.28, (t) => {
    const x = t / whole;
    const down = 520 * 2 ** (-4.2 * x ** 0.8);
    return f(turn(a, down) + turn(b, down * 1.008), 3200 * (1 - x) ** 2 + 90, 1.2).low * (1 - x) ** 0.6;
  });
}

/* The notes. Four bars that go round: F minor, D flat, A flat, E flat. They begin again with the report, after half a bar of drums, and go a bar back for the page where others report. */

const CHORDS = [[41, 56, 60, 65, 68], [37, 56, 61, 65, 68], [44, 56, 60, 63, 68], [39, 55, 58, 63, 67]];
const chordAt = (beat: number) => CHORDS[Math.floor((beat - (beat < from("report") ? from("agent") : beat < from("vdp") ? from("report") : from("vdp") - 4)) / 4) % 4]!;

function bass(at: number, note: number, lasts: number, bright: number, gain = 1) {
  const [one, two, f] = [saw(hz(note)), saw(hz(note) * 1.006), filter()];
  let phase = 0;
  put(synths, at, lasts, 0.36 * gain, (t) => {
    phase += hz(note) / RATE;
    const cut = 120 + bright * (420 + 2600 * Math.exp(-t * 14));
    // The upper part is what a phone can play of it.
    return Math.tanh(2.2 * f(one() + two(), cut, 1.5).low) * 0.75 + Math.sin(2 * Math.PI * phase) * 0.55;
  });
}
/** A chord of many saws, wide. `bright` in Hz. */
function chord(at: number, notes: number[], lasts: number, bright: number, gain: number, fall: number, wet = 0.35) {
  for (const side of [-1, 1]) {
    const saws = notes.flatMap((n) => [-0.14, -0.05, 0.04, 0.12].map((d) => saw(hz(n + d * (side > 0 ? 1 : 0.86)))));
    const [f, low] = [filter(), filter()];
    const wave = (t: number) => {
      const s = saws.reduce((sum, next) => sum + next(), 0) / Math.sqrt(saws.length);
      return low(f(s, bright * (0.35 + 0.65 * Math.exp(-t * fall)), 0.9).low, 170).high * Math.exp(-t * fall * 0.6) * Math.min(1, t * 400);
    };
    const loud = Float32Array.from({ length: Math.round(lasts * Q) }, (_, i) => wave(i / RATE));
    put(synths, at, lasts, 0.46 * gain, (t) => loud[Math.round(t * RATE)]!, side * 0.8);
    put(room, at, lasts, 0.4 * gain * wet, (t) => loud[Math.round(t * RATE)]!, side * 0.8);
  }
}
/** One short note, that comes back twice from the other side. */
function pluck(at: number, note: number, gain = 1, bright = 3400) {
  for (const [echo, loud, side] of [[0, 1, 0.15], [0.75, 0.42, -0.6], [1.5, 0.2, 0.6]] as const) {
    if (at + echo >= BEATS - 0.5) continue;
    const [a, b, f] = [saw(hz(note)), saw(hz(note + 12.04)), filter()];
    const wave = (t: number) => f(a() + b() * 0.4, 200 + bright * Math.exp(-t * 22), 1.3).low * Math.exp(-t * 9) * Math.min(1, t * 900);
    put(synths, at + echo, 0.8, 0.4 * gain * loud, wave, side);
    if (!echo) put(room, at, 0.8, 0.2 * gain, wave);
  }
}
/** A door that stays shut. */
function denied(at: number) {
  for (const [after, note] of [[0, 65], [0.25, 60]] as const) {
    const f = filter();
    const a = saw(hz(note));
    put(synths, at + after, 0.22, 0.6, (t) => f(Math.sign(a()) * 0.7, 2400, 1).low * Math.exp(-t * 11));
  }
}
function click(at: number, gain = 1) {
  const f = filter();
  put(drums, at, 0.12, 0.8 * gain, (t) => f(noise(), 3400, 2.5).band * (Math.exp(-t * 900) + (t > 0.055 ? 0.5 * Math.exp(-(t - 0.055) * 900) : 0)));
}

/** Somebody saves it once more. */
function saved(at: number, note: number, gain = 1) {
  click(at, 1.1 * gain);
  const [a, f] = [saw(hz(note)), filter()];
  put(synths, at, 0.5, 0.38 * gain, (t) => f(a(), 300 + 3600 * Math.exp(-t * 26), 1.4).low * Math.exp(-t * 11) * Math.min(1, t * 900));
}
/** A text turns into one that nobody can read, and is locked: notes in no order that settle on one, and a bolt. */
function sealed(at: number, notes: number[]) {
  for (let n = 0; n < 8; n++) {
    const f = hz(notes[Math.floor(Math.abs(noise()) * notes.length)]! + (n < 7 ? 24 : 12));
    put(synths, at + n / 16, 0.3, 0.2, (t) => (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * Math.exp(-t * 34) * Math.min(1, t * 1200), n % 2 ? 0.55 : -0.55);
  }
  for (const [after, note] of [[0.5, 53], [0.625, 41]] as const) {
    click(at + after, 1.2);
    put(drums, at + after, 0.3, 0.5, (t) => Math.sin(2 * Math.PI * hz(note) * t) * Math.exp(-t * 32));
  }
}
/** Paper that goes off the table. */
function whoosh(at: number, lasts: number, gain = 1) {
  const f = filter();
  const whole = (lasts * Q) / RATE;
  put(synths, at, lasts, 0.6 * gain, (t) => f(noise(), 700 + 5200 * (t / whole), 1.1).band * Math.sin(Math.PI * (t / whole) ** 0.6));
}

/* The piece */

const every = (from: number, to: number, by: number, play: (at: number, n: number) => void) => {
  for (let n = 0; from + n * by < to - 1e-6; n++) play(from + n * by, n);
};
const STABS = [0, 0.75, 1.5, 2.5, 3.25];
const CLIMB = [1, 2, 3, 4, 3, 2, 4, 3];

/** Four to the floor, as much of it as `full` says. */
function groove(from: number, to: number, full: { bright: number; low?: number; claps?: boolean; stabs?: number; arp?: number }) {
  const low = full.low ?? 1;
  every(from, to, 1, (at) => kick(at, low));
  every(from + 0.5, to, 1, (at) => hat(at, 1, true));
  every(from, to, 0.25, (at, n) => hat(at, [0.55, 0.3, 0.2, 0.4][n % 4]));
  // Between the kicks, never on one.
  every(from, to, 0.25, (at, n) => n % 4 && bass(at, chordAt(at)[0]! + (n % 8 === 7 ? 12 : 0), 0.23, full.bright, low * (n % 4 === 2 ? 1 : 0.8)));
  if (full.claps) every(from + 1, to, 2, (at) => clap(at));
  if (full.stabs) every(from, to, 4, (bar) => STABS.forEach((s) => bar + s < to && chord(bar + s, chordAt(bar).slice(1), 0.6, 5200 * full.stabs!, 1, 7)));
  if (full.arp) every(from, to, 0.25, (at, n) => pluck(at, chordAt(at)[CLIMB[n % 8]!]! + 12, full.arp! * (n % 4 ? 0.7 : 1)));
}
function roll(from: number, to: number) {
  const whole = to - from;
  every(from, to, 0.25, (at) => (at - from >= whole / 2 || (at * 2) % 1 === 0) && snare(at, 0.35 + 0.65 * ((at - from) / whole)));
}

function play() {
  const [agent, triage, report, plugins, tool, owner] = [from("agent"), from("triage"), from("report"), from("plugins"), from("tool"), from("owner")];
  const [retest, fixed, vdp, themes, nomore, ending] = [from("retest"), from("fixed"), from("vdp"), from("themes"), from("nomore"), from("ending")];

  // One file, and one more, and one more: up the scale, and faster. Then off the table.
  PILE.forEach(([at], i) => saved(at, [65, 68, 70, 72, 75, 77, 80, 82][i]!, 0.8 + i * 0.05));
  every(0, SWEPT.selected, 1, (at) => kick(at, 0.75));
  every(0, SWEPT.selected, 0.25, (at, n) => hat(at, [0.5, 0.25, 0.4, 0.25][n % 4]));
  every(1, SWEPT.selected, 0.25, (at, n) => bass(at, 41, 0.22, 0.25 + n * 0.06, 0.6));
  roll(2, SWEPT.selected);
  saved(SWEPT.selected, 89, 1.1);
  whoosh(SWEPT.gone, 0.45);

  // Four doors stay shut, the fifth doesn't, and the power goes.
  every(agent, agent + 4, 1, (at) => { kick(at); denied(at); });
  every(agent, agent + 4, 0.25, (at, n) => hat(at, 0.3 + n * 0.04));
  every(agent + 3.5, agent + 4, 0.125, (at, n) => snare(at, 0.5 + n * 0.12));
  // What is heard is the power that goes, more than the blow.
  impact(agent + 4, 0.6);
  crash(agent + 4, 0.5);
  chord(agent + 4, [41, 53, 56, 60, 65], 2, 2800, 0.65, 2.6, 0.8);
  powerDown(agent + 4.25, 2.5);
  riser(agent + 5.5, triage);
  every(triage - 1, triage, 0.25, (at, n) => snare(at, 0.4 + n * 0.15));

  // The last two beats before the report are only drums.
  groove(triage, report - 2, { bright: 0.4, low: 0.8, claps: true, arp: 0.6 });
  crash(triage, 0.6);
  roll(report - 4, report - 0.25);
  riser(report - 5, report);

  crash(report);
  impact(report, 0.8);
  groove(report, report + 8, { bright: 1, claps: true, stabs: 1 });
  crash(report + 8, 0.7);
  groove(report + 8, plugins, { bright: 1, claps: true, stabs: 1, arp: 0.6 });
  roll(plugins - 2, plugins);
  riser(plugins - 3, plugins);

  // The icons come up, two and two, and each pair is higher than the one before.
  impact(plugins, 0.5);
  crash(plugins);
  every(plugins + 0.125, plugins + 1.25, 0.125, (at, n) => pluck(at, chordAt(plugins)[1 + (n % 4)]! + (n < 4 ? 12 : 24), 0.7, 4200));
  groove(plugins, tool, { bright: 1.15, claps: true, stabs: 1.1, arp: 0.75 });
  riser(tool - 2, tool, 0.8);

  // It asks, and the drums wait for the answer.
  impact(tool, 0.8);
  crash(tool, 0.6);
  groove(tool, tool + 2, { bright: 0.8, claps: true, stabs: 0.9 });
  chord(tool + 2.25, [39, 55, 58, 62, 65], 2, 2600, 0.7, 1.6, 0.9);
  [70, 74].forEach((note, i) => pluck(tool + 2.25 + i * 0.25, note, 1.5, 4000));
  every(tool + 3, tool + 6, 0.5, (at) => hat(at, 0.55));
  every(tool + 3, tool + 6, 1, (at) => kick(at, 0.6));
  every(tool + 4, tool + 6, 0.25, (at, n) => pluck(at, chordAt(at)[CLIMB[n % 8]!]! + 12, 0.45 + n * 0.04, 1800 + n * 200));
  every(tool + 5.5, tool + 6, 0.125, (at, n) => snare(at, 0.4 + n * 0.12));
  // Yes.
  impact(tool + 6, 0.8);
  crash(tool + 6, 0.8);
  groove(tool + 6, owner, { bright: 1.1, claps: true, stabs: 1.1, arp: 0.75 });

  // Somebody has work to do: it gets quiet, and builds up again.
  impact(owner, 0.7);
  every(owner, retest, 4, (bar) => chord(bar, chordAt(bar).slice(1), Math.min(4, retest - bar), 1600 + (bar - owner) * 300, 0.6, 0.5, 0.9));
  every(owner, retest, 0.25, (at, n) => pluck(at, chordAt(at)[CLIMB[n % 8]!]! + 12, 0.42 + n * 0.014, 1400 + n * 95));
  every(owner, retest, 4, (at) => bass(at, chordAt(at)[0]!, Math.min(3.4, retest - at), 0.2, 0.8));
  every(owner + 1, retest, 2, (at) => clap(at, 0.6));
  every(owner + 2, retest, 0.5, (at) => hat(at, 0.6));
  riser(retest - 3, retest, 0.8);

  groove(retest, fixed - 1, { bright: 0.7, low: 0.8, claps: true, arp: 0.7 });
  roll(fixed - 4, fixed - 1);
  riser(fixed - 5, fixed - 0.9, 1.2);
  // One beat of nothing: is it fixed?

  impact(fixed, 1.1);
  crash(fixed, 1.2);
  chord(fixed, [44, 56, 60, 63, 68, 72], 2, 6500, 1.3, 2.4, 0.7);
  groove(fixed, vdp, { bright: 1.2, claps: true, stabs: 1.15, arp: 0.8 });
  roll(vdp - 1, vdp);

  // Somebody else, somewhere else: only a beat and a low bass, while they write. It is locked and sent, and the answer is two notes.
  const send = vdp + 5;
  impact(vdp, 0.6);
  crash(vdp, 0.5);
  groove(vdp, send, { bright: 0.35, low: 0.8, claps: true });
  every(vdp, send, 1.5, (at) => pluck(at, chordAt(at)[4]!, 0.8, 2200));
  every(vdp + 2.25, vdp + 3.375, 0.125, (at, n) => click(at, [0.4, 0.25, 0.32][n % 3]));
  sealed(send, chordAt(send).slice(1));
  whoosh(send + 0.6, 0.6, 0.9);
  every(send, themes, 0.5, (at) => hat(at, 0.55));
  every(send + 1, themes, 1, (at) => kick(at, 0.7));
  [75, 80].forEach((note, i) => pluck(vdp + 6.5 + i * 0.25, note, 1.4, 4000));
  roll(themes - 1.5, themes);
  riser(themes - 3, themes);

  // Every report is dealt with a note, up the scale and closer together, until all of them are there.
  impact(themes, 0.8);
  crash(themes);
  groove(themes, WALL, { bright: 1.3, claps: true, stabs: 1.1 });
  DEALT.forEach((dealt, i) => {
    const at = Math.max(themes, dealt);
    pluck(at, [65, 68, 70, 72, 75, 77, 80, 82, 84, 87, 89][i]!, 1.35, 4600);
    if (i) whoosh(at - 0.12, 0.34, 0.3 + i * 0.03);
  });
  every(themes + 4, WALL, 0.5, (at) => at % 1 && kick(at, 0.75));
  every(WALL - 1.5, WALL, 0.125, (at, n) => snare(at, 0.3 + n * 0.055));
  riser(themes + 2, WALL, 1.2);
  impact(WALL, 1);
  crash(WALL, 1.1);
  chord(WALL, [41, 56, 60, 65, 68, 72], 1.5, 6500, 1.3, 1.8, 0.7);
  every(WALL + 0.5, nomore, 0.25, (at) => bass(at, 41, 0.22, 1.2));
  every(WALL + 0.5, nomore, 0.5, (at) => kick(at));

  // The drums stop for the file that nobody needs, and the line through it.
  impact(nomore, 0.6);
  kick(nomore);
  chord(nomore, [37, 53, 56, 61], 1.4, 2400, 0.8, 2.2, 0.6);
  saved(nomore + 0.5, 84);
  kick(nomore + 1, 0.8);
  whoosh(nomore + 1, 0.3, 0.7);
  riser(nomore, ending, 0.8);
  every(ending - 0.5, ending, 0.125, (at, n) => snare(at, 0.5 + n * 0.12));

  // The dot of the logo: found, being fixed, fixed.
  impact(ending, 0.8);
  crash(ending, 0.9);
  chord(ending, [44, 56, 60, 63, 68, 72], 5.5, 5200, 1, 0.85, 0.9);
  bass(ending, 32, 5, 0.3, 0.7);
  [75, 77, 80].forEach((note, i) => pluck(ending + i * 0.75, note, 1.7, 4200));

  for (const at of CLICKS) click(beatOf(at));
}

/* The desk */

/** A hall: eight echoes that feed themselves, and four that blur them. */
function hall([left, right]: Stereo): Stereo {
  const out = track();
  const input = left.map((l, i) => (l + right[i]!) * 0.5);
  [0, 23].forEach((spread, c) => {
    const to = out[c]!;
    for (const size of [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617]) {
      const line = new Float32Array(Math.round((size + spread) * 1.45));
      let dull = 0;
      for (let i = 0, p = 0; i < LENGTH; i++, p = (p + 1) % line.length) {
        const heard = line[p]!;
        dull = heard * 0.72 + dull * 0.28;
        line[p] = input[i]! + dull * 0.8;
        to[i]! += heard * 0.13;
      }
    }
    for (const size of [556, 441, 341, 225]) {
      const line = new Float32Array(size + spread);
      for (let i = 0, p = 0; i < LENGTH; i++, p = (p + 1) % line.length) {
        const heard = line[p]!;
        line[p] = to[i]! + heard * 0.5;
        to[i] = heard - to[i]!;
      }
    }
  });
  return out;
}

/** All of it, ready for the film. */
export function music(): Stereo {
  play();
  const wet = hall(room);
  // The rest ducks under each kick and comes back before the next.
  const duck = new Float32Array(LENGTH).fill(1);
  for (const at of kicks) {
    const from = Math.round(at * Q);
    for (let i = 0; i < STEP * 3 && from + i < LENGTH; i++) duck[from + i] = Math.min(duck[from + i]!, 0.22 + 0.78 * Math.min(1, i / (STEP * 2.4)) ** 1.4);
  }
  const out = track();
  out.forEach((to, c) => {
    const rumble = filter();
    for (let i = 0; i < LENGTH; i++) {
      const s = drums[c]![i]! + (synths[c]![i]! + wet[c]![i]! * 0.9) * duck[i]!;
      const end = Math.min(1, (LENGTH - i) / (Q * 2.5));
      to[i] = Math.tanh(rumble(s * 0.7, 30).high) * end;
    }
  });
  return out;
}
