/**
 * Joyride: a spare set of ambulance keys is hidden in the hospital, and with them in your hand you can
 * drive the parked ambulance round the lot, out onto the street and round the block (the street, the
 * side roads and the service road behind the ED: exterior.ts ringRoads). Every map with the ambulance
 * and the accessible restroom has it; a watcher (an agent's shift) does not.
 *
 *   the keys     on the ledge behind the toilet in the accessible restroom (east wing). [E] picks them up
 *   [E] on the   driver's door (left side of the cab): with the keys in hand you walk up, open it, climb
 *   cab          into the seat, pull it shut and start the engine; without them it is locked
 *   W / S        throttle / brake, then reverse
 *   A / D        steer (the front wheels: it turns round its rear axle, like a real van)
 *   Shift        floor it
 *   Q            lights and siren, on and off
 *   Space        the horn; with the siren on, it yelps while you hold it
 *   [E]          park, the engine stops, and you climb out by the driver's door (or the other side,
 *                if that one is blocked: then you are simply out), wherever you stopped: you can walk
 *                everywhere the van goes, and it waits for you there
 *
 * The ambulance stops at walls, lamps, signs, cars, tree trunks and the edge of the lot and the road,
 * and scrapes along them when it meets them at an angle. It drives over the planting islands' lawns
 * (rising onto them; walkers are still kept off), through the shrubs, between the trees, and down the
 * curb onto the street. What it sounds like is audio/van.ts's business; it reads `engine` every frame.
 * Client-only and off the record, like the wheelchair: nothing reaches the server or the score. Never
 * randomness.
 */
import * as THREE from 'three';
import type { CameraMode } from '../../../shared/types';
import { roomAt, type LayoutDef } from '../../../shared/layout';
import type { BuiltWorld } from './builder';
import { playSound } from '../audio/soundscape';
import type { VanState } from '../audio/van';
import { lotPlan, ringRoads } from './exterior';
import { EYE, lerpAngle, type PlayerController, type Ride, type TurnedBox } from './controls';
import type { InteractTarget } from './index';
import type { ItemSystem } from './itemSystem';
import { makeItem, type ItemInstance } from './items';
import { AMB_DOOR_HINGE } from './vehicles';
import { ALIGHT, BOARD, DOOR_OPEN, DriverBody, FREE, KEY_TURN, STAND_IN, STAND_OUT } from './cabClimb';
import type { AvatarCharacter } from './avatars';
import type { PlayerHands } from './hands';

export interface JoyrideDeps {
  controller: PlayerController;
  built: BuiltWorld;
  layout: LayoutDef;
  items: ItemSystem;
  cameraMode(): CameraMode;
  hint(text: string, ms?: number): void;
  /** the ground's height outdoors: up on a planting island, down on the street */
  groundAt(x: number, z: number): number;
  /** the storey you are on (0 = ground floor: the lot) */
  viewLevel(): number;
  /** your body (null: not a rigged one), and its arms */
  avatar(): AvatarCharacter | null;
  hands: PlayerHands;
}

/** the item's fixed id, so a save restores the same keys and enabling twice never makes two */
const KEYS_ID = 'joyride-keys';
/** where they hide: the toilet whose duct ledge holds them (local x, ledge top y, local z) */
const HIDE = { propId: 'rra_wc', x: 0.16, y: 1.081, z: 0.085, yaw: 0.4 };
/** wheelbase pivot: the rear axle, in the body frame (vehicles.ts AMB.axleR) */
const AXLE_R = -1.57;
const WHEELBASE = 4.47;
/** the driver's door, body frame (x to the vehicle's left, the US driver's side; z ahead) */
const DOOR = { x: 1.0, z: 1.9 };
const SPEED = { cruise: 12, fast: 20, reverse: 5 };
/** walking up to the door (m/s), and the door shutting by itself once you have let go of it (s) */
const WALK_UP = 1.9;
const DOOR_TIME = 0.35;
/** third person at the wheel: the whole van in view */
const DRIVE_CAM = { pivot: 2.5, boom: 9.5 };
/** sideways pull (m/s²) at which the tyres start to slide, and the span to a full squeal */
const GRIP = { from: 6.2, span: 4.5 };
const VAN_AUDIO = '/res/audio/van/';
/** steering-wheel turns per road-wheel angle (a van's wheel turns a lot more than its tyres) */
const WHEEL_RATIO = 6;

/** parked (on foot), climbing in, at the wheel, climbing out */
type Phase = 'parked' | 'boarding' | 'driving' | 'alighting';

