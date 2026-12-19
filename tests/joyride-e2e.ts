/**
 * On foot you walk over the planting islands (up onto the lawn, across, out to the public sidewalk).
 * The ambulance joyride on the real GPU (world/joyride.ts), on Night Shift: the driver's door is
 * locked without the keys; the spare keys lie on the ledge behind the accessible restroom's toilet;
 * with them in hand E opens the driver's door, climbs you in over the sill, shuts it and starts the
 * engine; Q switches the lights and the siren, which yelps while Space (the horn) is held; the steering
 * wheel turns as you steer; W drives it out of the bay, A steers it, S backs it up and the
 * building stops it; it drives over a planting island's lawn; it drives a lap round the block (the
 * street, the east road, the service road, the west road) and fits nowhere else off the lot; E climbs
 * you out beside it wherever it stands, at any angle, and from there you can walk: round the van, off
 * along the road, back to its door and in again. The keys stay on screen while you drive, with the
 * siren's on or off. Orientation Day hides the keys too: no map is special.
 * Boots a private server (tests/harness.ts; never the player's 5317) and stops it at the end.
 *
 *   npx tsx tests/joyride-e2e.ts [outDir]
 */
import { mkdirSync } from 'node:fs';
import { startHarness } from './harness';

const out = process.argv[2] ?? 'shots/joyride';
mkdirSync(out, { recursive: true });

interface Jr { enabled: boolean; driving: boolean; phase: string; door: number; wheel: number | null; keys: boolean; holdingKeys: boolean; siren: boolean; x: number; z: number; headingDeg: number; speed: number; local: { x0: number; x1: number; z0: number; z1: number }; lastHit: { name: string; box: number[] } | null }

