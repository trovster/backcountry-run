import { Group } from 'three'
import type { Mesh } from 'three'
import { buildTerrain, buildWater, CHUNK_SIZE, terrainMaterial, waterMaterial } from './ChunkMesh'
import { buildFeature } from './FeatureMesh'
import { verge } from './Verge'
import { Props, release } from './Props'
import { placements } from './Placements'
import type { World } from './World'

interface Chunk { terrain: Mesh; water?: Mesh; scenery: Group; near: boolean }

export class Streamer {
  readonly chunks = new Map<string, Chunk>()
  readonly root = new Group()
  readonly terrainMat = terrainMaterial()
  private waterMat = waterMaterial()
  private props = new Props()
  private world: World
  private queue: { cx: number; cz: number; d: number }[] = []
  private center = ''

  constructor(world: World) {
    this.world = world
    for (const feature of world.features) this.root.add(buildFeature(feature))
  }
  private unload(key: string, chunk: Chunk) {
    for (const mesh of [chunk.terrain,chunk.water]) if (mesh) {
      mesh.removeFromParent(); mesh.geometry.dispose()
    }
    release(chunk.scenery)
    this.chunks.delete(key)
  }
  update(x: number, z: number, budget = 2) {
    this.waterMat.uniforms.time.value = performance.now()*.001
    const cx = Math.floor(x/CHUNK_SIZE), cz = Math.floor(z/CHUNK_SIZE), center = cx+','+cz
    if (center !== this.center) {
      this.center = center; this.queue = []
      for(let dx=-5;dx<=5;dx++) for(let dz=-5;dz<=5;dz++) {
        const d=dx*dx+dz*dz, px=cx+dx,pz=cz+dz
        if(d>25 || px < -16 || px>15 || pz < -16 || pz>15) continue
        const chunk = this.chunks.get(px+','+pz)
        if (!chunk || chunk.near !== (d<=2)) this.queue.push({cx:px,cz:pz,d})
      }
      this.queue.sort((a,b)=>a.d-b.d)
      for (const [key,chunk] of this.chunks) {
        const [px,pz]=key.split(',').map(Number)
        if (Math.hypot(px-cx,pz-cz)>6) this.unload(key,chunk)
      }
    }
    for (let i=0;i<budget && this.queue.length;i++) {
      const {cx,cz,d}=this.queue.shift()!, key=cx+','+cz, near=d<=2
      let chunk = this.chunks.get(key)
      if (!chunk) {
        const terrain = buildTerrain(this.world,cx,cz,this.terrainMat)
        const water = buildWater(this.world,cx,cz,this.waterMat)
        this.root.add(terrain)
        if (water) this.root.add(water)
        chunk = {terrain,water,scenery:new Group(),near}
        this.chunks.set(key,chunk)
      } else {
        release(chunk.scenery); chunk.scenery = new Group(); chunk.near = near
      }
      for (const mesh of this.props.build(placements(this.world,cx,cz),!near)) chunk.scenery.add(mesh)
      if(near) chunk.scenery.add(...verge(this.world,cx,cz))
      this.root.add(chunk.scenery)
    }
  }
  get pending() { return this.queue.length }
  dispose() {
    for (const [key,chunk] of this.chunks) this.unload(key,chunk)
    release(this.root)
    this.props.dispose(); this.terrainMat.dispose(); this.waterMat.dispose()
  }
}
