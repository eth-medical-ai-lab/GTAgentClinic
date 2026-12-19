/**
 * The driver's body getting into the ambulance, at its wheel, and getting out again (joyride.ts runs the
 * clock; this poses the avatar on top of its standing or sitting clip, in the van's own frame: x to the
 * van's left, y up, z ahead).
 *
 *   in    left hand on the handle, the door pulled open past you; a step along the van, left foot up on
 *         the running board, a hand on the wheel and one on the seat back; head down under the door
 *         frame, right foot into the footwell, down into the seat, left foot in; lean out for the door,
 *         pull it shut, turn the key, both hands on the wheel
 *   at    both hands on the rim: they turn with it and take a new hold when it turns further than an arm
 *   out   push the door, left foot onto the running board, head down and out, right foot to the ground,
 *         then the left; step clear of the door and pull it shut behind you
 *
 * Everything is keyed: the hips, the trunk's tilt, each foot and where each hand holds on. Between keys
 * things ease without overshooting, so a planted foot stays planted. A hand that holds the door or the
 * wheel is placed on it where it is that frame.
 */
import * as THREE from 'three';
import type { AvatarCharacter } from './avatars';
import { handQuat, reachArm, type HandSide, type PlayerHands } from './hands';
import { AMB_DOOR_HINGE, AMB_FLOOR, AMB_HANDLE, AMB_SEAT, AMB_STEP, AMB_WHEEL } from './vehicles';

/** how far the driver's door opens (rad): still within reach from the seat */
export const DOOR_OPEN = 0.95;
/** where you stand to open the door, and where you end up beside the van (van frame; yaw in degrees from its heading) */
export const STAND_IN = { x: 1.56, z: 1.17, yaw: -62 };
export const STAND_OUT = { x: 2.05, z: 1.4, yaw: 90 };
/** how long getting in and out take (s); the key turns at KEY_TURN, and from FREE on you can already walk off */
export const BOARD = 2.95;
export const ALIGHT = 2.45;
export const KEY_TURN = 2.5;
export const FREE = 1.95;

/** [time, value, value, …], in time order */
type Keys = number[][];
type Grip = 'handle' | 'armrest' | 'sill' | 'edge' | 'seatback' | 'key' | 'rim';
/** a hand on something: there from `on` to `off` (s) */
interface Hold {
  grip: Grip;
  on: number;
  off: number;
}
/** when the clip's own pose gives way to the keys, or takes over again: [from, to] (s) */
type Span = [number, number];

interface Script {
  /** hips (m), body yaw (deg), trunk tilt toward +x and +z (rad), chest turned further than the hips (deg) */
  body: Keys;
  /** sole under the ankle (m), foot yaw (deg), heel lifted (deg) */
  foot: Record<HandSide, Keys>;
  hands: Record<HandSide, Hold[]>;
  /** where the face is turned (deg from the van's heading, + = left; pitch + = up) */
  look: Keys;
  /** the door, 0 shut … 1 open */
  door: Keys;
  /** standing on the ground here, as the clip has it, before or after the keys */
  stand: { x: number; z: number; yaw: number };
  bodyMix: Span;
  footMix: Record<HandSide, Span>;
  /** the first hand out starts this long before it has hold; a hand let go for good is back at the side after this long */
  reach: number;
}

const SEATED = { x: AMB_SEAT.x, y: AMB_SEAT.y + 0.1, z: 1.755, tilt: -0.14 };
/** your eyes at the wheel: held still there (the sitting clip sways, and the cab would sway round you) */
const SEATED_EYE = new THREE.Vector3(AMB_SEAT.x, 1.75, 1.71);
const SIT = [SEATED.x, SEATED.y, SEATED.z, 0, 0, SEATED.tilt, 0];
const PEDAL = [0.35, AMB_FLOOR.y, 2.22, -6, 0];
const REST = [0.62, AMB_FLOOR.y, 2.2, 8, 0];

