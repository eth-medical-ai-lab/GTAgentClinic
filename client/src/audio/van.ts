/**
 * What the ambulance sounds like while you drive it (world/joyride.ts): a big diesel six with an
 * automatic, its tyres, its siren and horn. The sounds themselves are made in vanSound.ts.
 *
 *   engine   loops of real recorded firings at fixed revs, two banks: idling (the clatter) and pulling
 *            (the roar). All loops turn off one crank signal, so they stay in step, and the two nearest
 *            the revs play. The pedal opens the roar up; coasting leaves a dull hum. A turbo on top.
 *   key on   the recorded starter cranks, it catches, flares and settles
 *   key off  the revs run down and it is quiet
 *   tyres    a rumble and, from outside, a hiss with the speed; squeal when they slide
 *   siren    wail; yelp while the horn is held. The horn by itself otherwise. A beeper in reverse
 *
 * In the cab (first person) all of it comes through steel and glass; from behind the van you hear it in
 * the open, the siren with its echo off the buildings. Not positional: you are in it or right behind it.
 */
import { dB, rampTo, type Engine } from './engine';
import { mulberry, pink, reverseBeep, seamless } from './synth';
import { Gearbox, HORN_HARMONICS, HORN_NOTES, IDLE, SIREN_HARMONICS, bankOf, blend, engineLoop, firingHz, sirenSweep, type SirenTone } from './vanSound';

export interface VanState {
  /** the spare keys are in your hand: fetch the recordings */
  keys: boolean;
  running: boolean;
  /** m/s, either way */
  speed: number;
  /** the pedal, 0..1: 0 coasting or braking */
  throttle: number;
  reverse: boolean;
  /** you hear it from the driver's seat, not from outside */
  inCab: boolean;
  siren: boolean;
  horn: boolean;
  /** how hard the tyres are sliding, 0..1 */
  slip: number;
}

const BASE = '/res/audio/van/';
const LEVEL = dB(-5);
/** revs the loops are made at, by bank (rpm) */
const IDLE_AT = [750, 960, 1230];
const PULL_AT = [920, 1150, 1430, 1780, 2220, 2800];
/** engine cycles in every loop: the same number, so that loops turning together stay in step */
const CYCLES = 60;
/** what the cab does to a sound from outside it */
const CAB = { engine: { open: 13000, shut: 620, gain: dB(-1) }, siren: { open: 11000, shut: 2100, gain: dB(-9) } };
const SIREN = dB(-21);
const HORN = dB(-11.5);
const BEEP = dB(-31);
const SKID = dB(-7);

interface Manifest {
  idle: { file: string; firings: number[][] };
  pull: { file: string; firings: number[][] };
  start: { file: string; catch: number };
  skid: { file: string };
}

interface Sounds {
  idle: (() => AudioBuffer)[];
  pull: (() => AudioBuffer)[];
  start: AudioBuffer;
  /** seconds into the start at which it fires */
  catchAt: number;
  skid: () => AudioBuffer;
}

interface Graph {
  sources: AudioScheduledSourceNode[];
  crank: ConstantSourceNode;
  idle: GainNode[];
  pull: GainNode[];
  idleMix: GainNode;
  pullMix: GainNode;
  roar: BiquadFilterNode;
  whistle: OscillatorNode;
  whistleGain: GainNode;
  breath: BiquadFilterNode;
  breathGain: GainNode;
  engine: GainNode;
  hood: BiquadFilterNode;
  hood2: BiquadFilterNode;
  hoodGain: GainNode;
  rumble: GainNode;
  hiss: GainNode;
  skid: GainNode;
  skidSrc: AudioBufferSourceNode;
  beep: GainNode;
  horn: GainNode;
  /** siren, horn, beeper and squeal, through the cab's wall or not */
  air: BiquadFilterNode;
  airGain: GainNode;
  echo: GainNode;
  out: GainNode;
}

/** the siren while it is on: its oscillator, driven by the wail's sweep or the yelp's */
interface SirenVoice {
  osc: OscillatorNode;
  sweeps: Record<SirenTone, { src: AudioBufferSourceNode; gate: GainNode }>;
  out: GainNode;
  tone: SirenTone;
}

