import { clamp, lerp } from './Noise'

export const Surface = { Grass: 0, Mud: 1, Rock: 2, Sand: 3, Water: 4, Tarmac: 5, Dirt: 6 } as const
export type SurfaceId = typeof Surface[keyof typeof Surface]
export const SURFACE_NAMES = ['Grass', 'Mud', 'Rock', 'Sand', 'Water', 'Tarmac', 'Dirt'] as const
export interface RoadPoint { x: number; z: number; y: number }
export interface Road { circuit?: boolean; name: string; width: number; surface: SurfaceId; points: RoadPoint[] }

function spline(a: number, b: number, c: number, d: number, t: number) {
  return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)
}

export function createRoads(heightAt: (x: number, z: number) => number): Road[] {
  const make = (name: string, width: number, surface: SurfaceId, controls: number[][]): Road => {
    const points: RoadPoint[] = []
    for (let i = 0; i < controls.length - 1; i++) {
      const a = controls[Math.max(0, i - 1)]!, b = controls[i]!, c = controls[i + 1]!, d = controls[Math.min(controls.length - 1, i + 2)]!
      const n = Math.ceil(Math.hypot(c[0]! - b[0]!, c[1]! - b[1]!) / 8)
      for (let j = 0; j < n; j++) {
        const t = j / n
        const x = spline(a[0]!, b[0]!, c[0]!, d[0]!, t), z = spline(a[1]!, b[1]!, c[1]!, d[1]!, t)
        points.push({ x, z, y: heightAt(x, z) })
      }
    }
    const last = controls.at(-1)!
    points.push({ x: last[0]!, z: last[1]!, y: heightAt(last[0]!, last[1]!) })
    // A 120 m smoothing window keeps the road's grade gentle through rolling terrain.
    const profile = points.map((_, i) => {
      let sum = 0, count = 0
      for (let j = Math.max(0, i - 8); j <= Math.min(points.length - 1, i + 8); j++) { sum += points[j]!.y; count++ }
      return sum / count
    })
    points.forEach((p, i) => { p.y = profile[i]! })
    return { name, width, surface, points }
  }
  return [
    make('Valley Loop', 8, Surface.Tarmac, [[0, -160], [0, 0], [0, 200], [0, 340], [0, 460], [-250, 580], [-480, 642], [-480, 684], [-480, 800], [-480, 916], [-480, 958], [-850, 1050], [-1100, 600], [-850, 50], [-450, -250], [0, -160]]),
    make('Lakeside Trail', 7, Surface.Dirt, [[4.4, 65], [95, 55], [280, -100], [570, -130], [790, 70], [1020, 120], [1220, -240], [1210, -780], [650, -920], [100, -600], [0, -160]]),
    make('High Meadow', 6, Surface.Dirt, [[-850, 50], [-1140, -380], [-880, -800], [-350, -650], [100, -600]]),
  ]
}

export function roadSample(road: Road, x: number, z: number) {
  let distance = Infinity, y = 0
  for (let i = 1; i < road.points.length; i++) {
    const a = road.points[i - 1]!, b = road.points[i]!
    if (Math.min(a.x, b.x) - 20 > x || Math.max(a.x, b.x) + 20 < x || Math.min(a.z, b.z) - 20 > z || Math.max(a.z, b.z) + 20 < z) continue
    const dx = b.x - a.x, dz = b.z - a.z
    const t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1), 0, 1)
    const dist = Math.hypot(x - a.x - t * dx, z - a.z - t * dz)
    if (dist < distance) { distance = dist; y = lerp(a.y, b.y, t) }
  }
  return { distance, y }
}