export class Joyride {
  private enabled = false;
  private phase: Phase = 'parked';
  /** seconds into boarding or alighting */
  private clock = 0;
  private holdAt: number | null = null;
  /** on the way to the driver's door: the points still to walk to (world xz) */
  private way: THREE.Vector2[] = [];
  /** the view as you started to climb out (third person comes round to the door from there) */
  private viewFrom = { yaw: 0, pitch: 0 };
  /** you, getting in and out and at the wheel (cabClimb.ts) */
  private body: DriverBody;
  /** the driver's door: how far open (0..1) */
  private door = 0;
  private hinge: THREE.Object3D | null = null;
  private wheel: THREE.Object3D | null = null;
  /** the pedal, 0..1: floored, cruising, just holding its speed, or (0) coasting or braking */
  private throttle = 0;
  /** backing up, or about to (S from a standstill) */
  private reversing = false;
  /** how hard the tyres are sliding, 0..1 */
  private slip = 0;
  private sirenOn = false;
  private hornOn = false;
  private heading = 0;
  private speed = 0;
  private steer = 0;
  /** the ambulance's footprint in its own frame (from its mesh) */
  private local = { x0: -1.25, x1: 1.25, z0: -3.3, z1: 3.6 };
  private doorBox = new THREE.Box3();
  /** where the van can go: the lot, and out through a driveway onto the road round the block */
  private areas: { x0: number; z0: number; x1: number; z1: number }[] = [];
  /** each axle's height (up on a lawn or down on the asphalt), and the van's between them */
  private yr = 0;
  private yf = 0;
  private y = 0;
  /** what each axle stood on last (a step up or down is a thump) */
  private ground: [number, number] = [0, 0];
  private bumpAt = 0;
  /** tests: what stopped the van last ('bounds' = the edge of the lot or the road, at the outline point that left it) */
  private lastHit: { name: string; box: number[] } | null = null;
  /** first person while you drive, the mode you had before (third person shows the whole ambulance) */
  readonly ride: Ride = {
    drive: (dt, f, turn, fast) => this.drive(dt, f, turn, fast),
    eye: new THREE.Vector3(),
    ...DRIVE_CAM,
    horn: (on) => (this.hornOn = on),
    siren: () => {
      this.sirenOn = !this.sirenOn;
    },
  };
  /**
   * Climbing in or out: you move by script, the camera at your eyes. Third person keeps the way it
   * looks (turned with you, its boom would swing into the van) and moves out to the driving view, or in from it.
   */
  private readonly climbing: Ride & { pivot: number; boom: number } = {
    drive: (dt) => (this.way.length ? this.walkUp(dt) : this.climbStep(dt)),
    eye: new THREE.Vector3(0, EYE, 0),
    pivot: EYE,
    boom: 2.7,
  };

  constructor(private d: JoyrideDeps) {
    this.body = new DriverBody(d);
    const amb = d.built.ambulance;
    if (!amb) return;
    const g = amb.group;
    this.hinge = g.getObjectByName('amb:door') ?? null;
    this.wheel = g.getObjectByName('amb:wheel') ?? null;
    this.heading = g.rotation.y;
    // the footprint in the body frame: measured with the group at the origin, unturned
    const pos = g.position.clone();
    const rot = g.rotation.y;
    g.position.set(0, 0, 0);
    g.rotation.y = 0;
    g.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(g);
    this.local = { x0: b.min.x, x1: b.max.x, z0: b.min.z, z1: b.max.z };
    g.position.copy(pos);
    // heading, then the nose up or down (onto a lawn and off it)
    g.rotation.order = 'YXZ';
    g.rotation.y = rot;
    g.updateMatrixWorld(true);
    this.placeDoor();
    const wb = d.built.bounds;
    const plan = lotPlan(d.layout);
    // the lot, out to the street's far curb (its face is at streetZ1), and the road round the block
    this.areas = [{ x0: wb.minX, z0: 0, x1: wb.maxX, z1: Math.max(wb.maxZ, plan.streetZ1 - 0.15) }, ...ringRoads(plan)];
  }

  /** in the van or climbing in or out: nothing else is in reach */
  get active(): boolean {
    return this.phase !== 'parked';
  }

  private get driving(): boolean {
    return this.phase === 'driving';
  }

  /** at the wheel (the keys are on screen, driveBar.ts) */
  get atWheel(): boolean {
    return this.driving;
  }

  /** your body goes by its own script, not by walking (the avatar's walking clip stays out of it) */
  get holdsPose(): boolean {
    return this.active && !this.way.length;
  }

  /** no rigged body to show in the seat: it stays out of sight */
  get hidesRider(): boolean {
    return this.holdsPose && !this.body.ready;
  }

  /** what the soundscape needs (audio/van.ts): the engine cranks as the door shuts; null without the keys */
  get engine(): VanState | null {
    const keys = this.enabled && this.holdingKeys();
    if (!keys && !this.active) return null;
    const seated = this.driving || (this.phase === 'boarding' && this.clock > KEY_TURN);
    return {
      keys,
      running: seated,
      speed: Math.abs(this.speed),
      throttle: this.throttle,
      reverse: this.driving && this.reversing,
      inCab: seated && this.d.cameraMode() === 'first',
      siren: this.sirens,
      horn: this.driving && this.hornOn,
      slip: this.slip,
    };
  }