/** getting in; g: the ground where you stand, h: your hips' height standing */
function boarding(g: number, h: number): Script {
  const step = AMB_STEP.y;
  const floor = AMB_FLOOR.y;
  return {
    stand: STAND_IN,
    body: [
      [0, 1.56, g + h, 1.17, -62, 0, 0, 0],
      [0.38, 1.5, g + h - 0.02, 1.22, -60, -0.12, 0.05, 0],
      [0.8, 1.6, g + h - 0.02, 1.15, -58, 0.05, -0.02, 14],
      [1.1, 1.44, g + h - 0.03, 1.5, -48, -0.08, 0.04, 0],
      [1.36, 1.29, g + h + 0.01, 1.74, -56, -0.3, 0.04, 0],
      [1.62, 1.04, 1.16, 1.84, -50, -0.72, 0.02, 0],
      [1.86, 0.74, 1.13, 1.82, -26, -0.5, 0.02, 0],
      [2.08, 0.5, SEATED.y + 0.01, 1.77, -6, 0.08, 0.02, 0],
      [2.32, 0.56, SEATED.y + 0.005, 1.775, 4, 0.56, 0.12, -8],
      [2.44, 0.55, SEATED.y + 0.005, 1.775, 4, 0.5, 0.1, -6],
      [2.7, 0.47, SEATED.y, 1.755, 2, 0.06, -0.08, 2],
      [2.95, ...SIT],
    ],
    foot: {
      R: [
        [0.76, 1.48, g, 1.05, -70, 0],
        [0.94, 1.45, g + 0.11, 1.32, -55, 18],
        [1.1, 1.4, g, 1.6, -48, 0],
        [1.38, 1.4, g, 1.6, -48, 6],
        [1.48, 1.3, 0.34, 1.58, -45, 30],
        [1.62, 0.94, 0.8, 1.74, -35, 12],
        [1.74, 0.66, 0.84, 2.04, -20, 0],
        [1.92, ...PEDAL],
      ],
      L: [
        [1.04, 1.56, g, 1.3, -55, 0],
        [1.16, 1.4, g + 0.3, 1.6, -60, 22],
        [1.34, 1.07, step, 1.92, -62, 0],
        [1.94, 1.07, step, 1.92, -62, 0],
        [2.08, 1.04, 0.74, 2.0, -30, 16],
        [2.2, 0.84, 0.8, 2.12, 0, 6],
        [2.36, ...REST],
      ],
    },
    hands: {
      L: [
        { grip: 'handle', on: 0.36, off: 0.86 },
        { grip: 'rim', on: 1.3, off: 2.0 },
        { grip: 'armrest', on: 2.28, off: 2.74 },
        { grip: 'rim', on: 2.93, off: Infinity },
      ],
      R: [
        { grip: 'seatback', on: 1.5, off: 1.86 },
        { grip: 'key', on: 2.26, off: 2.64 },
        { grip: 'rim', on: 2.86, off: Infinity },
      ],
    },
    look: [
      [0, -62, -22],
      [0.4, -50, -26],
      [0.85, -42, -20],
      [1.3, -58, -24],
      [1.7, -50, -18],
      [2.02, 4, -8],
      [2.3, 44, -18],
      [2.62, 16, -16],
      [2.95, 0, -8],
    ],
    door: [[0.42, 0], [0.86, 0.76], [1.14, 1], [2.32, 1], [2.72, 0]],
    bodyMix: [0.1, 0.4],
    footMix: { R: [0.76, 1.0], L: [1.04, 1.24] },
    reach: 0.34,
  };
}

/** getting out; the same arguments, where you step down */
function alighting(g: number, h: number): Script {
  const step = AMB_STEP.y;
  return {
    stand: STAND_OUT,
    body: [
      [0, ...SIT],
      [0.32, 0.48, SEATED.y, 1.76, 8, 0.2, -0.02, 16],
      [0.62, 0.56, SEATED.y + 0.01, 1.77, 30, 0.34, 0.04, 10],
      [0.9, 0.82, 1.08, 1.78, 62, 0.56, 0, 0],
      [1.16, 1.14, 1.06, 1.74, 80, 0.5, 0, 0],
      [1.42, 1.42, g + h - 0.08, 1.66, 86, 0.2, 0, 0],
      // turned to the door to push it shut, then away from it
      [1.72, 1.72, g + h - 0.04, 1.53, 72, 0.06, 0, -12],
      [2.0, 1.94, g + h - 0.02, 1.43, 56, 0.08, 0, -26],
      [2.16, 1.99, g + h - 0.01, 1.42, 62, 0.05, 0, -20],
      [2.45, STAND_OUT.x, g + h, STAND_OUT.z, 90, 0, 0, 0],
    ],
    foot: {
      L: [
        [0.42, ...REST],
        [0.56, 0.82, 0.84, 2.04, 35, 4],
        [0.7, 1.0, 0.66, 1.84, 62, 8],
        [0.8, 1.02, step, 1.78, 70, 0],
        [1.34, 1.02, step, 1.78, 70, 10],
        [1.5, 1.36, g + 0.26, 1.62, 82, 22],
        [1.68, 1.72, g, 1.42, 88, 0],
        [1.98, 1.72, g, 1.42, 88, 8],
        [2.12, 1.9, g + 0.06, 1.34, 90, 14],
        [2.24, 2.05, g, 1.31, 90, 0],
      ],
      R: [
        [0.78, ...PEDAL],
        [0.92, 0.6, 0.84, 2.16, 45, 4],
        [1.06, 0.94, 0.8, 2.08, 76, 0],
        [1.2, 1.26, g + 0.34, 1.96, 84, -8],
        [1.36, 1.44, g, 1.86, 88, 0],
        [1.66, 1.44, g, 1.86, 88, 10],
        [1.82, 1.78, g + 0.1, 1.68, 90, 18],
        [1.98, 2.06, g, 1.5, 90, 0],
      ],
    },
    hands: {
      L: [
        { grip: 'rim', on: -1, off: 0.02 },
        { grip: 'armrest', on: 0.26, off: 0.6 },
      ],
      R: [
        { grip: 'rim', on: -1, off: 0.86 },
        { grip: 'sill', on: 1.1, off: 1.46 },
        { grip: 'edge', on: 1.76, off: 2.0 },
      ],
    },
    look: [
      [0, 0, -8],
      [0.28, 44, -18],
      [0.7, 70, -24],
      [1.1, 86, -32],
      [1.42, 80, -24],
      [1.78, 36, -24],
      [2.08, 30, -20],
      [2.45, 78, -5],
    ],
    door: [[0.28, 0], [0.62, 0.72], [0.9, 1], [1.8, 1], [2.04, 0.5], [2.28, 0]],
    bodyMix: [1.75, 2.3],
    footMix: { R: [1.8, 1.98], L: [2.06, 2.24] },
    reach: 0.3,
  };
}

