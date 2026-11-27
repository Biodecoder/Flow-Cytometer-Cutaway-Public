import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { Box3, Matrix4, Vector3 } from 'three';
import ports from '../src/engine/fluid-ports.json';
import paths from '../public/models/paths.json';
import { fluidLines } from '../src/scene/views';

// Measure the exported hardware independently of the Blender script. A physical
// port fitting is symmetric around its tube, so its bounds locate its center.
it('places the ends of the liquid paths inside the four exported port fittings', () => {
  const bytes = readFileSync('public/models/cytometer.glb');
  const gltf = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
  const lines = fluidLines(paths);
  const positions = [...lines.sample, ...lines.sheath];
  const fits = ['filterIn', 'filterOut', 'valveIn', 'valveOut'] as const;
  for (const name of fits) {
    const node = gltf.nodes.find((n: { name: string }) => n.name === 'port_' + name);
    const matrix = new Matrix4();
    if (node.matrix) matrix.fromArray(node.matrix);
    else matrix.makeTranslation(...((node.translation ?? [0, 0, 0]) as [number, number, number]));
    const bounds = new Box3();
    for (const p of gltf.meshes[node.mesh].primitives) {
      const a = gltf.accessors[p.attributes.POSITION];
      bounds.union(new Box3(new Vector3().fromArray(a.min), new Vector3().fromArray(a.max)));
    }
    // Fittings rotate around their centered pivot. Their center is invariant.
    const middle = bounds.getCenter(new Vector3()).applyMatrix4(matrix);
    const port = new Vector3().fromArray(ports[name]);
    expect(positions.some((x) => new Vector3().fromArray(x).distanceTo(port) < 1e-6)).toBe(true);
    // The tightest inspection camera fits 2.05 × 1.34 world units. Orthographic
    // projection cannot increase Euclidean distance times this pixel scale.
    expect(middle.distanceTo(port) * Math.min(1440 / 2.05, 900 / 1.34)).toBeLessThan(2);
  }
});
