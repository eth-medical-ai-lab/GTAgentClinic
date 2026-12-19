import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import { PlayerController } from '../client/src/world/controls';

it('keeps the third-person boom clear when both rays point toward the same wall', () => {
  const dom = Object.assign(new EventTarget(), { classList: { remove() {}, toggle() {} } });
  const wall = new Box3(new Vector3(0, 0, -10), new Vector3(0.12, 3, 10));
  const camera = new PerspectiveCamera(72, 16 / 9, 0.05, 260);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', new EventTarget());
  try {
    const player = new PlayerController(dom as unknown as HTMLElement, camera, [wall], [wall],
      { minX: -10, maxX: 10, minZ: -10, maxZ: 10 },
      { onCycleCamera() {}, onInteractKey() {}, onClick() {} });
    try {
      player.walls = [wall];
      player.pos.set(-0.3, 0);
      player.setMode('third');
      player.yaw = Math.PI / 4;
      player.pitch = 0;
      player.update(1 / 60);

      const halfHeight = camera.near * Math.tan(camera.fov * Math.PI / 360);
      const nearPlaneReach = Math.hypot(camera.near, halfHeight, halfHeight * camera.aspect);
      expect(camera.position.x + nearPlaneReach).toBeLessThan(wall.min.x);
    } finally {
      player.dispose();
    }
  } finally {
    vi.unstubAllGlobals();
  }
});
