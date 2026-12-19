/**
 * The ambulance's sounds as numbers (no Web Audio, no DOM; unit-tested): its gearbox, the engine loops
 * made from recordings, the siren's sweep, the horn's tone. van.ts plays them.
 *
 * The engine. A pitched-up idle, or any single waveform revved up and down, sounds like a chainsaw: every
 * cycle identical, the whole spectrum sliding with the revs. In a real engine each cylinder's bang is a
 * little different, the block and the exhaust keep their resonances, and only the rate of the bangs
 * changes. So we take a recording with the time of every single firing (res/audio/van/van.json,
 * scripts/assets/fetch-van-audio.mjs), cut it into firings, and lay them down again at the rate we want,
 * each a different one, hardly pitched at all.
 */
import { level, type Pcm, type Rand } from './synth';

// ───────────────────────────── the gearbox ─────────────────────────────

export const IDLE = 750;
export const REDLINE = 2900;
/** engine rpm per m/s of road speed, gear by gear (a heavy diesel: long legs, low revs) */
const RATIOS = [430, 255, 165, 120, 92];
const REVERSE = 380;
/** an upshift: the engine lets go for this long (s) */
const SHIFT = 0.28;
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * A five-speed automatic behind a torque converter. Light on the pedal it shifts early, floored it holds
 * each gear; from a standstill the converter slips, so the engine speeds up before the van does.
 */
export class Gearbox {
  gear = 1;
  rpm = IDLE;
  /** what the engine is pulling, 0..1 (the pedal, let go of during a shift) */
  pull = 0;
  private sinceShift = 9;
  private lift = 0;

  step(speed: number, throttle: number, reverse: boolean, dt: number): void {
    this.sinceShift += dt;
    this.lift = Math.max(0, this.lift - dt);
    if (reverse) this.gear = 1;
    else {
      const at = speed * RATIOS[this.gear - 1];
      const up = mix(1650, 2650, throttle);
      const down = mix(950, 1450, throttle);
      if (at > up && this.gear < RATIOS.length && this.sinceShift > 0.7) {
        this.gear++;
        this.sinceShift = 0;
        this.lift = SHIFT;
      } else if (at < down && this.gear > 1 && this.sinceShift > 0.45) {
        this.gear--;
        this.sinceShift = 0;
      }
    }
    const road = speed * (reverse ? REVERSE : RATIOS[this.gear - 1]);
    const slipping = IDLE + throttle * 1050 * clamp01(1 - speed / 9);
    const want = Math.min(REDLINE, Math.max(IDLE, slipping, road + 90 * throttle));
    // it gains revs quicker than it loses them; a shift pulls them down to the next gear's
    const rate = want > this.rpm ? 5.5 : this.lift > 0 ? 9 : 3.2;
    this.rpm += (want - this.rpm) * Math.min(1, dt * rate);
    const pull = this.lift > 0 ? throttle * 0.25 : throttle;
    this.pull += (pull - this.pull) * Math.min(1, dt * (pull > this.pull ? 7 : 11));
  }

  /** standing, out of gear */
  reset(rpm = IDLE): void {
    this.gear = 1;
    this.rpm = rpm;
    this.pull = 0;
    this.sinceShift = 9;
    this.lift = 0;
  }
}

// ───────────────────────────── the engine ─────────────────────────────

/** six cylinders, four strokes: six firings in two turns of the crank */
export const FIRINGS_PER_CYCLE = 6;
/** firings a second */
export const firingHz = (rpm: number) => rpm / 20;

/** one cylinder's bang in a recording: where (samples), and how far to the next (samples) */
interface Firing {
  at: number;
  gap: number;
}

/** a recording and its firings, ready to be laid down again at any speed */
export interface Bank {
  x: Float32Array;
  /** whole engine cycles: six firings in a row each */
  cycles: Firing[][];
}

/** cut a recording into engine cycles; `runs`: the times (s) of firings, row by unbroken row */
export function bankOf(x: Float32Array, sr: number, runs: number[][]): Bank {
  const cycles: Firing[][] = [];
  for (const run of runs) {
    const f: Firing[] = run.slice(0, -1).map((t, i) => ({ at: t * sr, gap: (run[i + 1] - t) * sr }));
    // a cycle may start at any firing; its neighbours' sound (one gap either side) must be in the recording
    for (let i = 0; i + FIRINGS_PER_CYCLE <= f.length; i++) {
      const c = f.slice(i, i + FIRINGS_PER_CYCLE);
      const last = c[c.length - 1];
      if (c[0].at - c[0].gap >= 0 && last.at + last.gap < x.length) cycles.push(c);
    }
  }
  return { x, cycles };
}

