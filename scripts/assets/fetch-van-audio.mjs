#!/usr/bin/env node
/**
 * Fetches the recordings behind the ambulance you can drive (client/src/audio/van.ts). Twice a purely
 * synthesized engine was heard as a chainsaw, so its raw material is real: a big diesel six at idle and
 * one pulling away through its gears. Only CC0 sources, all from Freesound:
 *
 *   idle, start   "Ram 5.9 cummins-startup-idle" (Therancher01): the starter, the catch, the idle
 *   pull          "Diesel bus pulling away" (pnwheeler): the same kind of engine under load, 900-1900 rpm
 *   skid          "Chrysler LHS tire squeal 03" (audible-edge)
 *   bump, crash   "Car_Door_Hit" (mickyman5000), "Collision" (qubodup)
 *
 *   node scripts/assets/fetch-van-audio.mjs
 *
 * Checks each source's licence on its page and its SHA-1, cuts it with your local ffmpeg, and writes
 * client/public/res/audio/van/ (mono MP3s) with van.json, plus the credits in res/audio/CREDITS.txt.
 * For idle and pull, van.json also holds the time of every single cylinder firing: the game re-spaces
 * those firings to whatever the engine is turning (audio/vanSound.ts). They are found here by following
 * the firing frequency through the recording and then its phase. Needs curl and ffmpeg. The output is
 * committed, so players never run this. Requests carry a generic User-Agent and no personal details.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const audioDir = path.join(root, 'client', 'public', 'res', 'audio');
const out = path.join(audioDir, 'van');
const UA = 'Mozilla/5.0 (compatible; asset-fetch)';
/** the game renders at 24 kHz (audio/engine.ts) */
const SR = 24000;
const CC0 = 'creativecommons.org/publicdomain/zero/1.0';

/** Freesound id, its preview file, the preview's SHA-1, and the credit */
const SOURCES = {
  cummins: { id: 610771, preview: '610/610771_13385150', sha1: '2c183dfdab7806cc651fc188a1b71eb8d4f18aae', credit: 'Ram 5.9 cummins-startup-idle, Therancher01' },
  bus: { id: 831721, preview: '831/831721_15729518', sha1: 'ab7c74dcb8a45bd2e812f52d1916812691d9a650', credit: 'Diesel bus pulling away, pnwheeler' },
  squeal: { id: 71738, preview: '71/71738_995351', sha1: 'f83125cc36c7e3ebc1a8c9c6bff54200d948eb10', credit: 'Chrysler LHS tire squeal 03, audible-edge' },
  door: { id: 340539, preview: '340/340539_4959511', sha1: '8b318a6a66b51251024be04d0de1c81bd0fc6201', credit: 'Car_Door_Hit, mickyman5000' },
  collision: { id: 332058, preview: '332/332058_71257', sha1: 'c16d82786a806077ef60828c729c537f888763a8', credit: 'Collision, qubodup' },
};

/**
 * The cuts: source, the pieces [from, to] (s) joined in a row, filters, and for an engine the range its
 * firing frequency lies in (Hz). `even`: the loudness and brightness levelled along it (the bus drives
 * away; firings from different moments laid side by side would flutter like an outboard). `catch`:
 * seconds into the start at which it fires.
 */
const CUTS = {
  idle: { src: 'cummins', parts: [[9, 18]], af: 'highpass=f=25', firing: [28, 50] },
  pull: { src: 'bus', parts: [[3.3, 6.85], [8.25, 10.9]], af: 'highpass=f=28', firing: [30, 115], even: true },
  start: { src: 'cummins', parts: [[3.12, 4.75]], af: 'highpass=f=30', fade: [0.01, 0.35], catch: 0.73 },
  skid: { src: 'squeal', parts: [[8.3, 9.4]], af: 'highpass=f=600,highpass=f=600', fade: [0.005, 0.005] },
  bump: { src: 'door', parts: [[0, 0.44]], af: 'highpass=f=40', fade: [0.001, 0.15] },
  crash: { src: 'collision', parts: [[0, 0.9]], af: 'highpass=f=40', fade: [0.001, 0.35] },
};

const curl = (url, dest) => execFileSync('curl', ['-sSfL', '--max-time', '120', '--retry', '3', '--retry-delay', '3', '--proto', '=https', '-A', UA, '-o', dest, url]);
const sha1 = (f) => createHash('sha1').update(readFileSync(f)).digest('hex');
/** a file (or a piece of it) as mono float samples at SR */
function decode(file, [from, to], af) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(from), '-t', String(to - from), '-i', file, '-af', `aformat=channel_layouts=mono,${af}`, '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
  return new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
}

// ───────────────────────────── where every cylinder fires ─────────────────────────────

/** magnitude at `f` (Hz) of a windowed piece (Goertzel would do; a plain DFT bin is clear enough) */
function bin(x, from, win, f) {
  let re = 0;
  let im = 0;
  const w = (2 * Math.PI * f) / SR;
  for (let i = 0; i < win.length; i++) {
    const v = (x[from + i] ?? 0) * win[i];
    re += v * Math.cos(w * i);
    im -= v * Math.sin(w * i);
  }
  return Math.hypot(re, im);
}