export class Van {
  private g: Graph | null = null;
  /** the key is on (the last state seen): a graph rebuilt after the tab was hidden does not crank again */
  private on = false;
  private box = new Gearbox();
  private rpm = IDLE;
  private catchAt = 0;
  private spool = 0;
  /** a real engine's revs are never quite still */
  private wander = 0;
  private rand = mulberry(5);
  private sounds: Sounds | null = null;
  private loading: Promise<void> | null = null;
  private siren: SirenVoice | null = null;
  private waves = new Map<readonly number[], PeriodicWave>();

  constructor(private eng: Engine) {}

  /** fetch and cut the recordings (once); the loops are then rendered in idle time */
  load(): Promise<void> {
    this.loading ??= this.fetchSounds().catch((e) => console.warn('[sound] the ambulance has no engine sound:', e));
    return this.loading;
  }

  private async fetchSounds(): Promise<void> {
    const e = this.eng;
    const get = async (file: string) => {
      const r = await fetch(BASE + file);
      if (!r.ok) throw new Error(`${file}: ${r.status}`);
      return r;
    };
    const m = (await (await get('van.json')).json()) as Manifest;
    const decode = async (file: string) => e.ctx.decodeAudioData(await (await get(file)).arrayBuffer());
    const [idle, pull, start, skid] = await Promise.all([m.idle, m.pull, m.start, m.skid].map((s) => decode(s.file)));
    const loops = (name: string, b: AudioBuffer, firings: number[][], at: number[]) => {
      const bank = bankOf(b.getChannelData(0), b.sampleRate, firings);
      return at.map((rpm, i) => e.sound(`van:${name}:${rpm}`, () => engineLoop(bank, b.sampleRate, e.sr, firingHz(rpm), CYCLES, mulberry(7 + i))));
    };
    e.label(start, 'van:start');
    this.sounds = {
      idle: loops('idle', idle, m.idle.firings, IDLE_AT),
      pull: loops('pull', pull, m.pull.firings, PULL_AT),
      start,
      catchAt: m.start.catch,
      skid: e.sound('van:skid', () => {
        // back to our rate, then its ends joined
        const x = skid.getChannelData(0);
        const k = skid.sampleRate / e.sr;
        return seamless(Float32Array.from({ length: Math.floor(x.length / k) }, (_, i) => x[Math.floor(i * k)]), e.sr, 0.3);
      }),
    };
  }

  /** ~30 Hz from the soundscape; null = no van */
  frame(s: VanState | null, dt: number): void {
    if (s?.keys || s?.running) void this.load();
    const running = !!s?.running;
    // (still loading: it starts as soon as it can)
    if (running && !this.g && this.sounds) this.start(this.sounds, !this.on);
    else if (!running && this.g) this.stop(0.9);
    this.on = running && !!this.g;
    const g = this.g;
    if (!g || !s) return;
    const t = this.eng.now;
    const ramp = 0.06;
    this.surroundings(g, s, t, ramp);
    this.warn(g, s, t);
    if (t < this.catchAt) return;

    this.box.step(s.speed, s.throttle, s.reverse, dt);
    this.wander += (this.rand() - 0.5) * 0.004 - this.wander * Math.min(1, dt * 2);
    this.rpm = this.box.rpm * (1 + this.wander);
    const { pull } = this.box;
    const r = this.rpm;
    rampTo(g.crank.offset, firingHz(r), t, ramp);
    const fade = (gains: GainNode[], at: number[]) => blend(at, r).forEach((w, i) => (w || gains[i].gain.value > 0.001) && rampTo(gains[i].gain, w, t, ramp));
    fade(g.idle, IDLE_AT);
    fade(g.pull, PULL_AT);
    // the clatter at the bottom gives way to the roar, sooner when it pulls
    const up = smooth((r - 780) / 620);
    const high = smooth((r - 900) / 1900);
    rampTo(g.idleMix.gain, 0.62 * (1 - 0.9 * up) * (1 - 0.25 * pull), t, ramp);
    rampTo(g.pullMix.gain, up * (0.26 + 0.16 * high) + pull * (0.45 + 0.4 * high) * Math.max(0.5, up), t, ramp);
    rampTo(g.roar.frequency, 520 + 500 * high + 6500 * pull * (0.5 + 0.5 * high), t, ramp);
    // the turbo spools up behind the pedal and sings; the intake and the fan breathe
    const boost = pull * smooth((r - 900) / 1300);
    this.spool += (boost - this.spool) * Math.min(1, dt * (boost > this.spool ? 1.8 : 2.6));
    rampTo(g.whistle.frequency, 2300 + 3600 * this.spool + 0.35 * r, t, ramp);
    rampTo(g.whistleGain.gain, 0.011 * this.spool ** 1.6, t, ramp);
    rampTo(g.breath.frequency, 500 + 0.45 * r, t, ramp);
    rampTo(g.breathGain.gain, 0.05 * high + 0.22 * this.spool, t, ramp);
  }

