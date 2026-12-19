/** The ambulance's sounds (client/src/audio/vanSound.ts): the gearbox revs like a heavy diesel, the siren's range. */
import { expect, it } from 'vitest';
import { Gearbox, REDLINE, sirenSweep } from '../client/src/audio/vanSound';

it('floored to top speed, the gearbox shifts up below the red line and settles to a calm cruise', () => {
  const g = new Gearbox();
  const dt = 1 / 30;
  let top = 0;
  for (let t = 0, v = 0; t < 6; t += dt) {
    v = Math.min(20, v + 7 * dt);
    g.step(v, v < 20 ? 1 : 0.28, false, dt);
    top = Math.max(top, g.rpm);
  }
  expect(top).toBeLessThanOrEqual(REDLINE);
  expect(g.gear).toBeGreaterThan(3);
  expect(g.rpm).toBeLessThan(2100);
});

it('the siren wails between 715 and 1720 Hz, and its loop joins up', () => {
  const s = sirenSweep('wail', 8000);
  expect(Math.min(...s)).toBeCloseTo(715, -1);
  expect(Math.max(...s)).toBeCloseTo(1720, -1);
  expect(Math.abs(s[0] - s[s.length - 1])).toBeLessThan(5);
});