const hann = (n) => Float64Array.from({ length: n }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n));

/** the firing frequency every 20 ms: the smoothest path through the sum of its first harmonics (Viterbi) */
function followFiring(x, [lo, hi]) {
  const hop = Math.round(SR * 0.02);
  const win = hann(Math.round(SR * 0.2));
  const N = 160;
  const freqs = Array.from({ length: N }, (_, i) => lo * (hi / lo) ** (i / (N - 1)));
  const T = Math.floor(x.length / hop);
  const score = [];
  for (let t = 0; t < T; t++) {
    const from = t * hop - (win.length >> 1);
    const row = freqs.map((f) => [1, 2, 3, 4].reduce((s, h) => s + [0, 1, 1, 0.6, 0.5][h] * Math.log(bin(x, from, win, f * h) + 1e-3), 0));
    score.push(row);
  }
  const REACH = 5;
  let cost = score[0].slice();
  const back = [];
  for (let t = 1; t < T; t++) {
    const next = [];
    const from = [];
    for (let i = 0; i < N; i++) {
      let best = -Infinity;
      let arg = i;
      for (let d = -REACH; d <= REACH; d++) {
        const j = i + d;
        if (j < 0 || j >= N) continue;
        const c = cost[j] - 0.35 * Math.abs(d);
        if (c > best) [best, arg] = [c, j];
      }
      next.push(best + score[t][i]);
      from.push(arg);
    }
    cost = next;
    back.push(from);
  }
  const path = [cost.indexOf(Math.max(...cost))];
  for (let t = T - 2; t >= 0; t--) path.unshift(back[t][path[0]]);
  return { hop, f: path.map((i) => freqs[i]) };
}

/**
 * The firings (s): integrate the frequency to a phase, correct it by the phase the recording's own
 * firing tone has against it, and put each mark where the clatter (500–4000 Hz) peaks.
 */
function firings(x, range) {
  const { hop, f } = followFiring(x, range);
  const n = x.length;
  const phase = new Float64Array(n);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const u = Math.min(f.length - 1, i / hop);
    const k = Math.min(f.length - 2, Math.floor(u));
    p += (f[k] + (f[k + 1] - f[k]) * (u - k)) / SR;
    phase[i] = p;
  }
  // what is left of the first harmonic's phase, over 120 ms
  const half = Math.round(SR * 0.06);
  const cr = new Float64Array(n + 1);
  const ci = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const a = 2 * Math.PI * phase[i];
    cr[i + 1] = cr[i] + x[i] * Math.cos(a);
    ci[i + 1] = ci[i] - x[i] * Math.sin(a);
  }
  let last = 0;
  let turns = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - half);
    const b = Math.min(n, i + half);
    const r = Math.atan2(ci[b] - ci[a], cr[b] - cr[a]) / (2 * Math.PI);
    if (i > 0) turns -= Math.round(r + turns - last);
    last = r + turns;
    phase[i] += last;
  }
  // the clatter's level against the phase: marks sit on its peak
  const env = new Float64Array(64);
  let hp = 0;
  let px = 0;
  let lp = 0;
  for (let i = 0; i < n; i++) {
    hp = 0.88 * (hp + x[i] - px);
    px = x[i];
    lp += 0.55 * (hp - lp);
    env[Math.floor((((phase[i] % 1) + 1) % 1) * 64)] += lp * lp;
  }
  const smooth = env.map((_, i) => [-3, -2, -1, 0, 1, 2, 3].reduce((s, d) => s + env[(i + d + 64) % 64], 0));
  const at = (smooth.indexOf(Math.max(...smooth)) + 0.5) / 64;
  const marks = [];
  for (let i = 1; i < n; i++) if (Math.floor(phase[i] - at) > Math.floor(phase[i - 1] - at)) marks.push(+(i / SR).toFixed(5));
  return { runs: steadyRuns(marks), depth: Math.max(...smooth) / Math.min(...smooth) };
}

/** cut the row of marks where one is off its neighbours' rhythm (a slip of the tracking); short bits go */
function steadyRuns(marks) {
  const gaps = marks.slice(1).map((t, i) => t - marks[i]);
  const runs = [[marks[0]]];
  gaps.forEach((g, i) => {
    const near = gaps.slice(Math.max(0, i - 4), i + 5).sort((a, b) => a - b);
    const usual = near[near.length >> 1];
    if (Math.abs(g / usual - 1) > 0.12) runs.push([]);
    runs[runs.length - 1].push(marks[i + 1]);
  });
  return runs.filter((r) => r.length >= 8);
}

// ───────────────────────────── levelling ─────────────────────────────

/** a one-pole low-pass run forward and back (no phase shift), twice */
function lowpass(x, hz) {
  const k = 1 - Math.exp((-2 * Math.PI * hz) / SR);
  const y = Float32Array.from(x);
  for (let pass = 0; pass < 2; pass++) {
    let v = y[0];
    for (let i = 0; i < y.length; i++) y[i] = v += k * (y[i] - v);
    v = y[y.length - 1];
    for (let i = y.length - 1; i >= 0; i--) y[i] = v += k * (y[i] - v);
  }
  return y;
}