  /** the road, and whether the cab's walls are between you and the rest */
  private surroundings(g: Graph, s: VanState, t: number, ramp: number): void {
    const roll = Math.min(1.1, s.speed / 20);
    rampTo(g.rumble.gain, (s.inCab ? 0.5 : 0.3) * roll ** 0.9, t, ramp);
    rampTo(g.hiss.gain, (s.inCab ? 0.035 : 0.2) * roll ** 1.5, t, ramp);
    rampTo(g.hood.frequency, s.inCab ? CAB.engine.shut : CAB.engine.open, t, 0.12);
    rampTo(g.hood2.gain, s.inCab ? 5 : 0, t, 0.12);
    rampTo(g.hoodGain.gain, s.inCab ? CAB.engine.gain : 1, t, 0.12);
    rampTo(g.air.frequency, s.inCab ? CAB.siren.shut : CAB.siren.open, t, 0.12);
    rampTo(g.airGain.gain, s.inCab ? CAB.siren.gain : 1, t, 0.12);
    rampTo(g.echo.gain, s.inCab ? 0.25 : 1, t, 0.12);
    const slip = Math.min(1, s.slip);
    rampTo(g.skid.gain, SKID * slip ** 0.8, t, slip > 0.05 ? 0.04 : 0.12);
    rampTo(g.skidSrc.playbackRate, 0.88 + 0.2 * slip, t, 0.1);
  }

  /** siren, horn and beeper */
  private warn(g: Graph, s: VanState, t: number): void {
    if (s.siren && !this.siren) this.siren = this.startSiren(g);
    else if (!s.siren && this.siren) this.stopSiren();
    if (this.siren) this.setTone(this.siren, s.horn ? 'yelp' : 'wail', t);
    rampTo(g.horn.gain, s.horn && !s.siren ? HORN : 0, t, s.horn ? 0.015 : 0.05);
    rampTo(g.beep.gain, s.reverse ? BEEP : 0, t, 0.02);
  }

  /** the debug hook: what is running, and how fast it is turning */
  stats(): { running: boolean; loaded: boolean; rpm: number; gear: number; siren: SirenTone | null } {
    return { running: !!this.g && this.on, loaded: !!this.sounds, rpm: Math.round(this.rpm), gear: this.box.gear, siren: this.siren?.tone ?? null };
  }

  // ───────────────────────────── starting and stopping ─────────────────────────────

  private filter(type: BiquadFilterType, f: number, q = Math.SQRT1_2, gain = 0): BiquadFilterNode {
    const b = this.eng.ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    b.gain.value = gain;
    return b;
  }

  private gain(v: number): GainNode {
    const n = this.eng.ctx.createGain();
    n.gain.value = v;
    return n;
  }

  /** an oscillator's waveform from the level of each harmonic */
  private wave(harmonics: readonly number[]): PeriodicWave {
    let w = this.waves.get(harmonics);
    if (!w) {
      w = this.eng.ctx.createPeriodicWave(new Float32Array(harmonics.length + 1), Float32Array.from([0, ...harmonics]));
      this.waves.set(harmonics, w);
    }
    return w;
  }