  /** on or off for this map: the keys appear in their hiding place (or go, unless you hold them) */
  setEnabled(on: boolean) {
    if (!this.d.built.ambulance || on === this.enabled) return;
    this.enabled = on;
    const keys = this.keys();
    if (on && !keys) {
      const spot = this.hidingSpot();
      if (!spot) return;
      const inst = makeItem('carKeys');
      inst.id = KEYS_ID;
      this.d.items.placeAt(inst, spot.pos, spot.yaw);
    } else if (!on) {
      if (this.active) this.climbOut(true);
      if (keys) this.d.items.remove(keys);
    }
  }

  /** the toilet's duct ledge in world space; null when this map has no such toilet */
  private hidingSpot(): { pos: THREE.Vector3; yaw: number } | null {
    const p = this.d.layout.props.find((x) => x.id === HIDE.propId);
    if (!p) return null;
    const r = p.rot ?? 0;
    const c = Math.cos(r);
    const s = Math.sin(r);
    return { pos: new THREE.Vector3(p.x + HIDE.x * c + HIDE.z * s, (p.y ?? 0) + HIDE.y, p.z - HIDE.x * s + HIDE.z * c), yaw: r + HIDE.yaw };
  }

  private keys(): ItemInstance | undefined {
    return this.d.items.items.get(KEYS_ID);
  }

  private holdingKeys(): boolean {
    const k = this.keys();
    return !!k && !!this.d.items.slotOf(k);
  }

  /** the driver's door as something to aim at (only on the ground floor, while parked) */
  targets(): { key: string; target: InteractTarget; box: THREE.Box3 }[] {
    if (!this.enabled || this.active || this.d.viewLevel() !== 0) return [];
    const label = this.holdingKeys() ? 'Get in and drive the ambulance' : "Driver's door · locked";
    return [{ key: 'use:amb:drive', target: { kind: 'use', id: 'amb:drive', label }, box: this.doorBox }];
  }

  /** driving: [E] always means "climb out" (nothing else is in reach from the cab). No prompt: driveBar.ts shows the keys */
  idleTarget(): { key: string; target: InteractTarget } | null {
    if (this.driving) return { key: 'use:amb:out', target: { kind: 'use', id: 'amb:out', label: 'Park and get out' } };
    if (this.active) return { key: 'use:amb:busy', target: { kind: 'use', id: 'amb:busy', label: '' } };
    return null;
  }

  /** E on one of ours: true if handled */
  interact(id: string): boolean {
    if (id === 'amb:drive') {
      if (!this.holdingKeys()) this.d.hint('Locked. The spare keys must be somewhere in the hospital…', 3500);
      else this.climbIn();
      return true;
    }
    if (id === 'amb:out' && this.driving) {
      this.climbOut(false);
      return true;
    }
    return false;
  }

  // ───────────────────────────── in and out ─────────────────────────────

  /** up to the driver's door, open it, into the seat, shut it, turn the key (walkUp, then climbStep) */
  private climbIn() {
    if (!this.d.built.ambulance) return;
    const ctl = this.d.controller;
    this.phase = 'boarding';
    this.clock = 0;
    this.halt();
    ctl.path = null;
    ctl.resetLookTracking();
    this.way = [this.toWorld(STAND_IN.x, STAND_IN.z)];
    // (from in front of the van or behind it: round its corner, not through it)
    const L = this.local;
    const at = this.toVan(ctl.pos.x, ctl.pos.y);
    if (at.x < 1.3) this.way.unshift(this.toWorld(L.x1 + 0.45, at.y > 0 ? L.z1 + 0.4 : L.z0 - 0.4));
    this.climbing.eye.set(0, EYE, 0);
    this.climbing.pivot = EYE;
    this.climbing.boom = ctl.thirdDist;
    ctl.ride = this.climbing;
  }

  /** the last steps to the door, turning to it as you get there */
  private walkUp(dt: number) {
    const ctl = this.d.controller;
    const to = this.way[0];
    const gap = to.clone().sub(ctl.pos);
    const dist = gap.length();
    const door = this.heading + STAND_IN.yaw * (Math.PI / 180);
    const near = this.way.length === 1 && dist < 0.45;
    ctl.facing = lerpAngle(ctl.facing, near ? door : Math.atan2(gap.x, gap.y), Math.min(1, dt * 9));
    if (this.d.cameraMode() === 'first') this.lookTo(STAND_IN.yaw, -18, dt * 5);
    const step = WALK_UP * dt;
    if (dist > step) ctl.pos.addScaledVector(gap, step / dist);
    else {
      ctl.pos.copy(to);
      this.way.shift();
    }
    ctl.y = this.d.groundAt(ctl.pos.x, ctl.pos.y);
    if (!this.way.length) this.begin('in', ctl.y);
  }

