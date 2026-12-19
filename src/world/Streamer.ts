import { InstancedMesh } from '@babylonjs/core'
import type { AbstractMesh, Scene } from '@babylonjs/core'
import { buildTerrain, buildWater, CHUNK_SIZE, terrainMaterial, waterMaterial } from './ChunkMesh'
import { buildFeature } from './FeatureMesh'
import { verge } from './Verge'
import { Props } from './Props'
import type { World } from './World'

export class Streamer {
  readonly radius = 5
  readonly chunks = new Map<string, AbstractMesh[]>()
  private scene: Scene
  private world: World
  private terrainMat: ReturnType<typeof terrainMaterial>
  private waterMat: ReturnType<typeof waterMaterial>
  private props: Props
  private features = new Map<string, AbstractMesh>()
  private queue: { cx: number; cz: number; d: number }[] = []
  private center = ''

  constructor(scene: Scene, world: World) {
    this.scene = scene; this.world = world
    this.terrainMat = terrainMaterial(scene); this.waterMat = waterMaterial(scene); this.props = new Props(scene)
  }
  update(x: number, z: number, budget = 2) {
    const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE), center = `${cx},${cz}`
    if (center !== this.center) {
      this.center = center; this.queue = []
      for (let dz = -this.radius; dz <= this.radius; dz++) for (let dx = -this.radius; dx <= this.radius; dx++) {
        const d = dx * dx + dz * dz, px = cx + dx, pz = cz + dz
        if (d > this.radius ** 2 || px < -16 || px > 15 || pz < -16 || pz > 15 || this.chunks.has(`${px},${pz}`)) continue
        this.queue.push({ cx: px, cz: pz, d })
      }
      this.queue.sort((a, b) => a.d - b.d)
      for (const [key, meshes] of this.chunks) {
        const [px, pz] = key.split(',').map(Number)
        if (Math.hypot(px! - cx, pz! - cz) > this.radius + 1) { for (const mesh of meshes) mesh.dispose(); this.chunks.delete(key) }
      }
      for (const f of this.world.features) {
        const close = Math.hypot(f.x - x, f.z - z) < (this.radius + 1) * CHUNK_SIZE
        if (close && !this.features.has(f.name)) this.features.set(f.name, buildFeature(this.scene, f))
        else if (!close && this.features.has(f.name)) { this.features.get(f.name)!.dispose(); this.features.delete(f.name) }
      }
    }
    for (let i = 0; i < budget && this.queue.length; i++) {
      const p = this.queue.shift()!, meshes: AbstractMesh[] = [buildTerrain(this.scene, this.world, p.cx, p.cz, this.terrainMat)]
      const water = buildWater(this.scene, this.world, p.cx, p.cz, this.waterMat)
      if (water) meshes.push(water)
      meshes.push(...verge(this.scene,this.world,p.cx,p.cz))
      meshes.push(...this.props.build(this.world, p.cx, p.cz))
      this.chunks.set(`${p.cx},${p.cz}`, meshes)
    }
  }
  /** Tree and rock instances within `r` metres, for the shadow map. */
  sceneryNear(x: number, z: number, r: number) {
    const out: AbstractMesh[] = [], cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE)
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const mesh of this.chunks.get(`${cx + dx},${cz + dz}`) ?? []) {
      if (mesh instanceof InstancedMesh && mesh.name === 'scenery' && Math.hypot(mesh.position.x - x, mesh.position.z - z) < r) out.push(mesh)
    }
    return out
  }
  get pending() { return this.queue.length }
  dispose() {
    for (const meshes of this.chunks.values()) for (const mesh of meshes) mesh.dispose()
    for (const mesh of this.features.values()) mesh.dispose()
    this.chunks.clear(); this.features.clear(); this.props.dispose(); this.terrainMat.dispose(true, true); this.waterMat.dispose(true, true)
  }
}