// ───────────────────────────── a hand's hold on things ─────────────────────────────

/** a hold in the van's frame: the spot in the palm, where the fingers and thumb point, how far they close */
interface Hold3 {
  at: THREE.Vector3;
  fingers: THREE.Vector3;
  thumb: THREE.Vector3;
  flex: number;
}
/** holds on the door, as it is when shut (they swing with it): [spot, fingers, thumb, flex] */
const ON_DOOR: Partial<Record<Grip, [number[], number[], number[], number]>> = {
  handle: [[AMB_HANDLE.x, AMB_HANDLE.y, AMB_HANDLE.z], [-0.85, 0.1, 0.45], [-0.45, 0.25, -0.85], 1.25],
  armrest: [[0.87, 1.145, 2.08], [0.9, -0.3, 0.25], [-0.2, 0.2, 1], 0.9],
  sill: [[0.9, 1.145, 1.88], [0.75, -0.45, -0.45], [-0.3, 0.3, -0.9], 0.8],
  edge: [[0.985, 1.3, 1.33], [1, 0, 0.15], [0, -0.55, -0.8], 0.9],
};
/** holds on the cab itself */
const ON_CAB: Partial<Record<Grip, [number[], number[], number[], number]>> = {
  seatback: [[0.7, 1.44, 1.53], [-0.85, 0.05, -0.2], [0.1, 0.9, 0.35], 0.7],
  key: [[0.37, 1.27, 2.1], [0.35, 0.1, 0.9], [0.1, 1, -0.1], 1.1],
};

/** a point or direction of the shut door, with the door open by `angle` (rad) */
function swing(v: THREE.Vector3, angle: number, point: boolean): THREE.Vector3 {
  const hx = point ? AMB_DOOR_HINGE.x : 0;
  const hz = point ? AMB_DOOR_HINGE.z : 0;
  const x = v.x - hx;
  const z = v.z - hz;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return v.set(hx + x * c - z * s, v.y, hz + x * s + z * c);
}

/** the rim at angle a (rad: 0 = the driver's left, + = up), in the van's frame; `lift` metres off it toward the driver */
function rimHold(side: HandSide, a: number, lift: number): Hold3 {
  const ct = Math.cos(AMB_WHEEL.tilt);
  const st = Math.sin(AMB_WHEEL.tilt);
  // the wheel's plane: x across, up along its slope, and its axis (into the dash)
  const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y * ct - z * st, y * st + z * ct);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const up = side === 'L' ? 1 : -1;
  return {
    at: dir(c * AMB_WHEEL.r, s * AMB_WHEEL.r, -lift).add(new THREE.Vector3(AMB_WHEEL.x, AMB_WHEEL.y, AMB_WHEEL.z)),
    // over the rim from outside, round it to the front (near the top: forward over it, the wrist
    // straight, not hanging down its far side); the thumb up along it
    fingers: dir(-c * 0.55, s < 0.4 ? -s * 0.55 : s - 0.62, 0.84),
    thumb: dir(-s * up, c * up, 0),
    flex: lift > 0.005 ? 0.5 : 1.15,
  };
}

/** where each hand holds the wheel when it is straight (deg), and how far it goes round with it before taking a new hold */
const RIM_AT: Record<HandSide, number> = { L: 24, R: 156 };
const RIM_SPAN = 0.85;
const RIM_TIME = 0.26;