  /** the body takes over: in from the ground at the door, or out to the ground beside it */
  private begin(of: 'in' | 'out', ground: number) {
    this.clock = 0;
    this.d.hands.seated = true;
    this.body.begin(of, ground - this.y);
  }

  /** first person: the view toward (yaw, pitch), degrees from the van's heading, `k` of the way */
  private lookTo(yaw: number, pitch: number, k: number) {
    const ctl = this.d.controller;
    const w = Math.min(1, k);
    ctl.yaw = lerpAngle(ctl.yaw, this.heading + yaw * (Math.PI / 180) - Math.PI, w);
    ctl.pitch += (pitch * (Math.PI / 180) - ctl.pitch) * w;
  }

  /**
   * Out by the driver's door, else the passenger's, else behind or in front (those without the climb: you
   * are simply out). `quiet`: at once, no hint (the map ended).
   */
  private climbOut(quiet: boolean) {
    const ctl = this.d.controller;
    const L = this.local;
    const spots = [
      [STAND_OUT.x, STAND_OUT.z],
      [L.x1 + 0.45, DOOR.z],
      [L.x0 - 0.45, DOOR.z],
      [0, this.local.z0 - 0.8],
      [0, this.local.z1 + 0.8],
    ];
    const out = spots.map(([lx, lz]) => this.toWorld(lx, lz));
    const free = out.findIndex((p) => this.footFree(p.x, p.y));
    const at = free >= 0 ? out[free] : this.nearestFoot(out[0]);
    this.halt();
    // away from the driver's door; elsewhere along the van, so the view behind you is not in a wall
    const facing = this.heading + (free < 2 ? Math.PI / 2 : 0);
    const feet = this.d.groundAt(at.x, at.y);
    if (!quiet && free === 0 && this.footFree(out[1].x, out[1].y)) {
      // room at the driver's door for it to open and you to step down
      this.phase = 'alighting';
      this.viewFrom = { yaw: ctl.yaw, pitch: ctl.pitch };
      ctl.resetLookTracking();
      ctl.ride = this.climbing;
      this.begin('out', feet);
      this.climbStep(0);
      return;
    }
    this.leave(at, facing, -0.05);
    if (quiet) this.setDoor(0);
  }

  /** on your feet beside the van, the body your own again */
  private leave(at: THREE.Vector2, facing: number, pitch: number) {
    const ctl = this.d.controller;
    const ended = this.phase === 'alighting';
    const view = { yaw: ctl.yaw, pitch: ctl.pitch };
    this.phase = 'parked';
    this.way = [];
    ctl.ride = null;
    this.d.hands.seated = false;
    this.body.release();
    const keys = this.keys();
    if (keys) keys.root.visible = true;
    this.stand(at, facing, pitch);
    // (climbed out: the view is already where it should be)
    if (ended) [ctl.yaw, ctl.pitch] = [view.yaw, view.pitch];
    this.d.hint('Parked. Nobody saw that. Probably.', 3000);
  }

  /** stopped and switched off: feet off the pedals, lights, siren and horn out */
  private halt() {
    this.speed = 0;
    this.throttle = 0;
    this.slip = 0;
    this.reversing = false;
    this.sirenOn = false;
    this.hornOn = false;
  }

  private stand(at: THREE.Vector2, facing: number, pitch: number) {
    const ctl = this.d.controller;
    ctl.resetLookTracking();
    ctl.pos.copy(at);
    ctl.y = this.d.groundAt(at.x, at.y);
    ctl.facing = facing;
    ctl.yaw = facing - Math.PI;
    ctl.pitch = pitch;
  }

