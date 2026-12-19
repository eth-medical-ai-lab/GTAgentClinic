/**
 * What the ambulance's warning lights do to everything round them while they flash: a halo on the panel
 * behind each lens and a wash over the road, red and white by turns. Painted light (additive planes), not
 * lamps: a moving light would be paid for by every material in view. The planes lie flat on what they
 * light and end where it ends: the ambient occlusion takes them for a surface (amenities.ts, Steam), and
 * one hanging over the van's edge would leave a dark square in the air.
 *
 * It follows the van from outside its group: the van's footprint is measured from its meshes (joyride.ts).
 */
import * as THREE from 'three';
import { canvasTexture, makeCanvas } from './materials';
import { AMB_PANEL, type WarnSpot } from './vehicles';

/** half width and half length of the light on the road (m), and how far over the asphalt it lies */
const WASH = { x: 7.5, z: 9.5, y: 0.02 };
/** by night and by day: how strong the halos and the wash are at their brightest */
const NIGHT = { halo: 0.7, wash: 0.17 };
const DAY = { halo: 0.4, wash: 0.03 };
const HALO = 0.62;
const COLOR = { red: '#ff2a14', white: '#dfe9ff' } as const;
type Color = keyof typeof COLOR;

export class WarnGlow {
  readonly group = new THREE.Group();
  /** on the van's panels: they tilt with it */
  private panels = new THREE.Group();
  /** on the ground: always level */
  private road = new THREE.Group();
  private layers: Record<Color, { halo: THREE.MeshBasicMaterial; wash: THREE.MeshBasicMaterial }>;

  constructor(private van: THREE.Object3D, spots: WarnSpot[]) {
    const halo = falloff(false);
    const wash = falloff(true);
    const layer = (c: Color) => {
      const mat = (map: THREE.Texture) =>
        new THREE.MeshBasicMaterial({ map, color: COLOR[c], blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const m = { halo: mat(halo), wash: mat(wash) };
      // (the lamps in the grille and on the fenders have no flat panel round them: only their lenses flash)
      for (const s of spots.filter((x) => x.color === c && x.y > AMB_PANEL.y0)) {
        const p = new THREE.Mesh(haloOn(s), m.halo);
        // just off the panel, under the lens
        p.position.set(s.x + Math.sin(s.yaw) * 0.008, s.y, s.z + Math.cos(s.yaw) * 0.008);
        p.rotation.y = s.yaw;
        this.panels.add(p);
      }
      const w = new THREE.Mesh(new THREE.PlaneGeometry(WASH.x * 2, WASH.z * 2), m.wash);
      w.rotation.x = -Math.PI / 2;
      this.road.add(w);
      return m;
    };
    this.layers = { red: layer('red'), white: layer('white') };
    this.group.name = 'amb:glow';
    this.group.visible = false;
    this.group.add(this.panels, this.road);
    this.group.traverse((o) => (o.raycast = () => {}));
  }

  /** how bright each colour is right now (0..1; both 0 = off); by day there is little to see of it */
  flash(red: number, white: number, night: boolean): void {
    this.group.visible = red + white > 0;
    if (!this.group.visible) return;
    const { halo, wash } = night ? NIGHT : DAY;
    this.layers.red.halo.opacity = halo * red;
    this.layers.white.halo.opacity = halo * 0.8 * white;
    this.layers.red.wash.opacity = wash * red;
    this.layers.white.wash.opacity = wash * 0.8 * white;
  }

  /** every frame while it flashes: where the van is */
  follow(): void {
    if (!this.group.visible) return;
    const { position: p, rotation } = this.van;
    this.panels.position.copy(p);
    this.panels.quaternion.copy(this.van.quaternion);
    // at the height of the lot and the side roads even down on the street, a curb lower: the light runs
    // on over the curb instead of stopping at it
    this.road.position.set(p.x, Math.max(0, p.y) + WASH.y, p.z);
    this.road.rotation.y = rotation.y;
  }
}

/** the halo's square round a lens, cut off at the edges of the panel it is on */
function haloOn(s: WarnSpot): THREE.BufferGeometry {
  // the panel's edges along the plane's own x axis, seen from the lens
  const side = Math.abs(Math.sin(s.yaw)) > 0.5;
  const along = side ? [AMB_PANEL.z0 - s.z, AMB_PANEL.z1 - s.z].map((d) => -d * Math.sin(s.yaw)) : [-AMB_PANEL.x - s.x, AMB_PANEL.x - s.x].map((d) => d * Math.cos(s.yaw));
  const x0 = Math.max(-HALO, Math.min(...along));
  const x1 = Math.min(HALO, Math.max(...along));
  const y0 = Math.max(-HALO, AMB_PANEL.y0 - s.y);
  const y1 = Math.min(HALO, AMB_PANEL.y1 - s.y);
  const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0).translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, 0.5 + pos.getX(i) / (2 * HALO), 0.5 + pos.getY(i) / (2 * HALO));
  return g;
}

/** a soft round falloff; on the road darker in the middle, where the van itself is in the way */
function falloff(road: boolean): THREE.Texture {
  const { canvas, ctx } = makeCanvas(128, 128);
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 63);
  const stops: [number, number][] = road ? [[0, 0.1], [0.22, 0.5], [0.34, 1], [0.6, 0.38], [1, 0]] : [[0, 1], [0.16, 0.7], [0.4, 0.2], [1, 0]];
  for (const [at, a] of stops) g.addColorStop(at, `rgba(255,255,255,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return canvasTexture(canvas);
}
