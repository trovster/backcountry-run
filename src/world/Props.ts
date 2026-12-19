import { Color3, Mesh, MeshBuilder, StandardMaterial, Vector3, VertexBuffer, VertexData, Quaternion } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import { hash, mulberry32, smooth } from './Noise'
import { detailAtlas, FoliagePlugin } from './Surfaces'
import { placements } from './Placements'
import type { World } from './World'

const materials = new WeakMap<Scene, StandardMaterial>()
export function propMaterial(scene: Scene) {
  let material = materials.get(scene)
  if (!material) {
    material = new StandardMaterial('shared scenery', scene)
    material.specularColor = Color3.Black()
    new FoliagePlugin(material, detailAtlas(scene)) // not frozen: the wind uniform changes per frame
    materials.set(scene, material)
  }
  return material
}
/** Vertex alpha is a marker for the FoliagePlugin: 1 static, WOOD bends in the wind, LEAF also gets leaf speckle. */
export const WOOD = .8, LEAF = .5, NEEDLE = .58, ROCK = .92, TIMBER = .945, STONE = .965
export function makeProp(scene: Scene, name: string, parts: [Mesh, string, number?][]) {
  for (const [mesh, hex, alpha = 1] of parts) {
    if (!hex) continue
    const c = Color3.FromHexString(hex), colors = new Float32Array(mesh.getTotalVertices() * 4)
    for (let i = 0; i < colors.length; i += 4) colors.set([c.r, c.g, c.b, alpha], i)
    mesh.setVerticesData(VertexBuffer.ColorKind, colors)
  }
  const mesh = Mesh.MergeMeshes(parts.map(([m]) => m), true, true)!
  mesh.name = name; mesh.material = propMaterial(scene); mesh.isVisible = false; mesh.isPickable = false
  return mesh
}
export { placements }

/** Detail tiers: 0 full, 1 mid-distance, 2 far. Each source mesh carries its own LOD chain. */
export const LOD_DISTANCES = [50, 150]
function withLods(build: (detail: number) => Mesh) {
  const mesh = build(0)
  LOD_DISTANCES.forEach((d, i) => { const lod = build(i + 1); lod.isVisible = false; mesh.addLODLevel(d, lod) })
  return mesh
}
const smoothstep = (a: number, b: number, v: number) => smooth(a, b, v)
function noise3(x: number, y: number, z: number, seed: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), tx = x - ix, ty = y - iy, tz = z - iz
  const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty), w = tz * tz * (3 - 2 * tz)
  const h = (a: number, b: number, c: number) => hash(a + c * 977, b, seed)
  const l = (a: number, b: number, t: number) => a + (b - a) * t
  return l(l(l(h(ix, iy, iz), h(ix + 1, iy, iz), u), l(h(ix, iy + 1, iz), h(ix + 1, iy + 1, iz), u), v),
    l(l(h(ix, iy, iz + 1), h(ix + 1, iy, iz + 1), u), l(h(ix, iy + 1, iz + 1), h(ix + 1, iy + 1, iz + 1), u), v), w) * 2 - 1
}
function toMesh(scene: Scene, name: string, positions: number[], normals: number[], colors: number[], indices: number[]) {
  const mesh = new Mesh(name, scene), data = new VertexData()
  Object.assign(data, { positions, normals, colors, indices, uvs: new Float32Array(positions.length / 3 * 2) }); data.applyToMesh(mesh)
  return mesh
}

/**
 * A small lumpy sphere used as one leaf clump. Normals come from the whole crown ellipsoid (a little lobe normal mixed in), so the crown
 * shades as one soft mass without creases; colour darkens towards the crown interior so clumps separate softly.
 */