  /**
   * One frame of getting in or out (the controller's ride calls it, before the camera): the clock, the
   * door, where you are and where you look. The body follows in `update`, after its animation.
   */
  private climbStep(dt: number) {
    const ctl = this.d.controller;
    const amb = this.d.built.ambulance!;
    const boarding = this.phase === 'boarding';
    const T = boarding ? BOARD : ALIGHT;
    this.clock = Math.min(T, this.holdAt ?? T, this.clock + dt);
    const t = this.clock;
    this.setDoor(this.body.doorAt(t));
    // at the hips; seated, the camera hangs from the van's middle instead, further out
    const seated = boarding ? ease((t - T + 0.9) / 0.9) : 1 - ease(t / 0.9);
    const hips = this.body.hipsAt(t);
    ctl.pos.copy(this.toWorld(hips.x, hips.z)).lerp(_mid.set(amb.group.position.x, amb.group.position.z), seated);
    ctl.y = this.y;
    ctl.facing = this.heading + hips.yaw;
    const c = this.climbing;
    c.pivot = EYE + (DRIVE_CAM.pivot - EYE) * seated;
    c.boom = ctl.thirdDist + (DRIVE_CAM.boom - ctl.thirdDist) * seated;
    if (this.d.cameraMode() === 'first') {
      this.eyeFrom(c.eye, ctl);
      const [yaw, pitch] = this.body.lookAt(t);
      this.lookTo(yaw, pitch, dt * 12);
    } else if (!boarding && t < 0.9) {
      // round from the driving view to one at the driver's door
      const u = ease(t / 0.9);
      ctl.yaw = lerpAngle(this.viewFrom.yaw, this.heading + 2.1, u);
      ctl.pitch = this.viewFrom.pitch + (-0.12 - this.viewFrom.pitch) * u;
    }
    if (boarding && t >= T) {
      this.phase = 'driving';
      ctl.facing = this.heading;
      ctl.ride = this.ride;
    } else if (!boarding && (t >= T || (t > FREE && ctl.steering))) {
      // (down on your feet you can walk off: the door shuts by itself)
      this.leave(this.toWorld(hips.x, hips.z), this.heading + Math.PI / 2, 0);
    }
  }

  /** the eyes (the body's, in the van's frame) as the controller wants them: from where you are, the way you face */
  private eyeFrom(out: THREE.Vector3, ctl: PlayerController) {
    const e = this.body.eye;
    const p = this.toVan(ctl.pos.x, ctl.pos.y);
    const yaw = ctl.facing - this.heading;
    const dx = e.x - p.x;
    const dz = e.z - p.y;
    out.set(dx * Math.cos(yaw) - dz * Math.sin(yaw), e.y, dx * Math.sin(yaw) + dz * Math.cos(yaw));
  }

  /** every frame before the avatar's animation (World.ts) */
  beforeAvatar() {
    this.body.restore();
  }

  /**
   * Every frame after the avatar's animation (World.ts): the body in its place, getting in, at the wheel
   * or getting out. A door you have let go of falls shut.
   */
  update(dt: number) {
    const amb = this.d.built.ambulance;
    if (!amb) return;
    if (!this.active) {
      if (this.door > 0) this.setDoor(Math.max(0, this.door - dt / DOOR_TIME));
      return;
    }
    if (this.way.length) return;
    const first = this.d.cameraMode() === 'first';
    // the keys are in the ignition (and out of the corner of the view while your hands are in it)
    const keys = this.keys();
    if (keys) keys.root.visible = !first && (this.phase === 'boarding' ? this.clock < KEY_TURN : this.phase === 'alighting' && this.clock > 0.4);
    this.body.setVan(amb.group, this.heading, this.door * DOOR_OPEN, this.wheel?.rotation.z ?? 0);
    if (this.driving) this.body.drive(dt, first, this.throttle);
    else this.body.pose(dt, this.clock, first);
    this.ride.eye.copy(this.body.eye);
  }

  /** the door this far open (0..1); a clack as it opens, a slam as it shuts */
  private setDoor(open: number) {
    const was = this.door;
    this.door = open;
    if (this.hinge) this.hinge.rotation.y = -open * DOOR_OPEN;
    if ((was === 0) === (open === 0)) return;
    const at = this.toWorld(AMB_DOOR_HINGE.x, DOOR.z);
    const pos = { x: at.x, y: this.y + 1.1, z: at.y };
    if (was === 0) playSound('door.close', { at: pos, rate: 1.8, gain: 0.35, range: 20 });
    else playSound('door.close', { at: pos, rate: 0.72, gain: 1.6, range: 35 });
  }

  // ───────────────────────────── driving ─────────────────────────────