/** each of five bands held at its own average level (over a third of a second), at most 15 dB either way */
function evened(x) {
  const splits = [140, 420, 1200, 3200].map((hz) => lowpass(x, hz));
  const y = new Float32Array(x.length);
  for (let b = 0; b <= splits.length; b++) {
    const band = x.map((v, i) => (b < splits.length ? splits[b][i] : v) - (b > 0 ? splits[b - 1][i] : 0));
    const power = lowpass(band.map((v) => v * v), 1.6);
    const mean = power.reduce((s, v) => s + v, 0) / power.length;
    for (let i = 0; i < y.length; i++) y[i] += band[i] * Math.max(0.18, Math.min(5.6, Math.sqrt(mean / Math.max(1e-12, power[i]))));
  }
  return y;
}

// ─────────────────────────────

mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(path.join(tmpdir(), 'ac-van-'));
const local = {};
for (const [key, s] of Object.entries(SOURCES)) {
  const page = path.join(tmp, `${key}.html`);
  curl(`https://freesound.org/s/${s.id}/`, page);
  // the sound's own licence link, as its page states it today
  const licences = new Set(readFileSync(page, 'utf8').match(/creativecommons\.org\/[a-z]+\/[a-z0-9.-]+\/[0-9.]+/g) ?? []);
  if (licences.size !== 1 || !licences.has(CC0)) throw new Error(`${s.credit}: unexpected licence (${[...licences].join(', ') || 'none found'}), stopping`);
  local[key] = path.join(tmp, `${key}.mp3`);
  console.log(`↓ ${s.credit}`);
  curl(`https://cdn.freesound.org/previews/${s.preview}-hq.mp3`, local[key]);
  if (sha1(local[key]) !== s.sha1) throw new Error(`${key}: SHA-1 ${sha1(local[key])} does not match ${s.sha1}`);
  await new Promise((r) => setTimeout(r, 2500)); // (be gentle with the site)
}

const manifest = {};
for (const [name, cut] of Object.entries(CUTS)) {
  const pieces = cut.parts.map((p) => decode(local[cut.src], p, cut.af));
  const x = new Float32Array(pieces.reduce((n, q) => n + q.length, 0));
  const info = { file: `${name}.mp3` };
  if (cut.catch) info.catch = cut.catch;
  let o = 0;
  const marks = [];
  for (const q of pieces) {
    x.set(q, o);
    if (cut.firing) {
      const r = firings(q, cut.firing);
      // each piece is a run of its own: a firing's neighbours must be its real neighbours
      marks.push(...r.runs.map((run) => run.map((t) => +(t + o / SR).toFixed(5))));
      const hz = r.runs.flatMap((run) => run.slice(1).map((t, i) => 1 / (t - run[i])));
      console.log(`  ${name}: ${hz.length} firings in ${r.runs.length} run(s), ${Math.min(...hz).toFixed(1)}–${Math.max(...hz).toFixed(1)} Hz, clatter peak ${r.depth.toFixed(2)}× its trough`);
    }
    o += q.length;
  }
  if (marks.length) info.firings = marks;
  if (cut.even) x.set(evened(x)); // (joined, so that both pieces come to one level)
  if (cut.fade) {
    const [a, b] = cut.fade.map((s) => Math.round(s * SR));
    for (let i = 0; i < a; i++) x[i] *= i / a;
    for (let i = 0; i < b; i++) x[x.length - 1 - i] *= i / b;
  }
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  for (let i = 0; i < x.length; i++) x[i] *= 0.85 / peak;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '64k', path.join(out, info.file)], { input: Buffer.from(x.buffer) });
  console.log(`✂ ${info.file}: ${(x.length / SR).toFixed(2)} s`);
  manifest[name] = info;
}
writeFileSync(path.join(out, 'van.json'), JSON.stringify(manifest) + '\n');

// credits: our section of the shared audio CREDITS.txt (other sections are left alone)
const credits = path.join(audioDir, 'CREDITS.txt');
const begin = '── ambulance (res/audio/van) ──';
const end = '── end ambulance ──';
const section = [
  begin,
  'CC0 1.0 recordings from Freesound, cut and normalized by scripts/assets/fetch-van-audio.mjs (SHA-1 and licence checked at fetch time):',
  ...Object.values(SOURCES).map((s) => `  - ${s.credit}, CC0 1.0 — https://freesound.org/s/${s.id}/`),
  `Files: ${Object.values(manifest).map((m) => m.file).join(', ')}`,
  end,
].join('\n');
let text = existsSync(credits) ? readFileSync(credits, 'utf8') : 'Audio credits for client/public/res/audio (see also radio/CREDITS.txt).\n';
const i = text.indexOf(begin);
const j = text.indexOf(end);
text = i >= 0 && j > i ? text.slice(0, i) + section + text.slice(j + end.length) : `${text.trimEnd()}\n\n${section}\n`;
writeFileSync(credits, text);
console.log(`✓ ${Object.keys(CUTS).length} sounds in ${path.relative(root, out)}; credits in ${path.relative(root, credits)} (downloads left in ${tmp})`);
