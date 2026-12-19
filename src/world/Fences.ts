import { PLACEMENT_CHUNK } from './Placements'

/** Roadside timber fence: the single source for the fence mesh (Verge.ts) and its colliders (Obstacles.ts). */
export const FENCE = { spacing: 4, offset: 7, from: 12, to: 288, openFrom: 48, openTo: 96, eastFrom: 182, railRadius: 0.13, railOffset: 0.02 }
/** A post at (x, z); `rail` when a two-bar rail runs on to the next post, `spacing` metres along +z. Gaps between runs stay open. */
export interface FencePost { x: number; z: number; rail: boolean }
export function fencePosts(cx: number, cz: number) {
  const posts: FencePost[] = []
  if (cx !== -1 && cx !== 0) return posts
  const x = cx < 0 ? -FENCE.offset : FENCE.offset
  for (let z = cz * PLACEMENT_CHUNK; z < (cz + 1) * PLACEMENT_CHUNK; z += FENCE.spacing) {
    if (z < FENCE.from || z > FENCE.to || (z > FENCE.openFrom && z < FENCE.openTo) || (cx === 0 && z < FENCE.eastFrom)) continue
    posts.push({ x, z, rail: z !== FENCE.openFrom && z !== FENCE.to })
  }
  return posts
}
