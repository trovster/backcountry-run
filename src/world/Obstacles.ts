import { placements, PLACEMENT_CHUNK } from './Placements'
import { featureWalls } from './Features'
import { FENCE, fencePosts } from './Fences'
import type { World } from './World'

/** A solid vertical cylinder: centre, radius and the world height of its top. */
export interface Collider { x: number; z: number; r: number; top: number }
/**
 * Solid scenery by prop kind (0 pine, 1 tall pine, 2 aspen, 3 granite, 4 scrub), per unit of `scale`.
 * r: trunk or rock footprint radius (m); h: height of the top above the ground (the crown, so a big jump can clear it). null = passable.
 * Pines are 9 and 12 m cones, the aspen a 4.5 m trunk under its crown (see Props.ts).
 * The granite is an ico-sphere of radius 1.3, flattened to 0.68 high, sunk 0.08 into the ground (see Props.ts).
 */
export const SOLID: ({ r: number; h: number } | null)[] = [
  { r: 0.3, h: 9 }, { r: 0.3, h: 12 }, { r: 0.28, h: 7 }, { r: 1.2, h: 0.6 }, null,
]
/** A solid rail: a capsule of radius r along (x0, z0) to (x1, z1), between heights lo and hi. Bridge rails, tunnel walls and fences. */
export interface Wall { x0: number; z0: number; x1: number; z1: number; r: number; lo: number; hi: number }
const MAX_CHUNKS = 64
const dist2 = (w: Wall, x: number, z: number) => {
  const dx = w.x1 - w.x0, dz = w.z1 - w.z0, t = Math.max(0, Math.min(1, ((x - w.x0) * dx + (z - w.z0) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(x - w.x0 - dx * t, z - w.z0 - dz * t)
}

/** Per-chunk collider cache over the deterministic scenery placements. */
export class Obstacles {
  private cache = new Map<number, Collider[]>()
  private fences = new Map<number, Wall[]>()
  private features?: Wall[]
  private world: World
  constructor(world: World) { this.world = world }

  private chunk(cx: number, cz: number) {
    const key = cz * 100003 + cx
    let list = this.cache.get(key)
    if (!list) {
      list = []
      for (const p of placements(this.world, cx, cz)) {
        const s = SOLID[p.kind]
        if (s) list.push({ x: p.x, z: p.z, r: s.r * p.scale, top: p.y + s.h * p.scale })
      }
      if (this.cache.size >= MAX_CHUNKS) this.cache.delete(this.cache.keys().next().value!)
      this.cache.set(key, list)
    }
    return list
  }

  /** Colliders whose footprint comes within `reach` of (x, z), appended to a cleared `out`. */
  near(x: number, z: number, reach: number, out: Collider[] = []) {
    out.length = 0
    for (let cz = Math.floor((z - reach) / PLACEMENT_CHUNK); cz <= Math.floor((z + reach) / PLACEMENT_CHUNK); cz++)
      for (let cx = Math.floor((x - reach) / PLACEMENT_CHUNK); cx <= Math.floor((x + reach) / PLACEMENT_CHUNK); cx++)
        for (const c of this.chunk(cx, cz)) if (Math.hypot(c.x - x, c.z - z) < reach + c.r) out.push(c)
    return out
  }

  /** Fence rails starting in this chunk: one wall per rail span, following the same posts as the mesh. */
  private fence(cx: number, cz: number) {
    const key = cz * 100003 + cx
    let list = this.fences.get(key)
    if (!list) {
      list = []
      for (const p of fencePosts(cx, cz)) if (p.rail) {
        const z1 = p.z + FENCE.spacing, y0 = this.world.heightAt(p.x, p.z), y1 = this.world.heightAt(p.x, z1), x = p.x + FENCE.railOffset
        list.push({ x0: x, z0: p.z, x1: x, z1, r: FENCE.railRadius, lo: Math.min(y0, y1) - 0.3, hi: Math.max(y0, y1) + 1.4 })
      }
      if (this.fences.size >= MAX_CHUNKS) this.fences.delete(this.fences.keys().next().value!)
      this.fences.set(key, list)
    }
    return list
  }

  /** Walls whose capsule comes within `reach` of (x, z), appended to a cleared `out`. */
  wallsNear(x: number, z: number, reach: number, out: Wall[] = []) {
    out.length = 0
    const span = reach + FENCE.spacing // a rail starts in the chunk of its first post and runs on up to `spacing` metres
    for (let cz = Math.floor((z - span) / PLACEMENT_CHUNK); cz <= Math.floor((z + span) / PLACEMENT_CHUNK); cz++)
      for (let cx = Math.floor((x - span) / PLACEMENT_CHUNK); cx <= Math.floor((x + span) / PLACEMENT_CHUNK); cx++)
        for (const w of this.fence(cx, cz)) if (dist2(w, x, z) < reach + w.r) out.push(w)
    this.features ??= this.world.features.flatMap(featureWalls)
    for (const w of this.features) if (dist2(w, x, z) < reach + w.r) out.push(w)
    return out
  }
}