  /** the controller's riding mode calls this every frame (controls.ts Ride) */
  private drive(dt: number, f: number, turn: number, fast: boolean) {
    const amb = this.d.built.ambulance;
    if (!amb || !this.driving) return;
    const ctl = this.d.controller;
    const v = this.speed;
    const pulling = (f > 0 && v > -0.2) || (f < 0 && v < 0.2);
    const top = f < 0 ? SPEED.reverse : fast ? SPEED.fast : SPEED.cruise;
    this.throttle = !pulling ? 0 : Math.abs(v) > top - 0.05 ? 0.28 : fast ? 1 : 0.65;
    this.reversing = v < -0.1 || (f < 0 && v < 0.2);
    // throttle, brakes, reverse; rolling resistance and drag when you let go
    if (f > 0) this.speed = v < -0.2 ? Math.min(0, v + 12 * dt) : Math.min(fast ? SPEED.fast : SPEED.cruise, v + (fast ? 7 : 4) * dt);
    else if (f < 0) this.speed = v > 0.2 ? Math.max(0, v - 12 * dt) : Math.max(-SPEED.reverse, v - 3 * dt);
    else this.speed = Math.sign(v) * Math.max(0, Math.abs(v) - (1.5 + 0.015 * v * v) * dt);
    if (v > SPEED.cruise && !fast && f > 0) this.speed = Math.max(SPEED.cruise, v - 3 * dt);
    // the wheels turn less lock at speed (so A/D at 20 m/s doesn't spin you round)
    const lock = 0.6 / (1 + Math.abs(this.speed) / 10);
    this.steer += (turn * lock - this.steer) * Math.min(1, dt * 6);
    // the tyres let go in a bend taken too fast, and under hard braking
    const sideways = (v * v * Math.tan(Math.abs(this.steer))) / WHEELBASE;
    const braking = !pulling && f !== 0 && Math.abs(v) > 5 ? 0.6 : 0;
    this.slip = Math.max(braking, Math.min(1, Math.max(0, (sideways - GRIP.from) / GRIP.span)));
    // (A turns left: the wheel's top goes to the driver's left, +x)
    if (this.wheel) this.wheel.rotation.z = -this.steer * WHEEL_RATIO;
    // bicycle model round the rear axle
    const h0 = this.heading;
    const h1 = h0 + ((this.speed * Math.tan(this.steer)) / WHEELBASE) * dt;
    const rear = new THREE.Vector2(amb.group.position.x + Math.sin(h0) * AXLE_R, amb.group.position.z + Math.cos(h0) * AXLE_R);
    rear.x += Math.sin(h1) * this.speed * dt;
    rear.y += Math.cos(h1) * this.speed * dt;
    const nx = rear.x - Math.sin(h1) * AXLE_R;
    const nz = rear.y - Math.cos(h1) * AXLE_R;
    const x0 = amb.group.position.x;
    const z0 = amb.group.position.z;
    if (this.clear(nx, nz, h1)) this.place(nx, nz, h1);
    else if (this.clear(nx, nz, h0)) this.place(nx, nz, h0);
    else if (!this.slide(x0, z0, nx, nz, h0, h1, dt)) {
      // a hit: it stops dead with a little bounce back
      if (Math.abs(this.speed) > 3 && performance.now() > this.bumpAt) {
        const hard = Math.abs(this.speed) > 9;
        playSound({ url: `${VAN_AUDIO}bump.mp3` }, { gain: 2 + Math.abs(this.speed) * 0.12, rate: hard ? 0.7 : 0.85 });
        if (hard) playSound({ url: `${VAN_AUDIO}crash.mp3` }, { gain: 1.2 + Math.abs(this.speed) * 0.08 });
        this.d.hint(hard ? 'CRUNCH. That will come out of someone’s budget.' : 'Bump.', 2200);
        this.bumpAt = performance.now() + 1500;
      }
      this.speed = -this.speed * 0.2;
    }
    this.settle(dt);
    // you sit in it: the controller follows, the camera turns with the van
    const dh = this.heading - h0;
    ctl.pos.set(amb.group.position.x, amb.group.position.z);
    ctl.y = this.y;
    ctl.facing = this.heading;
    ctl.yaw += dh;
    if (this.d.cameraMode() === 'first') ctl.yaw = lerpAngle(ctl.yaw, this.heading - Math.PI, Math.min(1, dt * 1.5));
  }

  /**
   * Blocked: keep the part of the move that runs along the obstacle (the lot's walls, curbs and cars are
   * boxes on the x/z axes, and so are the edges of the lot and the road), and swing round to run along
   * it. Scraping costs speed, the more head-on the more; nearly head-on is a hit, not a scrape. true if
   * it moved.
   */
  private slide(x0: number, z0: number, nx: number, nz: number, h0: number, h1: number, dt: number): boolean {
    const dx = nx - x0;
    const dz = nz - z0;
    const len = Math.hypot(dx, dz);
    if (len < 1e-6) return false;
    const tries: [number, number][] = Math.abs(dx) >= Math.abs(dz) ? [[nx, z0], [x0, nz]] : [[x0, nz], [nx, z0]];
    for (const [x, z] of tries) {
      const kept = Math.hypot(x - x0, z - z0) / len;
      if (kept < 0.3) continue;
      const h = this.clear(x, z, h1) ? h1 : this.clear(x, z, h0) ? h0 : null;
      if (h === null) continue;
      this.place(x, z, h);
      this.speed *= 1 - (1 - kept) * Math.min(1, dt * 6);
      // nose (or tail, backing up) round to the way it is sliding
      const along = Math.atan2(x - x0, z - z0) + (this.speed < 0 ? Math.PI : 0);
      const turned = lerpAngle(this.heading, along, Math.min(1, dt * 2.5));
      if (this.clear(x, z, turned)) this.place(x, z, turned);
      return true;
    }
    return false;
  }

