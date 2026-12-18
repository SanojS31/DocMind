import { IcosahedronGeometry, Vector3, type BufferGeometry } from "three";

/** Integer lattice point → repeatable pseudo-random value in [0, 1). */
function latticeValue(x: number, y: number, z: number, seed: number): number {
  let h = seed ^ Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(z, 0x61c88647);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Smooth 3D value noise in [-1, 1]: lattice values blended with a smoothstep across each cell. */
export function valueNoise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const w = smooth(z - zi);
  const c = (dx: number, dy: number, dz: number) => latticeValue(xi + dx, yi + dy, zi + dz, seed);

  const front = lerp(lerp(c(0, 0, 0), c(1, 0, 0), u), lerp(c(0, 1, 0), c(1, 1, 0), u), v);
  const back = lerp(lerp(c(0, 0, 1), c(1, 0, 1), u), lerp(c(0, 1, 1), c(1, 1, 1), u), v);
  return lerp(front, back, w) * 2 - 1;
}

/** How far vertices slide along the sphere, relative to its radius. */
const SLIDE = 0.07;

/**
 * A round, faceted crystal: a subdivided icosahedron whose vertices slide along the sphere, so the
 * facets differ in size and angle while every corner stays at the same radius. The geometry is
 * non-indexed, so the recomputed normals are per face and every facet catches light on its own.
 */
export function createCrystalGeometry(seed = 7): BufferGeometry {
  const geometry = new IcosahedronGeometry(1, 3);
  const position = geometry.getAttribute("position");
  const p = new Vector3();
  const slide = new Vector3();

  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    const [x, y, z] = [p.x * 2.7, p.y * 2.7, p.z * 2.7];
    slide.set(
      valueNoise3(x, y, z, seed),
      valueNoise3(x, y, z, seed + 1),
      valueNoise3(x, y, z, seed + 2),
    );
    p.addScaledVector(slide, SLIDE).normalize();
    position.setXYZ(i, p.x, p.y, p.z);
  }

  geometry.computeVertexNormals();
  return geometry;
}