/** a hand on the wheel: its spot on the rim (wheel frame), and the move to a new one */
interface RimHand {
  a: number;
  from: number;
  t: number;
}

// ───────────────────────────── the body ─────────────────────────────

interface Bones {
  pelvis: THREE.Object3D;
  spine: THREE.Object3D[];
  neck: THREE.Object3D;
  head: THREE.Object3D;
  thigh: Record<HandSide, THREE.Object3D>;
  calf: Record<HandSide, THREE.Object3D>;
  foot: Record<HandSide, THREE.Object3D>;
}

/** where a foot goes: its ankle, the way its toes point, its turn (none: as it hangs) */
interface Sole {
  ankle: THREE.Vector3;
  toes: THREE.Vector3;
  q: THREE.Quaternion | undefined;
}

const UP = new THREE.Vector3(0, 1, 0);
const RAD = Math.PI / 180;
const SIDES: HandSide[] = ['L', 'R'];
/** ankle to the ball of the foot (m): a lifted heel turns about it */
const BALL = 0.15;
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

export class DriverBody {
  /** the first-person eyes in the van's frame */
  readonly eye = SEATED_EYE.clone();
  private eyeOk = false;
  private bones: Bones | null = null;
  private headScale = new THREE.Vector3(1, 1, 1);
  private headless = false;
  /** the clip's own turn of every bone this frame, and whether the bones now carry ours on top */
  private clipTurns: { bone: THREE.Object3D; q: THREE.Quaternion }[] = [];
  private posed = false;
  private hipsUp = 0.9;
  private legLength = 0.8;
  private script: { of: 'in' | 'out'; s: Script } | null = null;
  private rim: Record<HandSide, RimHand> = { L: { a: RIM_AT.L * RAD, from: 0, t: 1 }, R: { a: RIM_AT.R * RAD, from: 0, t: 1 } };
  /** this frame's van: its frame in the world, its heading, the door (rad) and the steering wheel (rad) */
  private van = new THREE.Matrix4();
  private heading = 0;
  private doorAngle = 0;
  private wheel = 0;

  constructor(private d: { avatar(): AvatarCharacter | null; hands: PlayerHands }) {}

  /** the rigged body is in: it can be shown getting in (else it just goes out of sight) */
  get ready(): boolean {
    const av = this.d.avatar();
    return !!av?.ready && !!this.rig(av);
  }

  /** start getting in or out, from or to ground at height g (van frame) */
  begin(of: 'in' | 'out', g: number) {
    this.script = { of, s: of === 'in' ? boarding(g, this.hipsUp) : alighting(g, this.hipsUp) };
    this.eyeOk = of === 'out';
    if (of === 'in') for (const side of SIDES) this.rim[side] = { a: RIM_AT[side] * RAD - this.wheel, from: 0, t: 1 };
  }

  /**
   * Before the avatar's animation update: the bones as the clip left them. The mixer writes a bone only
   * when its value changes, so on one that holds still our turns would add up, frame after frame.
   */
  restore() {
    if (this.posed) for (const c of this.clipTurns) c.bone.quaternion.copy(c.q);
    this.posed = false;
  }

  /** the door (0..1) and the way you look (deg from the van's heading) at t seconds in */
  doorAt(t: number): number {
    return this.script ? sample(this.script.s.door, t)[0] : 0;
  }
  lookAt(t: number): number[] {
    return this.script ? sample(this.script.s.look, t) : [0, -8];
  }
  /** the hips on the ground plan, van frame, and the body's yaw (rad from the heading) at t */
  hipsAt(t: number): { x: number; z: number; yaw: number } {
    if (!this.script) return { x: SEATED.x, z: SEATED.z, yaw: 0 };
    const b = sample(this.script.s.body, t);
    return { x: b[0], z: b[2], yaw: b[3] * RAD };
  }

  /** this frame's van: call before pose() or drive() */
  setVan(van: THREE.Object3D, heading: number, doorAngle: number, wheel: number) {
    this.van.copy(van.matrixWorld);
    this.heading = heading;
    this.doorAngle = doorAngle;
    this.wheel = wheel;
  }