  /**
   * Up onto a planting island's lawn and down off its curb, down the street's curb and back up, an
   * axle at a time: the van rides between its axles' heights, nose up or down. dt null: at once.
   */
  private settle(dt: number | null) {
    const g = this.d.built.ambulance!.group;
    const lift = (lz: number) => {
      const p = this.toWorld(0, lz);
      return this.d.groundAt(p.x, p.y);
    };
    const step = (y: number, to: number) => (dt === null ? to : y + Math.sign(to - y) * Math.min(Math.abs(to - y), dt * 1.5));
    const under: [number, number] = [lift(AXLE_R), lift(AXLE_R + WHEELBASE)];
    // over a curb: each axle thumps, harder the faster
    if (dt !== null && Math.abs(this.speed) > 1 && (under[0] !== this.ground[0] || under[1] !== this.ground[1]))
      playSound({ url: `${VAN_AUDIO}bump.mp3` }, { gain: 0.35 + Math.min(1.2, Math.abs(this.speed) * 0.09), rate: under[1] !== this.ground[1] ? 0.5 : 0.44 });
    this.ground = under;
    const yr = step(this.yr, under[0]);
    const yf = step(this.yf, under[1]);
    if (yr === this.yr && yf === this.yf && dt !== null) return;
    this.yr = yr;
    this.yf = yf;
    this.y = (yr + yf) / 2;
    g.position.y = this.y;
    g.rotation.x = -Math.atan2(yf - yr, WHEELBASE);
    g.updateMatrixWorld(true);
  }

  private place(x: number, z: number, heading: number) {
    const amb = this.d.built.ambulance!;
    this.heading = heading;
    amb.group.position.set(x, this.y, z);
    amb.group.rotation.y = heading;
    amb.group.updateMatrixWorld(true);
    // its collider and inspect box come along (walkers and the aim ray meet it where it is now)
    amb.collider.setFromObject(amb.group);
    amb.collider.min.y = Math.min(0, this.y);
    // (turned, that box is far bigger than the van: you walk round the van itself, up to its door)
    (amb.collider as TurnedBox).turned = { x, z, heading, ...this.local };
    const fx = this.d.built.interactables.find((i) => i.key === 'fx:ext_ambulance');
    if (fx) {
      fx.box.copy(amb.collider).expandByScalar(0.04);
      fx.box.getCenter(fx.center);
    }
    this.placeDoor();
  }

  private placeDoor() {
    const c = this.toWorld(DOOR.x, DOOR.z);
    this.doorBox.set(new THREE.Vector3(c.x - 0.45, 0.6, c.y - 0.45), new THREE.Vector3(c.x + 0.45, 2.3, c.y + 0.45));
  }

  /** body frame (x to the van's left, z ahead) → world xz */
  private toWorld(lx: number, lz: number): THREE.Vector2 {
    const g = this.d.built.ambulance!.group;
    const s = Math.sin(this.heading);
    const c = Math.cos(this.heading);
    return new THREE.Vector2(g.position.x + lx * c + lz * s, g.position.z - lx * s + lz * c);
  }

  /** world xz → body frame */
  private toVan(x: number, z: number): THREE.Vector2 {
    const g = this.d.built.ambulance!.group;
    const s = Math.sin(this.heading);
    const c = Math.cos(this.heading);
    const dx = x - g.position.x;
    const dz = z - g.position.z;
    return new THREE.Vector2(dx * c - dz * s, dx * s + dz * c);
  }

  /** is the footprint at (x, z, heading) free of the ground floor's colliders and on the lot or the road? */
  private clear(x: number, z: number, heading: number): boolean {
    const own = this.d.built.ambulance!.collider;
    const s = Math.sin(heading);
    const c = Math.cos(heading);
    const L = this.local;
    const corners = [
      [L.x0, L.z0],
      [L.x1, L.z0],
      [L.x1, L.z1],
      [L.x0, L.z1],
    ].map(([lx, lz]) => [x + lx * c + lz * s, z - lx * s + lz * c]);
    // its whole outline, not only its corners: corners alone would cut across the inside of a junction,
    // or bridge the hedge between the lot and a side road
    const off = outline(corners).find(([px, pz]) => !this.areas.some((a) => px >= a.x0 && px <= a.x1 && pz >= a.z0 && pz <= a.z1));
    if (off) {
      this.lastHit = { name: 'bounds', box: [off[0], off[1], off[0], off[1]] };
      return false;
    }
    // the van's axes and the box's axes: separating-axis test in 2D
    const ax = [
      [c, -s],
      [s, c],
    ];
    for (const box of this.d.built.colliders) {
      if (box === own || box.min.y > 1.2 || box.max.y < 0.15) continue;
      const bc = [
        [box.min.x, box.min.z],
        [box.max.x, box.min.z],
        [box.max.x, box.max.z],
        [box.min.x, box.max.z],
      ];
      if (overlap(corners, bc, [[1, 0], [0, 1], ...ax])) {
        this.lastHit = { name: (box as { name?: string }).name ?? '', box: [box.min.x, box.min.z, box.max.x, box.max.z, box.max.y] };
        return false;
      }
    }
    return true;
  }

