import { clamp, lerp } from './Noise'

export interface RiverPoint { x: number; z: number; waterY: number }
export interface River { name: string; width: number; points: RiverPoint[] }
export const LAKE = { x: 890, z: -460, rx: 235, rz: 290, waterY: 3 }

/** Fixed drainage routes. Each sample carries its own downhill water elevation. */
export function createRivers(): River[] {
  const route = (name: string, width: number, points: number[][], top: number, bottom: number): River => ({
    name, width, points: points.map(([x, z], i) => ({ x: x!, z: z!, waterY: lerp(top, bottom, i / (points.length - 1)) })),
  })
  return [
    route('Willow River', 17, [[-1930, 580], [-1400, 480], [-900, 270], [-450, 280], [0, 340], [420, 275], [800, 80], [890, -220]], 16, 3),
    route('East Fork', 14, [[1450, 1900], [1230, 1400], [1390, 950], [1150, 500], [800, 80]], 29, 5),
    route('South Creek', 13, [[-1750, -1600], [-1160, -1230], [-500, -1100], [180, -900], [700, -630]], 15, 3),
  ]
}

export function riverSample(river: River, x: number, z: number) {
  let distance = Infinity, waterY = 0
  for (let i = 1; i < river.points.length; i++) {
    const a = river.points[i - 1]!, b = river.points[i]!
    const dx = b.x - a.x, dz = b.z - a.z
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz), 0, 1)
    const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t)
    if (d < distance) { distance = d; waterY = lerp(a.waterY, b.waterY, t) }
  }
  return { distance, waterY }
}