function lobe(scene: Scene, at: Vector3, radius: number, crown: { c: Vector3; r: Vector3 }, rings: number, slices: number, top: Color3, bottom: Color3, seed: number, bump: number, kind: number) {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = []
  for (let i = 0; i <= rings; i++) {
    const phi = i / rings * Math.PI, y = Math.cos(phi), r = Math.sin(phi)
    for (let j = 0; j <= slices; j++) {
      const th = j / slices * Math.PI * 2, nx = r * Math.cos(th), nz = r * Math.sin(th)
      const lump = noise3(nx * 1.8 + at.x, y * 1.8 + at.y, nz * 1.8 + at.z, seed) * bump
      const px = at.x + nx * radius * (1 + lump), py = at.y + y * radius * (1 + lump * .8), pz = at.z + nz * radius * (1 + lump)
      positions.push(px, py, pz)
      const ex = (px - crown.c.x) / crown.r.x, ey = (py - crown.c.y) / crown.r.y, ez = (pz - crown.c.z) / crown.r.z
      const depth = Math.hypot(ex, ey, ez)
      const n = new Vector3(ex / crown.r.x, ey / crown.r.y, ez / crown.r.z).normalize().scaleInPlace(.93).addInPlace(new Vector3(nx, y, nz).scale(.07)).normalize()
      normals.push(n.x, n.y, n.z)
      const light = smoothstep(-.75, .85, n.y), inner = .9 + .1 * smoothstep(.45, 1.02, depth)
      const c = Color3.Lerp(bottom, top, light * .85 + .1).scale(inner)
      colors.push(c.r, c.g, c.b, kind)
    }
  }
  const stride = slices + 1
  for (let i = 0; i < rings; i++) for (let j = 0; j < slices; j++) {
    const a = i * stride + j, b = a + stride
    indices.push(a, a + 1, b, a + 1, b + 1, b)
  }
  return toMesh(scene, 'lobe', positions, normals, colors, indices)
}

/** Boulder: noise-ridged and sheared like the old granite, with exact smooth normals from the shape function (seam-safe). */
function granite(scene: Scene, detail: number) {
  const ico = MeshBuilder.CreateIcoSphere('granite', { subdivisions: [4, 2, 1][detail]!, flat: false, radius: 1 }, scene)
  const src = ico.getVerticesData(VertexBuffer.PositionKind)!, indices = ico.getIndices()!
  const shape = (d: Vector3) => {
    const ridge = 1 - Math.abs(noise3(d.x * 1.6 + 3, d.y * 1.6, d.z * 1.6, 17)), fine = noise3(d.x * 4.5, d.y * 4.5, d.z * 4.5, 19)
    const r = 1.3 * (.88 + ridge * .2 + fine * .06)
    let x = d.x * r, y = d.y * r, z = d.z * r
    x += .34 * y; y = Math.min(.87, y) * .78; z *= .8 + .19 * x
    return new Vector3(x, y, z)
  }
  const positions: number[] = [], normals: number[] = [], colors: number[] = []
  const moss = Color3.FromHexString('#80884a'), warm = Color3.FromHexString('#b3a594'), cool = Color3.FromHexString('#8e8a86')
  for (let i = 0; i < src.length; i += 3) {
    const d = new Vector3(src[i], src[i + 1], src[i + 2]).normalize()
    const t1 = Vector3.Cross(d, Math.abs(d.y) < .9 ? Vector3.Up() : Vector3.Right()).normalize(), t2 = Vector3.Cross(d, t1)
    const e = .01, p = shape(d)
    const n = Vector3.Cross(shape(d.add(t1.scale(e)).normalize()).subtract(p), shape(d.add(t2.scale(e)).normalize()).subtract(p)).normalize()
    if (Vector3.Dot(n, d) < 0) n.scaleInPlace(-1)
    positions.push(p.x, p.y, p.z); normals.push(n.x, n.y, n.z)
    const tone = noise3(p.x * 1.4, p.y * 1.4, p.z * 1.4, 23) * .5 + .5, strata = noise3(p.x * .7, p.y * 4, p.z * .7, 29) * .5 + .5
    let c = Color3.Lerp(cool, warm, tone * .6 + strata * .4)
    c = Color3.Lerp(c, moss, smoothstep(.6, .95, n.y) * .5 * (noise3(p.x * 3, p.z * 3, 0, 31) * .5 + .6))
    c = c.scale(.8 + .35 * smoothstep(-.1, .7, p.y + .3) * (.7 + .3 * n.y))
    colors.push(c.r, c.g, c.b, ROCK)
  }
  return makeProp(scene, 'granite', [[toMesh(scene, 'granite', positions, normals, colors, Array.from(indices)), '']])
}