  /** room to stand (0.3 m) at a world point, clear of the van itself */
  private footFree(x: number, z: number): boolean {
    const b = this.d.built.walk;
    if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
    // never out into the building (backed up to its wall, the spot behind the van is indoors)
    const room = roomAt(this.d.layout, x, z);
    if (room && room.id !== 'exterior') return false;
    // the van itself by its real (turned) footprint, not its world box
    const { x: lx, y: lz } = this.toVan(x, z);
    const L = this.local;
    if (lx > L.x0 - 0.3 && lx < L.x1 + 0.3 && lz > L.z0 - 0.3 && lz < L.z1 + 0.3) return false;
    const own = this.d.built.ambulance!.collider;
    return !this.d.built.colliders.some((box) => box !== own && box.min.y < 1.2 && box.max.y > 0.15 && x > box.min.x - 0.3 && x < box.max.x + 0.3 && z > box.min.z - 0.3 && z < box.max.z + 0.3);
  }

  /** hemmed in on every side: the free spot nearest the door (the door itself if there is none) */
  private nearestFoot(door: THREE.Vector2): THREE.Vector2 {
    for (let r = 0.5; r < 12; r += 0.5)
      for (let a = 0; a < 16; a++) {
        const x = door.x + Math.cos((a / 16) * Math.PI * 2) * r;
        const z = door.y + Math.sin((a / 16) * Math.PI * 2) * r;
        if (this.footFree(x, z)) return new THREE.Vector2(x, z);
      }
    return door;
  }

  /** lights and siren are on (the world flashes the light bar) */
  get sirens(): boolean {
    return this.driving && this.sirenOn;
  }

  /** tests: where the van is and how fast */
  debug() {
    const g = this.d.built.ambulance?.group;
    return { enabled: this.enabled, driving: this.driving, phase: this.phase, clock: this.clock, door: this.door, wheel: this.wheel?.rotation.z ?? null, keys: !!this.keys(), holdingKeys: this.holdingKeys(), x: g?.position.x, z: g?.position.z, headingDeg: (this.heading * 180) / Math.PI, speed: this.speed, siren: this.sirens, slip: this.slip, eye: this.body.eye.toArray(), local: this.local, lastHit: this.lastHit };
  }

  /** tests: put the van here (only where it fits), riding at the height of what it stands on; false if it does not fit */
  debugPlace(x: number, z: number, headingDeg: number): boolean {
    if (!this.d.built.ambulance) return false;
    const h = (headingDeg * Math.PI) / 180;
    if (!this.clear(x, z, h)) return false;
    this.place(x, z, h);
    this.settle(null);
    return true;
  }

  /** tests: stop getting in or out at t s in (null: on with it) */
  debugHold(t: number | null) {
    this.holdAt = t;
  }

  /** tests: what the van can hit (the colliders it tests, and where it may go) */
  obstacles() {
    const own = this.d.built.ambulance?.collider;
    const boxes = this.d.built.colliders.filter((box) => box !== own && box.min.y <= 1.2 && box.max.y >= 0.15 && box.max.z > this.d.layout.depth - 1);
    return { areas: this.areas, boxes: boxes.map((box) => ({ name: (box as { name?: string }).name ?? '', box: [box.min.x, box.min.z, box.max.x, box.max.z, box.max.y] })) };
  }
}

const _mid = new THREE.Vector2();

/** points round a polygon's edges at most `step` m apart, its corners included */
function outline(poly: number[][], step = 0.5): number[][] {
  const pts: number[][] = [];
  poly.forEach(([ax, az], i) => {
    const [bx, bz] = poly[(i + 1) % poly.length];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 0; k < n; k++) pts.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  });
  return pts;
}

/** do two convex polygons overlap along every one of these axes? */
function overlap(a: number[][], b: number[][], axes: number[][]): boolean {
  for (const [nx, nz] of axes) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of a) {
      const p = x * nx + z * nz;
      a0 = Math.min(a0, p);
      a1 = Math.max(a1, p);
    }
    for (const [x, z] of b) {
      const p = x * nx + z * nz;
      b0 = Math.min(b0, p);
      b1 = Math.max(b1, p);
    }
    if (a1 <= b0 || b1 <= a0) return false;
  }
  return true;
}

/** 0 → 1 smoothly, clamped */
function ease(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}