const h = await startHarness({ portBase: 7340, dev: true });
const { check } = h;
try {
  const { page, errors } = await h.nightShift('', 0);
  await page.waitForSelector('.loading-screen.done', { timeout: 120000 }).catch(() => undefined);
  await page.waitForTimeout(3000);
  // the intro and any panel out of the way
  await page.evaluate(`__ac.store.set({ panel: null })`);
  const ev = <T = unknown>(s: string) => page.evaluate(s) as Promise<T>;
  const jr = () => ev<Jr>('__acWorld.joyride()');
  const focus = () => ev<{ key: string; label: string } | null>('__acWorld.focus()');
  const hintText = () => ev<string>(`document.querySelector('.wl-hint')?.textContent ?? ''`);
  const cam = (m: 'first' | 'third' | 'top') => ev(`__ac.store.set({ camera: '${m}' })`);
  const shot = async (name: string, settle = 200) => {
    await page.waitForTimeout(settle);
    await page.screenshot({ path: `${out}/${name}.png` });
    console.log(`  📸 ${out}/${name}.png`);
  };
  const hold = async (keys: string[], ms: number) => {
    for (const k of keys) await page.keyboard.down(k);
    await page.waitForTimeout(ms);
    for (const k of [...keys].reverse()) await page.keyboard.up(k);
  };

  const j0 = await jr();
  check('night shift: the keys are hidden and the ambulance is parked', j0.enabled && j0.keys && !j0.holdingKeys && !j0.driving, JSON.stringify(j0));

  // on foot you walk over the planting islands too: up onto the lawn or mulch, across, down the far curb
  const islands = await ev<number[][]>('__acWorld.planting()');
  const things = (await ev<{ boxes: { name: string; box: number[] }[] }>('__acWorld.joyrideObstacles()')).boxes.map((o) => o.box);
  // a line across the island clear of trees, lamp posts and hydrants
  const lane = ([x0, z0, x1, z1]: number[]) => {
    for (let x = x0 + 0.6; x < x1 - 0.6; x += 0.25) if (!things.some(([a, c, b, d]) => a < x + 0.6 && b > x - 0.6 && c < z1 + 1.5 && d > z0 - 1.5)) return x;
    return null;
  };
  const byZ = [...islands].sort((p, q) => p[1] - q[1]);
  for (const [label, isl] of [['the strip by the sidewalk', byZ[0]], ['the perimeter by the street', byZ[byZ.length - 1]]] as const) {
    const x = lane(isl);
    if (x === null) {
      check(`walk over ${label}: a clear lane`, false, JSON.stringify(isl));
      continue;
    }
    const [, z0, , z1] = isl;
    await ev(`__acWorld.teleport(${x}, ${z0 - 1}, 0, -10)`);
    await page.waitForTimeout(300);
    await page.keyboard.down('KeyW');
    let top = 0;
    let z = z0 - 1;
    for (let t = 0; t < 40 && z < z1 + 0.8; t++) {
      await page.waitForTimeout(100);
      const s = await ev<{ z: number; y: number }>('__acWorld.state()');
      z = s.z;
      if (s.z > z0 + 0.4 && s.z < z1 - 0.4) top = Math.max(top, s.y);
    }
    await page.keyboard.up('KeyW');
    const s = await ev<{ z: number; y: number }>('__acWorld.state()');
    const across = s.z > z1 + 0.3;
    check(`walk over ${label}: across it, standing on its top`, across && Math.abs(top - 0.125) < 0.02, `z ${(z0 - 1).toFixed(2)} → ${s.z.toFixed(2)} (island ${z0.toFixed(2)}–${z1.toFixed(2)}), top y ${top.toFixed(3)}, now y ${s.y.toFixed(3)}`);
    await shot(`00-walk-${label.startsWith('the strip') ? 'strip' : 'perimeter'}`);
  }

  // the driver's door without the keys: locked
  await cam('first');
  const door = { x: j0.x + 1.0 + 1.2, z: j0.z + 1.9 };
  await ev(`__acWorld.teleport(${door.x}, ${door.z}, -90, -10)`);
  await page.waitForTimeout(600);
  const f0 = await focus();
  check('aimed at the driver\'s door: "locked"', f0?.key === 'use:amb:drive' && /locked/.test(f0.label), JSON.stringify(f0));
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(300);
  check('E without the keys: a hint, not a ride', /Locked/.test(await hintText()) && !(await jr()).driving, await hintText());

  // the keys: on the duct ledge behind the accessible toilet
  await ev(`__acWorld.teleport(71.59, 10.1, 180, -29)`);
  await page.waitForTimeout(800);
  await shot('01-keys-hiding-place');
  const f1 = await focus();
  check('the keys are in sight behind the toilet', f1?.key === 'item:joyride-keys', JSON.stringify(f1));
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(600);
  check('E picks them up', (await jr()).holdingKeys, JSON.stringify(await jr()));

  // back at the door: in
  await ev(`__acWorld.teleport(${door.x}, ${door.z}, -90, -10)`);
  await page.waitForTimeout(600);
  const f2 = await focus();
  check('with the keys: "Get in and drive"', f2?.key === 'use:amb:drive' && /drive/.test(f2.label), JSON.stringify(f2));
  const doorOpens = () => page.waitForFunction(`__acWorld.joyride().door > 0.3`, undefined, { timeout: 5000 }).catch(() => undefined);
  const seated = () => page.waitForFunction(`__acWorld.joyride().phase === 'driving'`, undefined, { timeout: 8000 }).catch(() => undefined);
  await page.keyboard.press('KeyE');
  await doorOpens();
  const in0 = await jr();
  check('E: the door swings open and you start to climb in', in0.phase === 'boarding' && in0.door > 0.3 && !in0.driving, JSON.stringify({ phase: in0.phase, door: in0.door }));
  await shot('02a-climbing-in-door-open', 0);
  await page.waitForTimeout(700);
  await shot('02b-climbing-in-at-the-sill', 0);
  await seated();
  const in1 = await jr();
  check('…seated, the door shut behind you: driving', in1.driving && in1.door === 0, JSON.stringify({ phase: in1.phase, door: in1.door }));
  const snd = await ev<{ started: boolean; van: { running: boolean; loaded: boolean; rpm: number } | null; counts: Record<string, number> } | null>('__acSound.stats()');
  check('the engine’s recordings are loaded', !snd?.started || !!snd.van?.loaded);
  check('the engine starts (and idles)', !snd?.started || (!!snd.van?.running && snd.counts['van.start'] === 1 && snd.van.rpm > 500 && snd.van.rpm < 1600), JSON.stringify(snd && { started: snd.started, van: snd.van, start: snd.counts['van.start'] }));
  // lights and siren on Q; the horn is Space, and with the siren on it yelps instead
  const tone = async () => ((await ev<{ started: boolean; van: { siren: string | null } | null } | null>('__acSound.stats()')) ?? null)?.van?.siren ?? null;
  const heard = !!snd?.started;
  const q0 = { on: in1.siren, tone: await tone() };
  await page.keyboard.press('KeyQ');
  await page.waitForTimeout(250);
  const q1 = { on: (await jr()).siren, tone: await tone() };
  const bar = await ev<string>(`document.querySelector('.wl-drive:not([hidden])')?.textContent ?? ''`);
  await page.keyboard.down('Space');
  await page.waitForTimeout(200);
  const q2 = await tone();
  await page.keyboard.up('Space');
  await page.waitForTimeout(200);
  const q3 = await tone();
  await shot('02c-lights-and-siren', 0);
  await page.keyboard.press('KeyQ');
  await page.waitForTimeout(200);
  const q4 = { on: (await jr()).siren, tone: await tone() };
  check('Q: lights and siren on, and off again', !q0.on && q1.on && !q4.on && (!heard || (q0.tone === null && q1.tone === 'wail' && q4.tone === null)), JSON.stringify({ q0, q1, q4 }));
  check('the keys stay on screen, with the siren’s state', /Q Lights & siren ON/.test(bar), bar);
  check('Space with the siren on: it yelps while held', !heard || (q2 === 'yelp' && q3 === 'wail'), JSON.stringify({ q2, q3 }));
  const fOut = await focus();
  check('while driving, E means "get out"', fOut?.key === 'use:amb:out', JSON.stringify(fOut));
  await shot('02-in-the-cab-first-person', 500);
  await cam('third');
  await shot('03-third-person-parked', 800);

  // backing up into the building: the wall stops it (it never ends up indoors)
  const a0 = await jr();
  await hold(['KeyS'], 2500);
  const a = await jr();
  check('backing into the building: the wall stops it', a.z - a0.z > -1.2 && a.z + a.local.z0 > 24.0, `${a0.z.toFixed(2)} → ${a.z.toFixed(2)} (rear at ${(a.z + a.local.z0).toFixed(2)})`);

  // out of the bay (it faces the street, +z), through the driveway onto the street, then a left turn
  await hold(['KeyW'], 1800);
  const b = await jr();
  check('W drives it forward (out of the bay)', b.z - a.z > 2.5 && Math.abs(b.x - a.x) < 0.5, `${a.z.toFixed(2)} → ${b.z.toFixed(2)}`);
  await shot('04-driving-out');
  await hold(['KeyW'], 900);
  const b2 = await jr();
  check('…through the driveway and out onto the street', b2.z > 42, `z ${b2.z.toFixed(2)}`);
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyA');
  await page.waitForTimeout(700);
  const rev = await ev<{ van: { rpm: number } | null } | null>('__acSound.stats()');
  await page.waitForTimeout(800);
  await page.keyboard.up('KeyA');
  await page.keyboard.up('KeyW');
  const c = await jr();
  check('the steering wheel turns with A (top to the left)', (c.wheel ?? 0) < -0.3, `wheel ${c.wheel}`);
  check('the engine revs up under way, like a diesel (not past 2900 rpm)', !rev?.van || (rev.van.rpm > 1000 && rev.van.rpm < 2950), JSON.stringify(rev?.van));
  check('A steers it (heading changes, it turns, not slides)', Math.abs(c.headingDeg - b2.headingDeg) > 15, `${b2.headingDeg.toFixed(1)}° → ${c.headingDeg.toFixed(1)}°`);
  await shot('05-turning');
  await hold(['KeyS'], 900);
  await page.waitForTimeout(1500);
  check('S brakes it to a stop', Math.abs((await jr()).speed) < 1.5, JSON.stringify(await jr()));
  await shot('06-on-the-street');

  // the lawn: it drives over a planting island (up its curb, down the other side), not into it
  // (in the aisle, clear of the parked cars behind it, nose to the curb)
  const placed = await ev<boolean>('__acWorld.joyridePlace(62.5, 39.0, 0)');
  const l0 = await jr();
  check('placed facing the east perimeter lawn', placed && Math.abs(l0.z - 39) < 0.01, JSON.stringify({ x: l0.x, z: l0.z }));
  await hold(['KeyW'], 2600);
  const l = await jr();
  check('over the planting island and out onto the street', placed && l.z > 45, `z ${l0.z.toFixed(2)} → ${l.z.toFixed(2)}${l.lastHit ? ` (last hit ${l.lastHit.name || 'unnamed'})` : ''}`);
  await hold(['KeyS'], 900);
  await page.waitForTimeout(1200);

  // the road round the block: the street, the side roads, the service road behind the ED; the van fits
  // on each of them, and nowhere else off the lot (the grass behind the building, inside the garage, the
  // hedge between the lot and a side road)
  type Rect = { x0: number; z0: number; x1: number; z1: number };
  const [, street, westRd, eastRd, serviceRd] = (await ev<{ areas: Rect[] }>('__acWorld.joyrideObstacles()')).areas;
  const mid = (a: number, b: number) => (a + b) / 2;
  const fits = async (x: number, z: number, deg: number) => ev<boolean>(`__acWorld.joyridePlace(${x}, ${z}, ${deg})`);
  const onRoads = [await fits(mid(eastRd.x0, eastRd.x1), 10, 180), await fits(30, mid(serviceRd.z0, serviceRd.z1), -90), await fits(mid(westRd.x0, westRd.x1), 10, 0)];
  check('the van fits on the east road, the service road and the west road', onRoads.every(Boolean), JSON.stringify(onRoads));
  const offRoads = { grassBehind: await fits(40, -4, 90), garage: await fits(115, 15, 0), eastHedge: await fits(86, 20, 0), westHedge: await fits(-14.5, 20, 0) };
  check('…and not on the grass behind the building, in the garage or on the hedges', !Object.values(offRoads).some(Boolean), JSON.stringify(offRoads));
  // out on the road, across it: you step down beside the driver's door, can walk off, and get in again
  const parked = () => page.waitForFunction(`__acWorld.joyride().phase === 'parked' && __acWorld.joyride().door === 0`, undefined, { timeout: 5000 }).catch(() => undefined);
  for (const [label, x, z] of [['the street', 20, mid(street.z0, street.z1)], ['the service road', 30, mid(serviceRd.z0, serviceRd.z1)]] as const) {
    await fits(x, z, 40);
    await page.keyboard.press('KeyE');
    await parked();
    const at = await ev<{ x: number; z: number }>('__acWorld.state()');
    const beside = Math.hypot(at.x - x, at.z - z);
    await hold(['KeyS'], 900);
    const off = await ev<{ x: number; z: number }>('__acWorld.state()');
    await hold(['KeyW'], 900);
    await page.waitForTimeout(300);
    const f = await focus();
    await page.keyboard.press('KeyE');
    await seated();
    check(`${label}: out beside the van, walk off, back to its door and in again`, beside < 4 && Math.hypot(off.x - at.x, off.z - at.z) > 1 && (await jr()).driving, `${beside.toFixed(1)} m from the van, walked ${Math.hypot(off.x - at.x, off.z - at.z).toFixed(1)} m, ${JSON.stringify(f)}`);
  }

  // a lap, with the keys: out of the bay and the EMS driveway, east along the street, up the east road,
  // west along the service road, down the west road and east along the street back to the driveway.
  // A pure-pursuit driver: steer at a point 7 m ahead on the path, slow to 3 m/s for the corners.
  check('back in the bay for the lap', await fits(j0.x, j0.z, j0.headingDeg));
  await cam('third');
  // (the camera behind the van: placing it turned the van, not the camera)
  await ev(`__acWorld.look(${j0.headingDeg - 180}, -12)`);
  await page.waitForTimeout(600);
  const laneZ = street.z0 + (street.z1 - street.z0) * 0.65;
  const sZ = serviceRd.z0 + (serviceRd.z1 - serviceRd.z0) * 0.4;
  const eX = mid(eastRd.x0, eastRd.x1);
  const wX = mid(westRd.x0, westRd.x1);
  const path = [[j0.x, j0.z], [j0.x, laneZ], [eX, laneZ], [eX, sZ], [wX, sZ], [wX, laneZ], [j0.x, laneZ]];
  const legs = ['out of the driveway', 'east along the street', 'up the east road', 'west along the service road', 'down the west road', 'east along the street, back'];
  const reached = legs.map(() => Infinity);
  const shotLeg = legs.map(() => false);
  const down = new Set<string>();
  const press = async (k: string, on: boolean) => {
    if (on === down.has(k)) return;
    if (on) await page.keyboard.down(k);
    else await page.keyboard.up(k);
    if (on) down.add(k);
    else down.delete(k);
  };
  const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  let seg = 0;
  let lapS = Infinity;
  const lapT0 = Date.now();
  while (Date.now() - lapT0 < 150000) {
    const v = await jr();
    // progress: the nearest point on this segment or the next
    const proj = (i: number) => {
      const [ax, az] = path[i];
      const [bx, bz] = path[i + 1];
      const L = Math.hypot(bx - ax, bz - az);
      const t = Math.max(0, Math.min(1, ((v.x - ax) * (bx - ax) + (v.z - az) * (bz - az)) / (L * L)));
      return { t, d: Math.hypot(v.x - ax - (bx - ax) * t, v.z - az - (bz - az) * t), L };
    };
    if (seg + 1 < path.length - 1 && proj(seg + 1).d < proj(seg).d) seg++;
    const p = proj(seg);
    // each leg is reached at its middle
    const [mx, mz] = [mid(path[seg][0], path[seg + 1][0]), mid(path[seg][1], path[seg + 1][1])];
    reached[seg] = Math.min(reached[seg], Math.hypot(v.x - mx, v.z - mz));
    const [ex, ez] = path[path.length - 1];
    if (seg === path.length - 2 && Math.hypot(v.x - ex, v.z - ez) < 3) {
      lapS = (Date.now() - lapT0) / 1000;
      break;
    }
    // the point 7 m ahead along the path
    let ahead = 7 + p.t * p.L;
    let i = seg;
    while (i < path.length - 2 && ahead > Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1])) {
      ahead -= Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
      i++;
    }
    const sl = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
    const k = Math.min(1, ahead / sl);
    const tx = path[i][0] + (path[i + 1][0] - path[i][0]) * k;
    const tz = path[i][1] + (path[i + 1][1] - path[i][1]) * k;
    const err = wrap(Math.atan2(tx - v.x, tz - v.z) - (v.headingDeg * Math.PI) / 180);
    // A turns left (the heading grows), D right
    await press('KeyA', err > 0.05);
    await press('KeyD', err < -0.05);
    // slow for the next corner (the end of this segment), and while turning
    const toCorner = (1 - p.t) * p.L;
    const want = Math.abs(err) > 0.25 ? 3 : Math.min(9, 3 + Math.max(0, toCorner - 12) * 0.6);
    await press('KeyW', v.speed < want - 0.3);
    await press('KeyS', v.speed > want + 1.5);
    // a picture of each leg from behind, half way along it (steering keys up, so it holds its line)
    if (!shotLeg[seg] && p.t > 0.5 && Math.abs(err) < 0.1) {
      shotLeg[seg] = true;
      await press('KeyA', false);
      await press('KeyD', false);
      await shot(`08-lap-${seg + 1}-${legs[seg].replace(/[^a-z]+/g, '-').replace(/-$/, '')}`, 0);
    }
    await page.waitForTimeout(100);
  }
  for (const k of [...down]) await press(k, false);
  for (const [i, leg] of legs.entries()) check(`lap: ${leg} (passed within ${reached[i].toFixed(1)} m of its middle)`, reached[i] < 2.5);
  const lapEnd = await jr();
  check('lap: back at the driveway on the street within 150 s', lapS < 150, `${Number.isFinite(lapS) ? `${lapS.toFixed(1)} s` : 'not closed'}, van at ${lapEnd.x.toFixed(1)}, ${lapEnd.z.toFixed(1)}${lapEnd.lastHit ? ` (last hit ${lapEnd.lastHit.name || 'unnamed'})` : ''}`);
  await hold(['KeyS'], 1200);
  await page.waitForTimeout(1200);
  await shot('09-lap-closed');

  // out, on the street
  await page.keyboard.press('KeyE');
  await parked();
  const fin = await jr();
  const st = await ev<{ x: number; z: number }>('__acWorld.state()');
  const gap = Math.hypot(st.x - fin.x, st.z - fin.z);
  check('E: out and standing beside it, on the street', !fin.driving && gap < 4 && gap > 1.0 && st.z > 45, `${st.x.toFixed(2)}, ${st.z.toFixed(2)} vs van ${fin.x.toFixed(2)}, ${fin.z.toFixed(2)}`);
  check('the avatar is back (third person)', (await ev<{ visible: boolean }>('__acWorld.state()')).visible);
  await shot('07-out', 600);
  const sOff = await ev<{ started: boolean; van: { running: boolean } | null } | null>('__acSound.stats()');
  check('out: the engine is off', !sOff?.started || !sOff.van?.running, JSON.stringify(sOff?.van));

  // (the siren does not stay on in a parked van)
  check('out: lights and siren off', !(await jr()).siren);

  // back in the bay (third person: the door and you on the way in), the wheel from the seat, then out by
  // the driver's door: it swings open, you climb down, it shuts behind you
  await ev('__acWorld.joyridePlace(41.6, 28.6, 0)');
  await cam('first');
  await ev(`__acWorld.teleport(${door.x}, ${door.z}, -90, -10)`);
  await page.waitForTimeout(500);
  await page.keyboard.press('KeyE');
  await cam('third');
  await doorOpens();
  await shot('09a-third-person-climbing-in', 0);
  await shot('09b-third-person-at-the-sill', 700);
  await seated();
  check('in again (from the bay)', (await jr()).driving);
  await cam('first');
  await page.keyboard.down('KeyA');
  await shot('10-first-person-wheel-turned', 700);
  await page.keyboard.up('KeyA');
  await shot('11-first-person-wheel-straight', 900);
  await cam('third');
  await page.keyboard.press('KeyE');
  await doorOpens();
  const o0 = await jr();
  check('E: the door opens and you climb down', o0.phase === 'alighting' && o0.door > 0.3, JSON.stringify({ phase: o0.phase, door: o0.door }));
  await shot('08a-climbing-out', 300);
  await parked();
  const o1 = await jr();
  const st1 = await ev<{ x: number; z: number; visible: boolean }>('__acWorld.state()');
  check('…standing by the driver\'s door, the door shut', o1.phase === 'parked' && o1.door === 0 && st1.x > o1.x + 1.2 && Math.abs(st1.z - (o1.z + 1.4)) < 0.3 && st1.visible, JSON.stringify({ phase: o1.phase, door: o1.door, at: [st1.x, st1.z], van: [o1.x, o1.z] }));
  check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();

  // Orientation Day: the keys are hidden there too, and the ambulance is back in its bay
  const od = await h.browser.newPage({ viewport: { width: 1600, height: 900 } });
  await od.goto(`${h.url}/?debug=1`);
  await od.waitForSelector('.menu-maps .map-card', { timeout: 60000 });
  await od.click('text=Orientation Day');
  await od.click('button.start');
  await od.waitForSelector('.hud-clock', { timeout: 60000 });
  await od.waitForTimeout(4000);
  const jo = await od.evaluate('__acWorld.joyride()') as Jr;
  check('orientation day: keys hidden, ambulance parked', jo.enabled && jo.keys && !jo.holdingKeys && !jo.driving && Math.abs(jo.x - j0.x) < 0.01 && Math.abs(jo.z - j0.z) < 0.01, JSON.stringify(jo));
  await od.close();
} finally {
  await h.close();
}
process.exit(h.failed() ? 1 : 0);