function pine(scene: Scene, variant: number, detail: number) {
  const rng = mulberry32(55 + variant)
  const positions: number[] = [], colors: number[] = [], indices: number[] = [], normals: number[] = []
  const height = variant ? 12 : 9, radius = variant ? 1.95 : 2.25
  const tiers = [12, 6, 3][detail]!, sides = [20, 9, 6][detail]!
  const dark = Color3.FromHexString(variant ? '#0b2b30' : '#0f3a30'), tip = Color3.FromHexString(variant ? '#5a9a80' : '#88aa50')
  const span = height * .8
  // rows from the shaded underside out to the drooping tips, up the shoulder to the apex: [radius, height, lightness, jagged]
  const profile = [[.28, -.1, 0, 0], [1, -.6, .8, 1], [.74, -.1, .4, 1], [.4, .45, .16, 0], [.05, 1, .12, 0]] as const
  for (let tier = 0; tier < tiers; tier++) {
    const t = tier / (tiers - 1), base = positions.length / 3
    const y0 = 1.2 + t * span * .86, tierH = span * (.24 - t * .08) * (tiers < 8 ? 1.5 : 1), R = radius * (1 - t * .8) * (.96 + .1 * Math.sin(tier * 1.7))
    for (const [rf, hf, lit, jagged] of profile) for (let i = 0; i <= sides; i++) {
      const a = i / sides * Math.PI * 2 + tier * 2.35
      const jag = jagged ? 1 + .26 * Math.sin(a * 3 + tier * 2) + .16 * Math.sin(a * 7 + tier) + (rng() - .5) * .08 : 1
      const r = R * rf * jag, droop = jagged ? .2 * Math.sin(a * 5 + tier * 1.3) - (jag - 1) * .35 : 0
      positions.push(Math.cos(a) * r, y0 + (hf + droop) * tierH, Math.sin(a) * r)
      const c = Color3.Lerp(dark, tip, Math.min(1, lit * (.6 + t * .45) * (jagged ? jag : 1) + rng() * .06))
      colors.push(c.r, c.g, c.b, NEEDLE)
    }
    const stride = sides + 1
    for (let row = 0; row < profile.length - 1; row++) for (let i = 0; i < sides; i++) {
      const k = base + row * stride + i
      indices.push(k, k + 1, k + stride, k + 1, k + stride + 1, k + stride)
    }
  }
  VertexData.ComputeNormals(positions, indices, normals)
  for (let i = 0; i < normals.length; i += 3) {
    const rx = positions[i]!, rz = positions[i + 2]!, len = Math.hypot(rx, rz) || 1
    const nx = normals[i]! * .4 + rx / len * .6, ny = normals[i + 1]! * .4 + .25, nz = normals[i + 2]! * .4 + rz / len * .6, l = Math.hypot(nx, ny, nz)
    normals[i] = nx / l; normals[i + 1] = ny / l; normals[i + 2] = nz / l
  }
  const boughs = toMesh(scene, 'boughs', positions, normals, colors, indices)
  const trunk = MeshBuilder.CreateCylinder('bark', { height: 4, diameterTop: .23, diameterBottom: .52, tessellation: [10, 7, 5][detail]! }, scene)
  trunk.position.y = 1.45
  return makeProp(scene, 'fir', [[trunk, '#5c4034', WOOD], [boughs, '']])
}

