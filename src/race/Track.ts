import { CatmullRomCurve3, Vector3 } from 'three'
import { clamp, lerp, mulberry32, smooth } from '../world/Noise'
import { Surface } from '../world/Roads'
import { CELL, GRID, HALF_MAP, KICKERS } from '../world/Terrain'
import { World } from '../world/World'

export const HALF_WIDTH = 7.5
const spacing = 2
const mod = (n: number, period: number) => (n % period + period) % period

/** One closed centreline, sampled at equal distances for road construction, timing and steering. */
export class Track {
  readonly points: Vector3[]
  readonly length: number
  readonly step: number
  readonly bends: number[]
  constructor(curve: CatmullRomCurve3, world: World) {
    curve.arcLengthDivisions = 1500
    this.length = curve.getLength()
    const count = Math.ceil(this.length / spacing)
    this.step = this.length / count
    this.points = curve.getSpacedPoints(count).slice(0, -1)
    const heights = this.points.map(p => world.heightAt(p.x, p.z))
    this.bends = this.points.map((p, i) => {
      // Smooth the grade over 32 metres without flattening the hills.
      for (let j = -8; j <= 8; j++) p.y += heights[mod(i + j, count)] / 17
      const a = this.points[mod(i-4,count)], b = this.points[mod(i+4,count)]
      const yaw = Math.atan2(b.x-p.x,b.z-p.z) - Math.atan2(p.x-a.x,p.z-a.z)
      return Math.atan2(Math.sin(yaw), Math.cos(yaw)) / (4 * this.step)
    })
    // Put the grid and the run to the first bend on the straightest section.
    let best = Infinity, start = 0
    for (let i = 0; i < count; i++) {
      let score = 0
      for (let j = -16; j < 25; j++) score += Math.abs(this.bends[mod(i+j,count)])
      if (score < best) { start = i; best = score }
    }
    this.points.push(...this.points.splice(0, start))
    this.bends.push(...this.bends.splice(0, start))
  }

  bend(distance: number) { return this.bends[mod(Math.round(distance / this.step), this.points.length)] }
  at(distance: number, lane = 0) {
    const n = this.points.length, s = mod(distance / this.step, n), i = Math.floor(s), t = s - i
    const a = this.points[i], b = this.points[(i+1)%n], prev = this.points[mod(i-1,n)], next = this.points[(i+2)%n]
    const dx = lerp(b.x-prev.x, next.x-a.x, t), dz = lerp(b.z-prev.z, next.z-a.z, t)
    const yaw = Math.atan2(dx, dz)
    return { x: lerp(a.x,b.x,t) + Math.cos(yaw)*lane, y: lerp(a.y,b.y,t), z: lerp(a.z,b.z,t) - Math.sin(yaw)*lane, yaw }
  }

  /** Only the next/previous few metres can be credited. Leaving the corridor freezes progress until rejoining there. */
  project(p: Vector3, last: number) {
    const n = this.points.length, i = Math.round(last / this.step)
    let distance = last, error = Infinity
    for (let j = i - 5; j <= i + 5; j++) {
      const a = this.points[mod(j,n)], b = this.points[mod(j+1,n)]
      const dx = b.x - a.x, dz = b.z - a.z
      const t = clamp(((p.x-a.x)*dx + (p.z-a.z)*dz) / (dx*dx + dz*dz), 0, 1)
      const d = (p.x-a.x-dx*t)**2 + (p.z-a.z-dz*t)**2
      if (d < error) { error = d; distance = (j + t) * this.step }
    }
    const offTrack = error > (HALF_WIDTH + 2.5)**2 || Math.abs(distance-last) > 5
    return { distance: offTrack ? last : distance, offTrack }
  }

  /** Grade a copy of the valley. The menu and free-roam world keep the original height and surface grids. */
  buildWorld(world: World) {
    const heights = world.data.heights.slice(), surfaces = world.data.surfaces.slice()
    const nearest = new Map<number, number>()
    const pad = HALF_WIDTH + 9
    this.points.forEach((a, i) => {
      const b = this.points[(i + 1) % this.points.length], dx = b.x - a.x, dz = b.z - a.z
      for (let z = Math.floor((a.z-pad)/CELL)*CELL; z < a.z+pad+spacing; z += CELL)
        for (let x = Math.floor((a.x-pad)/CELL)*CELL; x < a.x+pad+spacing; x += CELL) {
          const t = clamp(((x-a.x)*dx + (z-a.z)*dz) / (dx*dx + dz*dz), 0, 1)
          const d = Math.hypot(x-a.x-t*dx, z-a.z-t*dz)
          if (d >= pad) continue
          const k = (z + HALF_MAP)/CELL * GRID + (x + HALF_MAP)/CELL
          if (d >= (nearest.get(k) ?? Infinity)) continue
          nearest.set(k,d)
          heights[k] = lerp(lerp(a.y,b.y,t), world.data.heights[k], smooth(HALF_WIDTH + 1, pad, d))
          if (d < HALF_WIDTH + 1) surfaces[k] = Surface.Dirt
        }
    })
    const road = { circuit: true, name: 'Race circuit', points: [...this.points, this.points[0]], width: HALF_WIDTH*2, surface: Surface.Dirt }
    return new World({ ...world.data, heights, surfaces, roads: [...world.roads, road] })
  }
}

export function generateTrack(world: World, seed: number) {
  const random = mulberry32(seed)
  for (let attempt = 0; ; attempt++) {
    // A radial outline keeps the bends in order. The last resort is a known dry meadow north of the roads.
    const fallback = attempt >= 100
    const x = fallback ? 0 : random()*2780-1390, z = fallback ? 1380 : random()*2780-1390
    const rx = fallback ? 185 : 140 + random()*100, rz = fallback ? 137 : 112 + random()*72
    const phase = random()*Math.PI*2, direction = random() < .5 ? 1 : -1
    const turns = fallback ? 10 : 9 + Math.floor(random()*4)
    const controls = Array.from({length: turns}, (_, i) => {
      const a = phase + i*direction*Math.PI*2/turns
      const r = fallback ? 1 + (random()-.5)*.22 : .81 + random()*.46 - (i === 0 ? .3 : 0)
      return new Vector3(x + rx*r*Math.cos(a), 0, z + rz*r*Math.sin(a))
    })
    const curve = new CatmullRomCurve3(controls, true)
    const clear = (p: Vector3) => {
      if (Math.max(Math.abs(p.x),Math.abs(p.z)) > 1680 || (Math.abs(p.x)<40 && p.z>-190 && p.z<340)) return false
      if (KICKERS.some(k => Math.hypot(k.x-p.x,k.z-p.z)<65)) return false
      if (world.features.some(f => Math.abs(f.x-p.x)<100 && Math.abs(f.z-p.z)<f.halfLength+100)) return false
      for (const dx of [-18,-9,0,9,18]) for (const dz of [-18,-9,0,9,18]) {
        if (world.waterYAt(p.x+dx,p.z+dz)>-100 || world.surfaceAt(p.x+dx,p.z+dz)>=Surface.Tarmac) return false
      }
      return true
    }
    if (!fallback && !curve.getPoints(160).every(clear)) continue
    const track = new Track(curve, world)
    if (track.bends.every(k => Math.abs(k) < .042) || fallback) return track
  }
}
