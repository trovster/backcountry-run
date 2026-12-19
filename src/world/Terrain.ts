import { clamp, fbm, lerp, noise, smooth } from './Noise'
import { LAKE, riverSample } from './Rivers'
import type { River } from './Rivers'
import { Surface } from './Roads'
import type { Road } from './Roads'
import { floorAt, localPoint } from './Features'
import type { Feature } from './Features'

export const MAP_SIZE = 4000
export const HALF_MAP = MAP_SIZE / 2
export const CELL = 2
export const GRID = MAP_SIZE / CELL + 1
export const SPAWN_Y = 12
export const KICKERS = [{ x: 90, z: 140, width: 24, length: 30, height: 5.5 }, { x: -720, z: -450, width: 30, length: 36, height: 6 }]

export function baseHeight(x: number, z: number, seed: number) {
  const edge = HALF_MAP - Math.max(Math.abs(x), Math.abs(z))
  const hills = SPAWN_Y + fbm(x / 380, z / 380, seed) * 17 + noise(x / 100, z / 100, seed + 22) * 2.5
  const ring = smooth(275, 30, edge) * (155 + (1 - Math.abs(fbm(x / 160, z / 160, seed + 90))) * 75)
  return hills + ring
}

/** Bilinear sampling is shared by terrain queries and mesh generation. */
export function sampleHeight(heights: Float32Array, x: number, z: number) {
  const gx = clamp((x + HALF_MAP) / CELL, 0, GRID - 1), gz = clamp((z + HALF_MAP) / CELL, 0, GRID - 1)
  const ix = Math.min(GRID - 2, Math.floor(gx)), iz = Math.min(GRID - 2, Math.floor(gz))
  const tx = gx - ix, tz = gz - iz, k = iz * GRID + ix
  return lerp(lerp(heights[k]!, heights[k + 1]!, tx), lerp(heights[k + GRID]!, heights[k + GRID + 1]!, tx), tz)
}

function visit(heights: Float32Array, x0: number, z0: number, x1: number, z1: number, fn: (x: number, z: number, i: number, y: number) => void) {
  const a = clamp(Math.floor((x0 + HALF_MAP) / CELL), 0, GRID - 1), b = clamp(Math.ceil((x1 + HALF_MAP) / CELL), 0, GRID - 1)
  const c = clamp(Math.floor((z0 + HALF_MAP) / CELL), 0, GRID - 1), d = clamp(Math.ceil((z1 + HALF_MAP) / CELL), 0, GRID - 1)
  for (let iz = c; iz <= d; iz++) for (let ix = a; ix <= b; ix++) {
    const i = iz * GRID + ix
    fn(ix * CELL - HALF_MAP, iz * CELL - HALF_MAP, i, heights[i]!)
  }
}

export function bakeTerrain(seed: number) {
  const heights = new Float32Array(GRID * GRID)
  // Sample noise at 8 m, then upsample. The collision grid remains 2 m for carving and features.
  const coarseSize = MAP_SIZE / 8 + 1, coarse = new Float32Array(coarseSize * coarseSize)
  for (let z = 0; z < coarseSize; z++) for (let x = 0; x < coarseSize; x++) coarse[z * coarseSize + x] = baseHeight(x * 8 - HALF_MAP, z * 8 - HALF_MAP, seed)
  for (let z = 0; z < GRID; z++) for (let x = 0; x < GRID; x++) {
    const cx = Math.min(coarseSize - 2, Math.floor(x / 4)), cz = Math.min(coarseSize - 2, Math.floor(z / 4))
    const tx = x / 4 - cx, tz = z / 4 - cz, k = cz * coarseSize + cx
    heights[z * GRID + x] = lerp(lerp(coarse[k]!, coarse[k + 1]!, tx), lerp(coarse[k + coarseSize]!, coarse[k + coarseSize + 1]!, tx), tz)
  }
  return heights
}

