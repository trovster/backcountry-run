import { Color3, Mesh, MeshBuilder, VertexData } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import { hash, mulberry32 } from './Noise'
import { Surface } from './Roads'
import { CHUNK_SIZE } from './ChunkMesh'
import { FENCE, fencePosts } from './Fences'
import { makeProp, propMaterial } from './Props'
import type { World } from './World'

const grassRoot = Color3.FromHexString('#3f5319'), grassMid = Color3.FromHexString('#7f9a2c')
const grassTips = ['#afbd46', '#e5b645', '#c4d15c', '#9bb83c', '#e7d477', '#b8c85a'].map(c => Color3.FromHexString(c))
const flowers = ['#f4f0e6', '#ffd23f', '#e0589a', '#7d93ff', '#ffffff'].map(c => Color3.FromHexString(c))
/** Vertex alpha for blades is the height up the blade (.1 root to .4 tip); the scenery material sways by it. */
const sway = (frac: number) => .1 + .3 * frac

/** Meadow: `near` is a dense, varied field of curved blades and wildflowers shown within ~75 m, `far` a sparse set of single-triangle tufts seen out to ~215 m. */
function meadow(world: World, cx: number, cz: number, near: boolean) {
  const random = mulberry32(hash(cx, cz, world.seed + (near ? 91 : 14)) * 0xffffffff)
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = []
  const vert = (x: number, y: number, z: number, c: Color3, k: number) => { positions.push(x, y, z); normals.push(0, 1, 0); colors.push(c.r, c.g, c.b, sway(k)) }
  const quad = (a: number, b: number, c: number) => indices.push(a, b, c, a, c, b)
  for (let i = 0; i < (near ? 260 : 100); i++) {
    const x = (cx + random()) * CHUNK_SIZE, z = (cz + random()) * CHUNK_SIZE
    if (world.surfaceAt(x, z) !== Surface.Grass || world.normalAt(x, z).y < .92) continue
    if (world.features.some(f => Math.abs(f.x - x) < 9 && Math.abs(f.z - z) < f.halfLength + 5)) continue
    if ([world.surfaceAt(x + 1.8, z), world.surfaceAt(x - 1.8, z), world.surfaceAt(x, z + 1.8)].some(s => s >= Surface.Water)) continue
    const tip = grassTips[Math.floor(random() * grassTips.length)]!, tall = .75 + random() * .6
    for (let j = 0; j < (near ? 7 : 7); j++) {
      const a = random() * Math.PI * 2, u = x + (random() - .5) * 1.5, v = z + (random() - .5) * 1.5
      const h = (near ? .28 + random() * .36 : .17 + random() * .32) * (near ? tall : 1), y = world.heightAt(u, v) - .04
      const dx = Math.cos(a), dz = Math.sin(a), w = near ? .045 + random() * .03 : .105
      const lean = (random() - .3) * h * .6, base = positions.length / 3
      if (!near) {
        vert(u - dx * w, y, v - dz * w, grassRoot, 0); vert(u + dx * w, y, v + dz * w, grassRoot, 0); vert(u + dx * w * 1.6 + lean, y + h, v + dz * w * 1.6, tip, 1)
        quad(base, base + 1, base + 2)
        continue
      }
      const mid = Color3.Lerp(grassMid, tip, .35)
      vert(u - dx * w, y, v - dz * w, grassRoot, 0); vert(u + dx * w, y, v + dz * w, grassRoot, 0)
      vert(u - dx * w * .65 + lean * .35, y + h * .55, v - dz * w * .65, mid, .55); vert(u + dx * w * .65 + lean * .35, y + h * .55, v + dz * w * .65, mid, .55)
      vert(u + lean, y + h, v + lean * .3, tip, 1)
      quad(base, base + 1, base + 2); quad(base + 1, base + 3, base + 2); quad(base + 2, base + 3, base + 4)
    }
    if (near && random() < .24) {
      // A wildflower: thin stem and a small flat head of four petals.
      const colour = flowers[Math.floor(random() * flowers.length)]!, h = .3 + random() * .25, fx = x + (random() - .5) * 1.2, fz = z + (random() - .5) * 1.2, fy = world.heightAt(fx, fz) - .04
      const base = positions.length / 3, r = .06 + random() * .03
      vert(fx - .012, fy, fz, grassRoot, 0); vert(fx + .012, fy, fz, grassRoot, 0); vert(fx, fy + h, fz, grassMid, .95)
      quad(base, base + 1, base + 2)
      const head = positions.length / 3
      vert(fx, fy + h + .01, fz, Color3.Lerp(colour, grassTips[1]!, .5), 1)
      for (let k = 0; k < 4; k++) { const t = k * Math.PI / 2 + h * 9; vert(fx + Math.cos(t) * r, fy + h + .005, fz + Math.sin(t) * r, colour, 1) }
      for (let k = 0; k < 4; k++) quad(head, head + 1 + k, head + 1 + (k + 1) % 4)
    }
  }
  if (!positions.length) return undefined
  return { positions, normals, colors, indices }
}

/** Meadow grass and flowers, plus the local fence, as batched prop meshes. */
export function verge(scene: Scene, world: World, cx: number, cz: number) {
  const out: Mesh[] = []
  for (const near of [false, true]) {
    const g = meadow(world, cx, cz, near)
    if (!g) continue
    const mesh = new Mesh(near ? 'turf' : 'grass', scene), data = new VertexData()
    Object.assign(data, { positions: g.positions, indices: g.indices, normals: g.normals, colors: g.colors, uvs: new Float32Array(g.positions.length / 3 * 2) })
    data.applyToMesh(mesh)
    const result = makeProp(scene, near ? 'turf' : 'grass', [[mesh, '']])
    result.addLODLevel(near ? 60 : 200, null); result.isVisible = true; result.material = propMaterial(scene); result.freezeWorldMatrix()
    out.push(result)
  }
  const parts: [Mesh, string][] = []
  const post = (x:number,y:number,z:number,w:number,h:number,d:number,color:string) => {
    const m = MeshBuilder.CreateBox('timber',{width:w,height:h,depth:d},scene)
    m.position.set(x,y,z)
    parts.push([m,color])
    return m
  }
  for (const { x, z, rail } of fencePosts(cx, cz)) {
    const y = world.heightAt(x,z), next = world.heightAt(x,z+FENCE.spacing)
    post(x,y+.59,z,.21,1.52,.21,'#684530')
    post(x,y+1.24,z,.22,.13,.22,'#ffc94d')
    if (!rail) continue
    for (const offset of [.51,1.01]) post(x+.11,(y+next)/2+offset,z+FENCE.spacing/2,.09,.16,4.06,'#976139').rotation.x = -Math.atan2(next-y,FENCE.spacing)
  }
  if (parts.length) {
    const result = makeProp(scene,'fence',parts)
    result.addLODLevel(215,null); result.isVisible = true; result.material = propMaterial(scene); result.freezeWorldMatrix()
    out.push(result)
  }
  return out
}