/**
 * A seamless loop of the engine turning steadily, `hz` firings a second, `cycles` engine cycles long:
 * cycles picked at random among those recorded nearest that speed, firing by firing under a window from
 * one bang to the next, laid down at the new spacing round a circle. Their own pitch moves only a little
 * (hotter gas, stiffer mounts), not with the revs.
 */
export function engineLoop(bank: Bank, srcSr: number, sr: number, hz: number, cycles: number, rand: Rand): Pcm {
  const spacing = Math.round((cycles * FIRINGS_PER_CYCLE * sr) / hz) / (cycles * FIRINGS_PER_CYCLE);
  const n = Math.round(spacing * cycles * FIRINGS_PER_CYCLE);
  const out = new Float32Array(n);
  const off = (c: Firing[]) => Math.abs(Math.log(srcSr / c[2].gap / hz));
  const near = [...bank.cycles].sort((a, b) => off(a) - off(b)).slice(0, 90);
  const { x } = bank;
  let last = -1;
  for (let k = 0; k < cycles; k++) {
    let pick = Math.floor(rand() * near.length);
    if (pick === last) pick = (pick + 1) % near.length;
    last = pick;
    near[pick].forEach(({ at, gap }, j) => {
      const step = srcSr / sr;
      const faster = gap / step / spacing;
      const rate = step * Math.max(0.88, Math.min(1.3, faster ** 0.25));
      const half = gap / rate;
      const centre = (k * FIRINGS_PER_CYCLE + j) * spacing;
      for (let i = Math.ceil(centre - half); i < centre + half; i++) {
        const d = i - centre;
        const s = at + d * rate;
        const i0 = Math.floor(s);
        if (i0 < 0 || i0 + 1 >= x.length) continue;
        const v = x[i0] + (x[i0 + 1] - x[i0]) * (s - i0);
        out[((i % n) + n) % n] += v * (0.5 + 0.5 * Math.cos((Math.PI * d) / half));
      }
    });
  }
  return level(out, -18);
}

/** how much of each loop plays at this speed: the two either side of it, at equal power */
export function blend(points: readonly number[], rpm: number): number[] {
  const w = points.map(() => 0);
  if (rpm <= points[0]) w[0] = 1;
  else if (rpm >= points[points.length - 1]) w[w.length - 1] = 1;
  else {
    const i = points.findIndex((p) => p > rpm) - 1;
    const k = Math.log(rpm / points[i]) / Math.log(points[i + 1] / points[i]);
    w[i] = Math.cos((k * Math.PI) / 2);
    w[i + 1] = Math.sin((k * Math.PI) / 2);
  }
  return w;
}

// ───────────────────────────── the siren and the horn ─────────────────────────────

export type SirenTone = 'wail' | 'yelp';

/**
 * One sweep of an electronic siren (Hz, sampled at `sr`), as measured from a recording made on board: a
 * capacitor charging toward 2430 Hz and let go at 1720, then running down. The wail takes 4.6 s; the
 * yelp is the same sweep 3.1 times a second, with a little less reach.
 */
export function sirenSweep(tone: SirenTone, sr: number): Pcm {
  const LOW = tone === 'wail' ? 715 : 740;
  const HIGH = tone === 'wail' ? 1720 : 1620;
  const CHARGE = 2430;
  const rise = Math.log((CHARGE - LOW) / (CHARGE - HIGH));
  const fall = Math.log(HIGH / LOW);
  // seconds up and down
  const [up, down] = tone === 'wail' ? [1.9, 2.7] : [0.135, 0.187];
  const n = Math.round((up + down) * sr);
  return Float32Array.from({ length: n }, (_, i) => {
    const t = i / sr;
    return t < up ? CHARGE - (CHARGE - LOW) * Math.exp((-rise * t) / up) : HIGH * Math.exp((-fall * (t - up)) / down);
  });
}

/** the siren's speaker: level of each harmonic, close by (a recording at a distance keeps only the first) */
export const SIREN_HARMONICS = [1, 0.1, 0.2, 0.05, 0.09, 0.03, 0.05, 0.02, 0.02];
/** a car horn's, measured (dB from the strongest) */
export const HORN_HARMONICS = [-5, 0, -4, -7, -4, -15, -8, -27, -14, -26, -31, -28, -28, -30, -30].map((d) => 10 ** (d / 20));
/** its two notes (Hz): a truck's pair, a third apart */
export const HORN_NOTES = [415, 503];