/** Broadleaf crown (or scrub) built from many small clumps scattered through one ellipsoid, so the silhouette breaks up but shades as a whole. */
function crown(scene: Scene, name: string, palette: string[], size: number, y: number, detail: number) {
  const parts: [Mesh, string, number?][] = []
  const tall = y > 2
  if (tall) {
    const trunk = MeshBuilder.CreateCylinder('trunk', { height: 5, diameterTop: .14, diameterBottom: .46, tessellation: [10, 7, 5][detail]! }, scene)
    trunk.position.y = 2
    parts.push([trunk, '#684438', WOOD])
  }
  const rng = mulberry32(tall ? 301 : 77)
  const count = tall ? [22, 9, 4][detail]! : [8, 5, 3][detail]!
  const rings = [6, 5, 3][detail]!, slices = [10, 10, 5][detail]!
  const ell = tall ? new Vector3(size * 1.1, size * 1.5, size * 1.1) : new Vector3(size * 1.2, size * .95, size * 1.2)
  const c = new Vector3(0, y + size * (tall ? 1.05 : .15), 0), model = { c, r: ell }
  const bright = Color3.FromHexString(palette[1]!), mid = Color3.FromHexString(palette[0]!), deep = Color3.FromHexString(palette[2]!)
  for (let i = 0; i < count; i++) {
    // Fibonacci points over the upper two thirds of the ellipsoid, mostly near the surface, with a few filling the middle.
    const k = (i + .5) / count, yy = 1 - k * 1.62, rr = Math.sqrt(Math.max(0, 1 - yy * yy)), a = i * 2.39996
    const depth = i % 5 === 4 ? .5 : .82 + rng() * .18
    const at = new Vector3(c.x + Math.cos(a) * rr * ell.x * depth, c.y + yy * ell.y * depth, c.z + Math.sin(a) * rr * ell.z * depth)
    const radius = size * (tall ? (detail ? .68 : .52) : (detail ? .5 : .4)) * (.85 + rng() * .35) * (depth < .6 ? 1.35 : 1)
    const mix = rng(), top = Color3.Lerp(Color3.Lerp(mid, bright, .55), Color3.Lerp(mid, deep, .5), mix * .25), bottom = Color3.Lerp(deep, mid, .6)
    parts.push([lobe(scene, at, radius, model, rings, slices, top, bottom, 91 + i * 7, detail ? .05 : .12, LEAF), ''])
  }
  return makeProp(scene, name, parts)
}

// A transparent contact patch grounds scenery without putting every tree into the shadow map.
export function contactPatch(scene: Scene) {
  const m = new Mesh('soft contact',scene), vertices = new VertexData()
  const positions = [0,0,0], colors = [.045,.08,.10,.59], indices: number[] = []
  for(let i=0;i<12;i++){
    positions.push(Math.cos(i*Math.PI/6),0,Math.sin(i*Math.PI/6))
    colors.push(.055,.09,.11,0)
    indices.push(0,i+1,(i+1)%12+1)
  }
  Object.assign(vertices,{positions,colors,indices,normals:Array(13).fill([0,1,0]).flat()})
  vertices.applyToMesh(m)
  const mat = new StandardMaterial('penumbra',scene)
  mat.disableLighting = true; mat.emissiveColor = Color3.White(); mat.backFaceCulling = false
  mat.freeze(); m.material = mat; m.hasVertexAlpha = true; m.isVisible = false
  return m
}

export class Props {
  sources: Mesh[]
  private shade: Mesh
  constructor(scene: Scene) {
    this.sources = [
      withLods(d => pine(scene, 0, d)), withLods(d => pine(scene, 1, d)),
      withLods(d => crown(scene, 'aspen', ['#e08a2a', '#ffc440', '#b84a20'], 1.94, 4.15, d)),
      withLods(d => granite(scene, d)), withLods(d => crown(scene, 'scrub', ['#708534', '#a1ae3e', '#4f7040'], .65, .32, d)),
    ]
    this.shade = contactPatch(scene)
  }
  build(world: World, cx: number, cz: number) {
    return placements(world,cx,cz).flatMap(p => {
      const mesh = this.sources[p.kind]!.createInstance('scenery')
      mesh.position.set(p.x,p.y-.08,p.z); mesh.rotation.y = p.yaw; mesh.scaling.setAll(p.scale)
      mesh.isPickable = false; mesh.freezeWorldMatrix()
      const shadow = this.shade.createInstance('shade')
      const length = [4.6,5.3,3.8,1.7,1.25][p.kind]! * p.scale
      const x = p.x+length*.29, z = p.z-length*.21
      shadow.position.set(x,world.heightAt(x,z)+.062,z)
      shadow.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(),world.normalAt(x,z),Quaternion.Identity())
        .multiply(Quaternion.RotationAxis(Vector3.Up(),.61))
      shadow.scaling.set(length,1,length*.62)
      shadow.isPickable = false; shadow.freezeWorldMatrix()
      return [mesh,shadow]
    })
  }
  dispose() { this.shade.dispose(); for (const mesh of this.sources) mesh.dispose() }
}