  /** the body t seconds into getting in or out (after the avatar's animation update) */
  pose(dt: number, t: number, first: boolean) {
    const av = this.d.avatar();
    const b = av && this.rig(av);
    if (!av || !b || !this.script) return;
    const { of, s } = this.script;
    // the weight of the keys against the clip standing on the ground
    const keyed = ([a, z]: Span) => (of === 'in' ? ease((t - a) / (z - a)) : 1 - ease((t - a) / (z - a)));
    av.setPosture(of === 'in' ? (t > 1.6 ? 'sit' : 'stand') : t > 0.55 ? 'stand' : 'sit');
    this.place(av, b, s, sample(s.body, t), keyed(s.bodyMix), { L: sample(s.foot.L, t), R: sample(s.foot.R, t) }, { L: keyed(s.footMix.L), R: keyed(s.footMix.R) }, sample(s.look, t));
    for (const side of SIDES) {
      const h = this.handAt(side, s.hands[side], t, s.reach);
      if (h) this.hand(side, h.hold, h.w);
    }
    this.finish(av, first);
    this.eyesOfHead(dt);
  }

  /** the body at the wheel */
  drive(dt: number, first: boolean, throttle: number) {
    const av = this.d.avatar();
    const b = av && this.rig(av);
    if (!av || !b) return;
    av.setPosture('sit');
    const pedal = [PEDAL[0], PEDAL[1], PEDAL[2], PEDAL[3], PEDAL[4] + throttle * 5];
    this.place(av, b, null, SIT, 1, { L: REST, R: pedal }, { L: 1, R: 1 }, [0, -4]);
    this.steer(dt);
    for (const side of SIDES) this.hand(side, this.onRim(side), 1);
    this.finish(av, first);
    this.eye.lerp(SEATED_EYE, Math.min(1, dt * 4));
  }

  /** out of the van (or it all ended): the body is the clip's again */
  release() {
    const av = this.d.avatar();
    this.restore();
    this.script = null;
    this.eyeOk = false;
    this.showHead(true);
    if (!av) return;
    av.setPosture('stand');
    av.lifted = false;
  }

  // ───────────────────────────── posing ─────────────────────────────

  /** hips, trunk, legs and head. `keys`, `feetKeys`: 1 = as keyed, 0 = as the clip stands on the ground */
  private place(av: AvatarCharacter, b: Bones, s: Script | null, body: number[], keys: number, feet: Record<HandSide, number[]>, feetKeys: Record<HandSide, number>, look: number[]) {
    const [x, y, z, yaw, tiltX, tiltZ, twist] = body;
    const root = av.root;
    for (const c of this.clipTurns) c.q.copy(c.bone.quaternion);
    this.posed = true;
    // where the clip has the hips and feet, standing at the script's spot on the ground
    const clip = s && (keys < 1 || feetKeys.L < 1 || feetKeys.R < 1) ? this.clipPose(av, b, s) : null;
    root.rotation.y = this.heading + yaw * RAD;
    root.updateMatrixWorld(true);
    this.straighten(b, keys);
    // the trunk tips over (the hips take part of it, the spine the rest), and the chest turns
    const tilt = Math.hypot(tiltX, tiltZ) * keys;
    const axis = this.dir(tiltZ, 0, -tiltX, _v1).normalize().clone();
    turn(b.pelvis, axis, tilt * 0.45);
    for (const bone of b.spine) {
      turn(bone, axis, (tilt * 0.55) / b.spine.length);
      turn(bone, UP, (twist * RAD * keys) / b.spine.length);
    }
    const hips = this.point(x, y, z, new THREE.Vector3());
    if (clip) hips.lerpVectors(clip.hips, hips, keys);
    root.position.add(hips.sub(b.pelvis.getWorldPosition(_v1)));
    root.updateMatrixWorld(true);
    const fwd = this.dir(Math.sin(yaw * RAD), 0, Math.cos(yaw * RAD), new THREE.Vector3());
    const soles = { L: this.sole(av, 'L', feet.L, clip?.foot.L ?? null, feetKeys.L), R: this.sole(av, 'R', feet.R, clip?.foot.R ?? null, feetKeys.R) };
    // in a stride the hips sink until both legs reach: a foot put down is down
    root.position.y -= Math.max(...SIDES.map((side) => this.short(b.thigh[side], soles[side].ankle)));
    root.updateMatrixWorld(true);
    for (const side of SIDES) this.leg(b, side, soles[side], fwd);
    this.face(b, look[0], look[1], keys * 0.9);
    av.lifted = keys > 0.5 && y > 1;
  }

  /** the clips shift their weight as people who wait do, up to 12 cm aside: here only a trace of it, the head over the hips */
  private straighten(b: Bones, keys: number) {
    const now = b.head.getWorldPosition(_v1).sub(b.pelvis.getWorldPosition(_v2)).normalize();
    const turned = _q1.setFromUnitVectors(now, UP);
    turnBy(b.pelvis, _q2.identity().slerp(turned, 0.85 * keys));
  }

