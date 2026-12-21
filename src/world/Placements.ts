import { hash, mulberry32, noise } from './Noise'
import { Surface } from './Roads'
import { inside } from './Features'
import { KICKERS } from './Terrain'
import type { World } from './World'

/** Kept free of rendering code so the physics (and the generation worker) can use it; a test pins it to CHUNK_SIZE. */
export const PLACEMENT_CHUNK = 128
export interface PropPlacement { kind: number; x: number; y: number; z: number; yaw: number; scale: number }
export function placements(world: World, cx: number, cz: number) {
  const rng = mulberry32(Math.floor(hash(cx, cz, world.seed) * 4294967295)), result: PropPlacement[] = []
  for (let i = 0; i < 83; i++) {
    const x = (cx + rng()) * PLACEMENT_CHUNK, z = (cz + rng()) * PLACEMENT_CHUNK
    const surface = world.surfaceAt(x, z), chance = rng()
    const grove = noise(x / 54, z / 54, world.seed + 6)
    const kind = chance < .13 ? 3 : chance < .34 ? 4 : chance < .54 ? 2 : chance < .80 ? 0 : 1
    const yaw = rng() * Math.PI * 2, scale = .58 + rng() * .97
    if (Math.hypot(x,z) < 13 || (surface !== Surface.Grass && surface !== Surface.Rock) || world.normalAt(x, z).y < .84) continue
    if (world.features.some(f => inside(f, x, z, 10))) continue
    // Keep each kicker's run-up (60 m) and landing (120 m past the ramp, driving north) clear of trees and rocks.
    if (KICKERS.some(k => Math.abs(x - k.x) < k.width && z > k.z - k.length / 2 - 60 && z < k.z + k.length / 2 + 120)) continue
    if (kind < 3 && (grove < -.24 || surface === Surface.Rock)) continue
    if (kind < 4 && [[3,0],[-3,0],[0,3],[0,-3]].some(([dx,dz]) => world.surfaceAt(x+dx!,z+dz!) >= Surface.Water)) continue
    result.push({ kind, x, z, y: world.heightAt(x, z), yaw, scale })
  }
  return result
}