export function finishTerrain(heights: Float32Array, seed: number, rivers: River[], roads: Road[], features: Feature[]) {
  const surfaces = new Uint8Array(GRID * GRID)
  const water = new Float32Array(GRID * GRID).fill(-1000)
  for (const river of rivers) for (let j = 1; j < river.points.length; j++) {
    const a = river.points[j - 1]!, b = river.points[j]!, pad = river.width + 28
    const segment = { ...river, points: [a, b] }
    visit(heights, Math.min(a.x, b.x) - pad, Math.min(a.z, b.z) - pad, Math.max(a.x, b.x) + pad, Math.max(a.z, b.z) + pad, (x, z, i, y) => {
      const { distance: d, waterY } = riverSample(segment, x, z)
      if (d > pad) return
      const half = river.width / 2
      const bed = waterY - 1.55 + Math.min(1, d / half) ** 2 * 1.55 + Math.max(0, d - half) * .17
      const bank = lerp(bed, Math.max(waterY + 1, y), smooth(half + 4, pad, d))
      // At confluences preserve the deeper of the channels.
      heights[i] = water[i]! > -100 ? Math.min(y, bank) : bank
      if (d < half + 4) water[i] = Math.max(water[i]!, waterY)
    })
  }
  visit(heights, LAKE.x - LAKE.rx - 40, LAKE.z - LAKE.rz - 40, LAKE.x + LAKE.rx + 40, LAKE.z + LAKE.rz + 40, (x, z, i, y) => {
    const d = Math.hypot((x - LAKE.x) / LAKE.rx, (z - LAKE.z) / LAKE.rz)
    if (d > 1.15) return
    const bank = lerp(LAKE.waterY - 3.5 + d * d * 3.5, y, smooth(1, 1.15, d))
    heights[i] = water[i]! > -100 ? Math.min(y, bank) : bank
    if (d < 1.025) water[i] = LAKE.waterY
  })
  // Dirt ford at the lake trail, shallow enough to drive through.
  visit(heights, 750, 35, 845, 105, (x, z, i, y) => {
    const influence = (1 - smooth(10, 35, Math.abs(z - 70))) * (1 - smooth(32, 48, Math.abs(x - 797)))
    if (water[i]! > y) heights[i] = lerp(y, water[i]! - 0.45, influence)
  })
  for (let z = 0; z < GRID; z++) for (let x = 0; x < GRID; x++) {
    const i = z * GRID + x, y = heights[i]!, wx = x * CELL - HALF_MAP, wz = z * CELL - HALF_MAP
    const dx = Math.abs(heights[z * GRID + Math.min(GRID - 1, x + 1)]! - y) / CELL
    const dz = Math.abs(heights[Math.min(GRID - 1, z + 1) * GRID + x]! - y) / CELL
    const wet = water[i]! > -100
    surfaces[i] = wet && y < water[i]! ? Surface.Water
      : y > 65 || dx * dx + dz * dz > 0.38 ? Surface.Rock
      : wet ? Surface.Sand
      : noise(wx / 75, wz / 75, seed + 49) > 0.49 && y < 19 ? Surface.Mud : Surface.Grass
  }
  // Stamp tracks segment by segment, with a 5 m shoulder blend. Each segment uses a linear grade.
  for (const road of roads) for (let j = 1; j < road.points.length; j++) {
    const a = road.points[j - 1]!, b = road.points[j]!, pad = road.width / 2 + 5
    const crossesWater = water[Math.round((a.z + HALF_MAP) / CELL) * GRID + Math.round((a.x + HALF_MAP) / CELL)]! > -100
    const dx = b.x - a.x, dz = b.z - a.z, len = dx * dx + dz * dz
    visit(heights, Math.min(a.x, b.x) - pad, Math.min(a.z, b.z) - pad, Math.max(a.x, b.x) + pad, Math.max(a.z, b.z) + pad, (x, z, i, y) => {
      const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (len || 1), 0, 1)
      const d = Math.hypot(x - a.x - t * dx, z - a.z - t * dz)
      if (d > pad || water[i]! > -100 || crossesWater) return
      // Keep the profile near a ford on the banks so the spline cannot dam the stream.
      if (Math.abs(y - lerp(a.y,b.y,t)) > 3) return
      heights[i] = lerp(y, lerp(a.y, b.y, t), 1 - smooth(road.width / 2, pad, d))
      if (d < road.width / 2) surfaces[i] = road.surface
    })
  }
  for (const f of features) {
    const pad = f.kind === 'bridge' ? 65 : 90
    visit(heights, f.x - 80, f.z - f.halfLength - pad, f.x + 80, f.z + f.halfLength + pad, (x, z, i, y) => {
      const p = localPoint(f, x, z), across = Math.abs(p.across), along = Math.abs(p.along)
      if (f.kind === 'bridge') {
        const floor = floorAt(f, p.along)
        // Under the deck the ground is held 0.4 m below the walking surface, so it never pokes through or fights the deck top.
        const under = along < f.halfLength ? 1 - smooth(f.halfWidth, f.halfWidth + 4, across) : 0
        if (along < f.halfLength - 3) { heights[i] = lerp(y, Math.min(y, floor - 0.4), under); return } // river bed stays under the deck
        const blend = (1 - smooth(f.halfWidth - 1, f.halfWidth + 6, across)) * (1 - smooth(f.halfLength, f.halfLength + 55, along))
        heights[i] = lerp(y, floor, blend)
        if (under) heights[i] = lerp(heights[i]!, Math.min(heights[i]!, floor - 0.4), under)
        if (across < f.halfWidth - 1 && blend > 0.5) surfaces[i] = Surface.Tarmac
      } else {
        const mound = Math.max(0, 1 - (p.across / 65) ** 2) * (1 - smooth(f.halfLength - 7, f.halfLength + 25, along))
        if (mound > 0) {
          heights[i] = Math.max(y, f.y + mound * 19)
          if (along < f.halfLength) surfaces[i] = Surface.Grass
        }
        // Flat, dry approach to each opening, cut level through the mound until it has died away (halfLength + 25), so the
        // road has no hump at the portal, then eased back to the land over 60 m (like fitRoad) so there's no crest to launch
        // off into the mouth. The single-valued heightfield is above the tube inside.
        if (along >= f.halfLength && across < f.halfWidth + 8) {
          const blend = (1 - smooth(f.halfWidth - 1, f.halfWidth + 8, across)) * (1 - smooth(f.halfLength + 25, f.halfLength + 85, along))
          heights[i] = lerp(heights[i]!, f.y, blend)
          if (across < f.halfWidth) surfaces[i] = Surface.Tarmac
        }
      }
    })
  }
  for (const k of KICKERS) {
    const base = sampleHeight(heights, k.x, k.z - k.length / 2)
    visit(heights, k.x - k.width, k.z - k.length / 2 - 12, k.x + k.width, k.z + k.length / 2 + 12, (x, z, i, y) => {
      const t = (z - (k.z - k.length / 2)) / k.length
      const ramp = t < 0.8 ? smooth(0, 0.8, t) : 1 - smooth(0.8, 1, t)
      const blend = (1 - smooth(k.width * 0.5, k.width, Math.abs(x - k.x)))
        * smooth(-12, 0, t * k.length) * (1 - smooth(0,12,(t-1)*k.length))
      heights[i] = lerp(y, base + ramp * k.height, blend)
      if (blend > 0.4) surfaces[i] = Surface.Dirt
    })
  }
  // One deliberate mud hollow, easy to find west of spawn.
  visit(heights, -200, -120, -85, 40, (x, z, i) => {
    if (Math.hypot((x + 142) / 55, (z + 40) / 75) < 1) surfaces[i] = Surface.Mud
  })
  visit(heights, -65, -65, 65, 65, (x, z, i, y) => {
    const d = Math.hypot(x, z)
    heights[i] = lerp(SPAWN_Y, y, smooth(30, 65, d))
    if (d < 30 && surfaces[i] !== Surface.Tarmac) surfaces[i] = Surface.Grass
    water[i] = -1000
  })
  return { heights, surfaces, water }
}