  private clipPose(av: AvatarCharacter, b: Bones, s: Script): { hips: THREE.Vector3; foot: Record<HandSide, { at: THREE.Vector3; q: THREE.Quaternion }> } {
    const root = av.root;
    const at = this.point(s.stand.x, 0, s.stand.z, _v1);
    root.position.x = at.x;
    root.position.z = at.z;
    root.rotation.y = this.heading + s.stand.yaw * RAD;
    root.updateMatrixWorld(true);
    const foot = (side: HandSide) => ({ at: b.foot[side].getWorldPosition(new THREE.Vector3()), q: b.foot[side].getWorldQuaternion(new THREE.Quaternion()) });
    return { hips: b.pelvis.getWorldPosition(new THREE.Vector3()), foot: { L: foot('L'), R: foot('R') } };
  }

  /** where a foot's key has the ankle, and the foot's turn: the sole at (x, y, z), turned by yaw, the heel lifted about the ball */
  private sole(av: AvatarCharacter, side: HandSide, key: number[], clip: { at: THREE.Vector3; q: THREE.Quaternion } | null, w: number): Sole {
    const [x, y, z, yaw, heel] = key;
    const flat = av.plantedFeet[side];
    const h = flat?.ankle ?? 0.09;
    const toes = this.dir(Math.sin(yaw * RAD), 0, Math.cos(yaw * RAD), _v2).clone();
    const p = heel * RAD;
    const ankle = this.point(x, y, z, new THREE.Vector3());
    // about the ball: back along the foot and up as the heel comes off
    ankle.addScaledVector(toes, BALL - BALL * Math.cos(p) + h * Math.sin(p)).addScaledVector(UP, h * Math.cos(p) + BALL * Math.sin(p));
    const q = _q1.setFromAxisAngle(_v1.crossVectors(UP, toes), p).multiply(_q2.setFromAxisAngle(UP, this.heading + yaw * RAD)).clone();
    if (flat) q.multiply(flat.rotation);
    if (clip && w < 1) {
      ankle.lerpVectors(clip.at, ankle, w);
      q.copy(clip.q.clone().slerp(q, w));
    }
    return { ankle, toes, q: flat || (clip && w < 0.5) ? q : undefined };
  }

  /** how far a hip is too high for its leg to reach the ankle's spot (m) */
  private short(thigh: THREE.Object3D, ankle: THREE.Vector3): number {
    const hip = thigh.getWorldPosition(_v1);
    const reach = this.legLength * 0.998;
    const drop = reach * reach - (hip.x - ankle.x) ** 2 - (hip.z - ankle.z) ** 2;
    return Math.max(0, hip.y - ankle.y - Math.sqrt(Math.max(0, drop)));
  }

  /** a leg to where its foot goes, the knee ahead and a little out */
  private leg(b: Bones, side: HandSide, { ankle, toes, q }: Sole, fwd: THREE.Vector3) {
    const out = side === 'L' ? 1 : -1;
    const knee = b.thigh[side].getWorldPosition(new THREE.Vector3()).addScaledVector(fwd, 0.7).addScaledVector(toes, 0.6).addScaledVector(UP, 0.35);
    knee.x += fwd.z * 0.1 * out;
    knee.z -= fwd.x * 0.1 * out;
    reachArm({ upper: b.thigh[side], fore: b.calf[side], hand: b.foot[side] }, ankle, knee, 1, q);
  }

