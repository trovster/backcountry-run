import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { clamp } from './Noise'
import { bakeTerrain, CELL, finishTerrain, GRID, HALF_MAP, sampleHeight } from './Terrain'
import { createRoads, Surface } from './Roads'
import type { Road, SurfaceId } from './Roads'
import { createRivers } from './Rivers'
import type { River } from './Rivers'
import { createFeatures, floorAt, localPoint } from './Features'
import type { Feature } from './Features'
import { Obstacles } from './Obstacles'
import type { Collider, Wall } from './Obstacles'

export interface Ground { height: number; normal: Vector3; surface: SurfaceId }
export interface GroundWorld {
  groundAt(x: number, z: number, y: number): Ground
  waterDepthAt(x: number, z: number, y?: number): number
  constrain(position: Vector3, velocity: Vector3, radius?: number): number
  /** Solid trees and rocks within `reach` metres; optional so simple test worlds can omit it. */
  obstaclesNear?(x: number, z: number, reach: number, out?: Collider[]): Collider[]
  /** Solid rails and fences within `reach` metres; optional like obstaclesNear. */
  wallsNear?(x: number, z: number, reach: number, out?: Wall[]): Wall[]
}
export interface WorldData {
  seed: number
  heights: Float32Array
  surfaces: Uint8Array
  water: Float32Array
  rivers: River[]
  roads: Road[]
  features: Feature[]
}

/** All consumers query this facade, including when the underlying meshes aren't loaded. */
export class World implements GroundWorld {
  readonly data: WorldData
  readonly seed: number
  readonly roads: Road[]
  readonly rivers: River[]
  readonly features: Feature[]
  private readonly obstacles = new Obstacles(this)

  constructor(data: WorldData) {
    this.data = data
    this.seed = data.seed
    this.roads = data.roads
    this.rivers = data.rivers
    this.features = data.features
  }

  static generate(seed = 1847) {
    const heights = bakeTerrain(seed)
    const roads = createRoads((x, z) => sampleHeight(heights, x, z))
    const rivers = createRivers(), features = createFeatures(roads[0]!, rivers)
    const terrain = finishTerrain(heights, seed, rivers, roads, features)
    return new World({ seed, ...terrain, roads, rivers, features })
  }

  private index(x: number, z: number) {
    return Math.round(clamp((z + HALF_MAP) / CELL, 0, GRID - 1)) * GRID + Math.round(clamp((x + HALF_MAP) / CELL, 0, GRID - 1))
  }
  heightAt(x: number, z: number) { return sampleHeight(this.data.heights, x, z) }
  normalAt(x: number, z: number) {
    return new Vector3(this.heightAt(x - CELL, z) - this.heightAt(x + CELL, z), 2 * CELL,
      this.heightAt(x, z - CELL) - this.heightAt(x, z + CELL)).normalize()
  }
  surfaceAt(x: number, z: number): SurfaceId { return this.data.surfaces[this.index(x, z)]! as SurfaceId }
  waterYAt(x: number, z: number) { return this.data.water[this.index(x, z)]! }
  waterDepthAt(x: number, z: number, y = this.heightAt(x, z)) { return Math.max(0, this.waterYAt(x, z) - y) }

  groundAt(x: number, z: number, y: number): Ground {
    for (const f of this.features) {
      const p = localPoint(f, x, z), floor = floorAt(f, p.along)
      // A tunnel floor runs 3 m out past each portal over the level approach, so normalAt (sampled a cell either side) never
      // reads the mound above the tube as a cliff face just outside the mouth.
      if (Math.abs(p.across) > f.halfWidth || Math.abs(p.along) > f.halfLength + (f.kind === 'tunnel' ? 3 : 0)) continue
      if ((f.kind === 'bridge' && y >= floor - 0.65) || (f.kind === 'tunnel' && y < floor + 6.5)) {
        return { height: floor, normal: new Vector3(0, 1, -f.grade).normalize(), surface: Surface.Tarmac }
      }
    }
    return { height: this.heightAt(x, z), normal: this.normalAt(x, z), surface: this.surfaceAt(x, z) }
  }

  obstaclesNear(x: number, z: number, reach: number, out?: Collider[]) { return this.obstacles.near(x, z, reach, out) }
  wallsNear(x: number, z: number, reach: number, out?: Wall[]) { return this.obstacles.wallsNear(x, z, reach, out) }

  /** Map-edge constraint: removes only the velocity into the edge. Returns impact speed for sound. Rails and walls are colliders. */
  constrain(position: Vector3, velocity: Vector3, radius = 1) {
    let impact = 0
    for (const axis of ['x', 'z'] as const) {
      const bound = HALF_MAP - 20 - radius
      if (Math.abs(position[axis]) > bound) {
        const sign = Math.sign(position[axis])
        position[axis] = sign * bound
        if (velocity[axis] * sign > 0) { impact = Math.max(impact, Math.abs(velocity[axis])); velocity[axis] = 0 }
      }
    }
    return impact
  }

  /** Reset stays nearby unless the car is submerged or outside the playable valley. */
  resetPoint(x: number, z: number) {
    if (Math.abs(x) > HALF_MAP - 250 || Math.abs(z) > HALF_MAP - 250 || !Number.isFinite(x + z)) return new Vector3(0, this.heightAt(0, 0) + 1.2, 0)
    for (let radius = 0; radius <= 120; radius += 15) for (let i = 0; i < (radius ? 16 : 1); i++) {
      const a = i / 16 * Math.PI * 2, px = x + Math.cos(a) * radius, pz = z + Math.sin(a) * radius
      const ground = this.groundAt(px, pz, this.heightAt(px, pz) + 1)
      if (this.waterDepthAt(px, pz, ground.height) < 0.25 && ground.normal.y > 0.9) return new Vector3(px, ground.height + 1.2, pz)
    }
    return new Vector3(0, this.heightAt(0, 0) + 1.2, 0)
  }
}