  private start(snd: Sounds, crank: boolean): void {
    const e = this.eng;
    const c = e.ctx;
    const t = e.now;
    e.count(crank ? 'van.start' : 'van.resume');
    const out = this.gain(LEVEL);
    out.connect(e.bus);
    const sources: AudioScheduledSourceNode[] = [];
    const loop = (buf: AudioBuffer, offset = 0) => {
      const s = c.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      s.start(t, offset);
      sources.push(s);
      return s;
    };

    // ── the engine, all loops off one crank: rate = the revs now / the revs it was made at
    const catchAt = crank ? t + snd.catchAt : t;
    this.catchAt = catchAt;
    this.box.reset(crank ? 1080 : this.rpm);
    this.rpm = this.box.rpm;
    const shaft = c.createConstantSource();
    shaft.offset.setValueAtTime(firingHz(crank ? 520 : this.rpm), t);
    if (crank) {
      // it catches and flares (the frame then brings it down to idle)
      shaft.offset.setValueAtTime(firingHz(520), catchAt);
      shaft.offset.linearRampToValueAtTime(firingHz(this.rpm), catchAt + 0.3);
      this.catchAt += 0.3;
    }
    shaft.start(t);
    sources.push(shaft);
    const bank = (bufs: (() => AudioBuffer)[], at: number[], into: AudioNode) => {
      const w = blend(at, this.rpm);
      return bufs.map((b, i) => {
        const s = loop(b());
        s.playbackRate.value = 0;
        shaft.connect(this.gain(1 / firingHz(at[i]))).connect(s.playbackRate);
        const g = this.gain(w[i]);
        s.connect(g).connect(into);
        return g;
      });
    };
    const engine = this.gain(0);
    const idleMix = this.gain(0.62);
    const pullMix = this.gain(0);
    const roar = this.filter('lowpass', 520, 0.5);
    const idle = bank(snd.idle, IDLE_AT, idleMix);
    const pull = bank(snd.pull, PULL_AT, pullMix);
    idleMix.connect(engine);
    pullMix.connect(roar).connect(engine);
    const whistle = c.createOscillator();
    whistle.frequency.value = 2300;
    const whistleGain = this.gain(0);
    whistle.connect(whistleGain).connect(engine);
    whistle.start(t);
    sources.push(whistle);
    const air = e.buffer('van:air', () => seamless(pink(e.sr * 4, mulberry(311)), e.sr));
    const breath = this.filter('bandpass', 800, 0.6);
    const breathGain = this.gain(0);
    loop(air, 0.7).connect(breath).connect(breathGain).connect(engine);
    const hood = this.filter('lowpass', CAB.engine.open, 0.6);
    const hood2 = this.filter('peaking', 105, 0.8);
    const hoodGain = this.gain(1);
    engine.connect(hood).connect(hood2).connect(hoodGain).connect(out);
    if (crank) {
      const s = c.createBufferSource();
      s.buffer = snd.start;
      s.connect(this.gain(0.5)).connect(hood);
      s.start(t);
      e.note(snd.start, e.listener, false);
      engine.gain.setValueAtTime(0, catchAt);
      engine.gain.linearRampToValueAtTime(1, catchAt + 0.55);
    } else rampTo(engine.gain, 1, t, 0.3);

    // ── the road
    const rumble = this.gain(0);
    const hiss = this.gain(0);
    loop(air).connect(this.filter('lowpass', 170)).connect(rumble).connect(out);
    loop(air, 2.1).connect(this.filter('bandpass', 950, 0.7)).connect(hiss).connect(out);

    // ── what comes through the air: siren, horn, beeper, squeal; and back off the buildings
    const through = this.filter('lowpass', CAB.siren.open, 0.6);
    const airGain = this.gain(1);
    through.connect(airGain).connect(out);
    const echo = this.gain(1);
    for (const [sec, level, pan] of [[0.085, 0.2, -0.7], [0.19, 0.13, 0.8], [0.34, 0.08, -0.3]]) {
      const d = c.createDelay(0.5);
      d.delayTime.value = sec;
      const p = c.createStereoPanner();
      p.pan.value = pan;
      airGain.connect(d).connect(this.filter('lowpass', 2600)).connect(this.gain(level)).connect(p).connect(echo);
    }
    echo.connect(out);
    const skidSrc = loop(snd.skid());
    const skid = this.gain(0);
    skidSrc.connect(skid).connect(through);
    const beep = this.gain(0);
    loop(e.buffer('reverse', () => reverseBeep(e.sr))).connect(beep).connect(through);
    const horn = this.gain(0);
    for (const f of HORN_NOTES) {
      const o = c.createOscillator();
      o.setPeriodicWave(this.wave(HORN_HARMONICS));
      o.frequency.value = f;
      o.connect(horn);
      o.start(t);
      sources.push(o);
    }
    horn.connect(through);

    this.g = { sources, crank: shaft, idle, pull, idleMix, pullMix, roar, whistle, whistleGain, breath, breathGain, engine, hood, hood2, hoodGain, rumble, hiss, skid, skidSrc, beep, horn, air: through, airGain, echo, out };
  }