  /** the face turned to (yaw, pitch) in the van's frame, level but for a share of the trunk's roll */
  private face(b: Bones, yaw: number, pitch: number, w: number) {
    const p = pitch * RAD;
    const fwd = this.dir(Math.sin(yaw * RAD) * Math.cos(p), Math.sin(p), Math.cos(yaw * RAD) * Math.cos(p), new THREE.Vector3());
    for (const [bone, k] of [[b.neck, 0.45], [b.head, 1]] as const) {
      // Rocketbox heads: X up the head, Y out of the face, Z to the left
      const now = b.head.getWorldQuaternion(new THREE.Quaternion());
      const up = new THREE.Vector3(1, 0, 0).applyQuaternion(now).multiplyScalar(0.35).addScaledVector(UP, 0.65);
      const left = new THREE.Vector3().crossVectors(up, fwd).normalize();
      up.crossVectors(fwd, left);
      const want = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(up, fwd, left));
      const delta = want.multiply(now.invert());
      turnBy(bone, _q1.identity().slerp(delta, k * w));
    }
  }

  // ───────────────────────────── hands ─────────────────────────────

  /** where a hand is at t: on a hold, on its way to the next, or leaving or coming back to the side (w < 1) */
  private handAt(side: HandSide, holds: Hold[], t: number, reach: number): { hold: Hold3; w: number } | null {
    const i = holds.findIndex((h) => t < h.off);
    const prev = holds[(i < 0 ? holds.length : i) - 1];
    const next = i < 0 ? undefined : holds[i];
    if (next && t >= next.on) return { hold: this.grip(side, next.grip), w: 1 };
    if (next && prev) {
      // from one thing to the next: let go, across in a shallow arc toward the body, take hold
      const u = ease((t - prev.off) / (next.on - prev.off));
      const a = this.grip(side, prev.grip);
      const b = this.grip(side, next.grip);
      const gap = a.at.distanceTo(b.at);
      a.at.lerp(b.at, u).y += Math.sin(Math.PI * u) * Math.min(0.1, gap * 0.15);
      a.fingers.lerp(b.fingers, u);
      a.thumb.lerp(b.thumb, u);
      const open = Math.sin(Math.PI * u);
      a.flex = (a.flex + (b.flex - a.flex) * u) * (1 - 0.8 * open);
      return { hold: a, w: 1 };
    }
    if (next) return { hold: this.grip(side, next.grip), w: ease((t - next.on + reach) / reach) };
    if (prev) return { hold: this.grip(side, prev.grip), w: 1 - ease((t - prev.off) / 0.34) };
    return null;
  }

  private grip(side: HandSide, g: Grip): Hold3 {
    if (g === 'rim') return this.onRim(side);
    const [at, fingers, thumb, flex] = (ON_DOOR[g] ?? ON_CAB[g])!;
    const h: Hold3 = { at: new THREE.Vector3().fromArray(at), fingers: new THREE.Vector3().fromArray(fingers), thumb: new THREE.Vector3().fromArray(thumb), flex };
    if (ON_DOOR[g]) {
      swing(h.at, this.doorAngle, true);
      swing(h.fingers, this.doorAngle, false);
      swing(h.thumb, this.doorAngle, false);
    }
    return h;
  }

  /** the palm on a hold (van frame), the elbow down and out */
  private hand(side: HandSide, hold: Hold3, w: number) {
    if (w <= 0.001) return;
    const f = this.dir(hold.fingers.x, hold.fingers.y, hold.fingers.z, new THREE.Vector3()).normalize();
    const th = this.dir(hold.thumb.x, hold.thumb.y, hold.thumb.z, new THREE.Vector3()).normalize();
    const quat = handQuat(side, f, th, new THREE.Quaternion());
    const palm = new THREE.Vector3(0, 1, 0).applyQuaternion(quat);
    const target = this.point(hold.at.x, hold.at.y, hold.at.z, new THREE.Vector3()).addScaledVector(f, -0.088).addScaledVector(palm, -0.03);
    const pole = this.d.hands.shoulder(side, new THREE.Vector3());
    if (!pole) return;
    const av = this.d.avatar()!;
    const yaw = av.root.rotation.y;
    const out = side === 'L' ? 1 : -1;
    pole.y -= 0.5;
    pole.x += Math.cos(yaw) * 0.28 * out - Math.sin(yaw) * 0.12;
    pole.z += -Math.sin(yaw) * 0.28 * out - Math.cos(yaw) * 0.12;
    this.d.hands.pose(side, { target, quat, pole, weight: w }, hold.flex);
  }

  private onRim(side: HandSide): Hold3 {
    const h = this.rim[side];
    const u = ease(h.t);
    const a = h.t < 1 ? h.from + (h.a + this.wheel - h.from) * u : h.a + this.wheel;
    return rimHold(side, a, h.t < 1 ? Math.sin(Math.PI * u) * 0.06 : 0);
  }

  /** the hands go round with the wheel; one that has gone far enough takes a new hold, never both at once */
  private steer(dt: number) {
    for (const side of SIDES) {
      const h = this.rim[side];
      const other = this.rim[side === 'L' ? 'R' : 'L'];
      if (h.t < 1) h.t = Math.min(1, h.t + dt / RIM_TIME);
      const off = h.a + this.wheel - RIM_AT[side] * RAD;
      if (h.t < 1 || other.t < 1 || Math.abs(off) < RIM_SPAN) continue;
      h.from = h.a + this.wheel;
      h.t = 0;
      // back past its usual place, to go round with the wheel again (if it is still turning that way)
      h.a = RIM_AT[side] * RAD - Math.sign(off) * 0.3 - this.wheel;
    }
  }

  // ───────────────────────────── eyes, head, frames ─────────────────────────────

  /** shown, whole in third person, without a head in first (you look out of it) */
  private finish(av: AvatarCharacter, first: boolean) {
    av.root.visible = true;
    this.showHead(!first);
  }

  /** the eyes where the head has them, for next frame's camera */
  private eyesOfHead(dt: number) {
    const p = this.d.hands.facePoint(0.075, 0.1, _v2);
    if (!p) return;
    p.applyMatrix4(_m.copy(this.van).invert());
    this.eye.lerp(p, this.eyeOk ? Math.min(1, dt * 20) : 1);
    this.eyeOk = true;
  }

  private showHead(on: boolean) {
    if (!this.bones || on !== this.headless) return;
    this.headless = !on;
    this.bones.head.scale.copy(this.headScale).multiplyScalar(on ? 1 : 0.001);
    this.bones.head.updateMatrixWorld(true);
  }

  /** a point or a direction of the van's frame in the world */
  private point(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(x, y, z).applyMatrix4(this.van);
  }
  private dir(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const s = Math.sin(this.heading);
    const c = Math.cos(this.heading);
    return out.set(x * c + z * s, y, -x * s + z * c);
  }

  private rig(av: AvatarCharacter): Bones | null {
    if (this.bones) return this.bones;
    const find = (re: RegExp) => {
      let hit: THREE.Object3D | undefined;
      av.root.traverse((o) => {
        if (!hit && (o as THREE.Bone).isBone && re.test(o.name)) hit = o;
      });
      return hit;
    };
    const pair = (n: string) => ({ L: find(new RegExp(`_L_${n}$`)), R: find(new RegExp(`_R_${n}$`)) });
    const b = { pelvis: find(/_Pelvis$/), spine: [/_Spine$/, /_Spine1$/, /_Spine2$/].map(find), neck: find(/_Neck$/), head: find(/_Head$/), thigh: pair('Thigh'), calf: pair('Calf'), foot: pair('Foot') };
    const all = [b.pelvis, ...b.spine, b.neck, b.head, ...[b.thigh, b.calf, b.foot].flatMap((p) => [p.L, p.R])];
    if (!av.ready || all.some((x) => !x)) return null;
    av.root.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.clipTurns.push({ bone: o, q: o.quaternion.clone() });
    });
    this.headScale.copy(b.head!.scale);
    // standing: the hips a straight leg above the ground, the knees a touch soft
    const y = (o?: THREE.Object3D) => o!.getWorldPosition(_v1).y;
    this.legLength = span(b.thigh.L!, b.calf.L!) + span(b.calf.L!, b.foot.L!);
    this.hipsUp = this.legLength + (av.plantedFeet.L?.ankle ?? 0.09) + y(b.pelvis) - (y(b.thigh.L) + y(b.thigh.R)) / 2 - 0.012;
    return (this.bones = b as Bones);
  }
}

