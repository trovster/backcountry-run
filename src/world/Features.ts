import type { Road } from './Roads'
import { roadSample } from './Roads'
import { riverSample } from './Rivers'
import type { River } from './Rivers'
import { lerp } from './Noise'
import type { Wall } from './Obstacles'

export interface Feature {
  kind: 'bridge' | 'tunnel'
  name: string
  x: number
  z: number
  yaw: number
  halfWidth: number
  halfLength: number
  y: number
  grade: number
}

export function localPoint(f: Feature, x: number, z: number) {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw)
  return { across: (x - f.x) * c - (z - f.z) * s, along: (x - f.x) * s + (z - f.z) * c }
}
export function floorAt(f: Feature, along: number) { return f.y + f.grade * along }
export function inside(f: Feature, x: number, z: number, margin = 0) {
  const p = localPoint(f, x, z)
  return Math.abs(p.across) <= f.halfWidth + margin && Math.abs(p.along) <= f.halfLength + margin
}

/** Solid rails (bridge) or side walls (tunnel) along both edges, as capsules in the world. Same dimensions as FeatureMesh. */
export function featureWalls(f: Feature): Wall[] {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw), bridge = f.kind === 'bridge'
  const across = bridge ? f.halfWidth - 0.12 : f.halfWidth
  return [-1, 1].map(side => {
    const end = (along: number) => ({ x: f.x + side * across * c + along * s, z: f.z - side * across * s + along * c })
    const a = end(-f.halfLength), b = end(f.halfLength)
    return { x0: a.x, z0: a.z, x1: b.x, z1: b.z, r: bridge ? 0.15 : 0.21, lo: f.y - (bridge ? 0.4 : 0.5), hi: f.y + (bridge ? 1.2 : 3) }
  })
}

const FIT = 60 // metres over which the road eases back to its natural line beyond a bridge or tunnel
/** Put the road on the feature's axis and level with its floor for the whole span, easing back to the natural road over FIT metres. */
export function fitRoad(road: Road, f: Feature) {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw)
  for (const p of road.points) {
    const { across, along } = localPoint(f, p.x, p.z), out = Math.abs(along) - f.halfLength
    if (Math.abs(across) > 40 || out >= FIT) continue
    const t = Math.min(1, Math.max(0, out / FIT)), k = t * t * (3 - 2 * t), a = across * k
    p.x = f.x + a * c + along * s; p.z = f.z - a * s + along * c; p.y = lerp(floorAt(f, along), p.y, k)
  }
}

/** Features are posed from the road: the bridge sits where Valley Loop crosses the Willow River, along the road's approach heading (the road bends after the river). */
export function createFeatures(road: Road, rivers: River[]): Feature[] {
  let best = 0, distance = Infinity
  road.points.forEach((p, i) => {
    if (Math.hypot(p.x, p.z - 340) > 60) return
    const d = riverSample(rivers[0]!, p.x, p.z).distance
    if (d < distance) { distance = d; best = i }
  })
  const a = road.points[Math.max(0, best - 8)]!, mid = road.points[best]!, b = mid
  const bridge: Feature = { kind: 'bridge', name: 'Willow Bridge', x: mid.x, z: mid.z, yaw: Math.atan2(b.x - a.x, b.z - a.z), halfWidth: 5.1, halfLength: 37, y: Math.max(13, mid.y), grade: 0 }
  const tunnel: Feature = { kind: 'tunnel', name: 'Foxrock Tunnel', x: -480, z: 800, yaw: 0, halfWidth: 5, halfLength: 64, y: roadSample(road, -480, 800).y, grade: 0 }
  const features = [bridge, tunnel]
  for (const f of features) fitRoad(road, f)
  return features
}