  /** the key off (or the sound off): run down and go quiet, then let the nodes go */
  stop(fade = 0.1): void {
    this.stopSiren();
    const g = this.g;
    if (!g) return;
    this.g = null;
    const t = this.eng.now;
    rampTo(g.crank.offset, firingHz(260), t, fade);
    g.engine.gain.cancelScheduledValues(t);
    g.engine.gain.setValueAtTime(g.engine.gain.value, t);
    g.engine.gain.linearRampToValueAtTime(g.engine.gain.value * 0.55, t + fade * 0.6);
    g.engine.gain.linearRampToValueAtTime(0, t + fade);
    for (const p of [g.rumble, g.hiss, g.skid, g.beep, g.horn]) rampTo(p.gain, 0, t, Math.min(fade, 0.15));
    // (a moment longer than the engine: the siren's last echo)
    const end = t + fade + 0.5;
    for (const s of g.sources) s.stop(end);
    g.crank.onended = () => g.out.disconnect();
    this.spool = 0;
    this.rpm = IDLE;
  }

  // ───────────────────────────── the siren ─────────────────────────────

  private startSiren(g: Graph): SirenVoice {
    const e = this.eng;
    const c = e.ctx;
    const t = e.now;
    e.count('van.siren');
    const osc = c.createOscillator();
    osc.setPeriodicWave(this.wave(SIREN_HARMONICS));
    // switched on, it climbs from a growl into the first sweep
    const CLIMB = 0.42;
    osc.frequency.setValueAtTime(260, t);
    osc.frequency.exponentialRampToValueAtTime(715, t + CLIMB);
    osc.frequency.setValueAtTime(0, t + CLIMB);
    const sweep = (tone: SirenTone) => {
      // a control signal, in Hz
      const x = sirenSweep(tone, 8000);
      const b = c.createBuffer(1, x.length, 8000);
      b.copyToChannel(x as Float32Array<ArrayBuffer>, 0);
      const src = c.createBufferSource();
      src.buffer = b;
      src.loop = true;
      const gate = this.gain(tone === 'wail' ? 1 : 0);
      src.connect(gate).connect(osc.frequency);
      src.start(t + CLIMB);
      return { src, gate };
    };
    const sweeps = { wail: sweep('wail'), yelp: sweep('yelp') };
    const out = this.gain(0);
    rampTo(out.gain, SIREN, t, 0.05);
    // a horn speaker: nothing low, loudest where it is meant to be heard
    osc.connect(this.filter('highpass', 520)).connect(this.filter('peaking', 1300, 0.8, 4)).connect(out).connect(g.air);
    osc.start(t);
    return { osc, sweeps, out, tone: 'wail' };
  }

  private setTone(s: SirenVoice, tone: SirenTone, t: number): void {
    if (s.tone === tone) return;
    s.tone = tone;
    for (const k of ['wail', 'yelp'] as const) s.sweeps[k].gate.gain.setValueAtTime(k === tone ? 1 : 0, t);
  }

  private stopSiren(): void {
    const s = this.siren;
    if (!s) return;
    this.siren = null;
    const t = this.eng.now;
    rampTo(s.out.gain, 0, t, 0.06);
    for (const n of [s.osc, s.sweeps.wail.src, s.sweeps.yelp.src]) n.stop(t + 0.1);
    s.osc.onended = () => s.out.disconnect();
  }

  dispose(): void {
    this.stop(0.05);
    this.on = false;
  }
}

/** 0 → 1 smoothly, clamped */
function smooth(k: number): number {
  const x = Math.max(0, Math.min(1, k));
  return x * x * (3 - 2 * x);
}