const _m = new THREE.Matrix4();

/** from one joint to the next (m) */
function span(a: THREE.Object3D, b: THREE.Object3D): number {
  return a.getWorldPosition(new THREE.Vector3()).distanceTo(b.getWorldPosition(new THREE.Vector3()));
}

/** turn a bone (about its own joint) by a world-space turn */
function turnBy(bone: THREE.Object3D, delta: THREE.Quaternion) {
  if (!bone.parent) return;
  const p = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.premultiply(p.clone().invert().multiply(delta).multiply(p));
  bone.updateMatrixWorld(true);
}

function turn(bone: THREE.Object3D, axis: THREE.Vector3, angle: number) {
  if (Math.abs(angle) > 1e-5) turnBy(bone, _q2.setFromAxisAngle(axis, angle));
}

/**
 * The values at time t: a monotone cubic through the keys (Fritsch–Carlson slopes). It passes through
 * every key without stopping at it, stays flat between two equal ones and never overshoots.
 */
export function sample(keys: Keys, t: number): number[] {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0].slice(1);
  if (t >= keys[n - 1][0]) return keys[n - 1].slice(1);
  let i = 0;
  while (keys[i + 1][0] < t) i++;
  const gap = (k: number) => keys[k + 1][0] - keys[k][0];
  const slope = (k: number, c: number) => {
    if (k === 0 || k === n - 1) return 0;
    const a = (keys[k][c] - keys[k - 1][c]) / gap(k - 1);
    const b = (keys[k + 1][c] - keys[k][c]) / gap(k);
    if (a * b <= 0) return 0;
    const w1 = 2 * gap(k) + gap(k - 1);
    const w2 = gap(k) + 2 * gap(k - 1);
    return (w1 + w2) / (w1 / a + w2 / b);
  };
  const h = gap(i);
  const u = (t - keys[i][0]) / h;
  const out: number[] = [];
  for (let c = 1; c < keys[i].length; c++) {
    const p = keys[i][c];
    const q = keys[i + 1][c];
    const m0 = slope(i, c) * h;
    const m1 = slope(i + 1, c) * h;
    out.push(p + u * (m0 + u * (3 * (q - p) - 2 * m0 - m1 + u * (2 * (p - q) + m0 + m1))));
  }
  return out;
}

/** 0 → 1 smoothly, clamped */
function ease(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}
