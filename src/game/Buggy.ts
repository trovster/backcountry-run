import { Color3, Color4, Curve3, DynamicTexture, Matrix, Mesh, MeshBuilder, ParticleSystem, PBRMaterial, Quaternion, RawTexture, Texture, TransformNode, Vector3, VertexBuffer, VertexData } from '@babylonjs/core'
import type { AbstractMesh, InstancedMesh, Scene } from '@babylonjs/core'
import { contactPatch } from '../world/Props'
import { Surface } from '../world/Roads'
import type { Vehicle } from './Vehicle'

type P = [number, number, number]
type Group = [Mesh, string][]
const ORANGE = '#ff9a1c', BRAND = '#ffa824', DARK = '#1b1e22', CHAR = '#2a2d32', STEEL = '#aeb3ba'
const WHEEL_R = 0.43

/** Revolves a (axial, radius) profile around the x axis. Normals are smoothed along the profile; v follows arc length. */
function revolve(scene: Scene, profile: [number, number][], segments: number) {
  const arc = [0]
  for (let j = 1; j < profile.length; j++) arc.push(arc[j - 1]! + Math.hypot(profile[j]![0] - profile[j - 1]![0], profile[j]![1] - profile[j - 1]![1]))
  const total = arc[arc.length - 1]!, positions: number[] = [], normals: number[] = [], uvs: number[] = [], indices: number[] = []
  for (let i = 0; i <= segments; i++) {
    const th = i / segments * Math.PI * 2, c = Math.cos(th), s = Math.sin(th)
    for (let j = 0; j < profile.length; j++) {
      const a = profile[Math.max(0, j - 1)]!, b = profile[Math.min(profile.length - 1, j + 1)]!, [x, r] = profile[j]!
      const tx = b[0] - a[0], tr = b[1] - a[1], len = Math.hypot(tx, tr) || 1, na = -tr / len, nr = tx / len
      positions.push(x, r * c, r * s); normals.push(na, nr * c, nr * s); uvs.push(i / segments, arc[j]! / total)
      if (i < segments && j < profile.length - 1) {
        const k = i * profile.length + j, m = profile.length
        indices.push(k, k + 1, k + m, k + 1, k + m + 1, k + m)
      }
    }
  }
  const mesh = new Mesh('revolve', scene)
  Object.assign(new VertexData(), { positions, normals, uvs, indices }).applyToMesh(mesh)
  return { mesh, arc: arc.map(v => v / total) }
}

const noise2 = (x: number, y: number) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n) }

/** Procedural all-terrain tread: albedo with sidewall lettering plus a normal map derived from a height field. */
function tyreTextures(scene: Scene, v0: number, v1: number) {
  const W = 1024, H = 512, albedo = new DynamicTexture('tyre albedo', { width: W, height: H }, scene, true)
  const normal = new DynamicTexture('tyre normal', { width: W, height: H }, scene, true)
  const a = albedo.getContext() as CanvasRenderingContext2D, height = document.createElement('canvas')
  height.width = W; height.height = H
  const h = height.getContext('2d')!
  a.fillStyle = '#222428'; a.fillRect(0, 0, W, H); h.fillStyle = '#000'; h.fillRect(0, 0, W, H)
  const y0 = v0 * H, y1 = v1 * H, rowH = (y1 - y0) / 3, pitch = W / 36
  a.fillStyle = '#0b0c0e'; a.fillRect(0, y0 - 4, W, y1 - y0 + 8)
  // Chunky staggered blocks: shoulder rows lean in towards the centre row, which is offset by half a pitch.
  for (let row = 0; row < 3; row++) for (let k = 0; k < 36; k++) {
    const lean = (row - 1) * -9, x = k * pitch + (row === 1 ? pitch / 2 : 0), top = y0 + row * rowH + 5 - (row === 0 ? 16 : 0), bot = y0 + (row + 1) * rowH - 5 + (row === 2 ? 16 : 0)
    const shade = 40 + noise2(k, row) * 16
    for (const ctx of [a, h]) {
      ctx.fillStyle = ctx === a ? `rgb(${shade},${shade + 1},${shade + 4})` : '#fff'
      ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + pitch - 8, top); ctx.lineTo(x + pitch - 8 + lean, bot); ctx.lineTo(x + lean, bot); ctx.closePath(); ctx.fill()
    }
  }
  // Sidewall lettering, squashed horizontally to counter the long circumference.
  for (const y of [y0 / 2, (y1 + H) / 2]) {
    a.save(); a.translate(0, y); a.scale(0.5, -1); a.fillStyle = '#b8b6aa'; a.font = '700 70px Barlow, Arial, sans-serif'; a.textBaseline = 'middle'
    for (const x of [60, 1060]) a.fillText('BACKCOUNTRY RUN', x, 0)
    a.restore()
    a.fillStyle = '#26272a'; a.fillRect(0, y - 54, W, 6); a.fillRect(0, y + 48, W, 6)
  }
  const px = a.getImageData(0, 0, W, H)
  for (let i = 0; i < px.data.length; i += 4) { const n = (noise2(i * 0.37, i * 0.011) - 0.5) * 14; px.data[i]! += n; px.data[i + 1]! += n; px.data[i + 2]! += n }
  a.putImageData(px, 0, 0)
  const src = h.getImageData(0, 0, W, H).data, hf = new Float32Array(W * H), blur = new Float32Array(W * H)
  for (let i = 0; i < W * H; i++) hf[i] = src[i * 4]! / 255
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += hf[Math.min(H - 1, Math.max(0, y + dy)) * W + (x + dx + W) % W]!
    blur[y * W + x] = sum / 9
  }
  const n = normal.getContext() as CanvasRenderingContext2D, out = n.createImageData(W, H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const dx = blur[y * W + (x + 1) % W]! - blur[y * W + (x + W - 1) % W]!, dy = blur[Math.min(H - 1, y + 1) * W + x]! - blur[Math.max(0, y - 1) * W + x]!
    const nx = -dx * 3.2, ny = dy * 3.2, l = Math.hypot(nx, ny, 1), o = (y * W + x) * 4
    out.data[o] = (nx / l * 0.5 + 0.5) * 255; out.data[o + 1] = (ny / l * 0.5 + 0.5) * 255; out.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; out.data[o + 3] = 255
  }
  n.putImageData(out, 0, 0); albedo.update(); normal.update()
  for (const t of [albedo, normal]) t.anisotropicFilteringLevel = 8
  return { albedo, normal }
}

const pbr = (scene: Scene, name: string, color: string, metallic: number, roughness: number) => {
  const m = new PBRMaterial(name, scene)
  m.albedoColor = Color3.FromHexString(color).toLinearSpace(); m.metallic = metallic; m.roughness = roughness
  return m
}

interface Corner { hub: TransformNode; steer: TransformNode; spin: TransformNode; arms: InstancedMesh[]; body: InstancedMesh; rod: InstancedMesh; coil: InstancedMesh }

export class Buggy {
  root: TransformNode
  body: Mesh
  private wheelSource: Mesh
  private sources: Mesh[] = []
  private wheels: Corner[] = []
  private wheelMeshes: AbstractMesh[] = []
  private shadow: AbstractMesh
  private wheelNode: TransformNode
  private tailMaterial: PBRMaterial
  private spin = 0
  private glow = 0
  private particles: ParticleSystem

  constructor(scene: Scene) {
    this.root = new TransformNode('buggy', scene); this.root.rotationQuaternion = Quaternion.Identity()
    const env = !!scene.environmentTexture
    const bodyMat = pbr(scene, 'buggy paint', '#ffffff', 0.3, 0.45)
    bodyMat.clearCoat.isEnabled = true; bodyMat.clearCoat.roughness = 0.1
    const metalMat = pbr(scene, 'buggy metal', '#ffffff', 1, 0.32)
    const lensMat = pbr(scene, 'buggy lens', '#ffffff', 0, 0.1); lensMat.emissiveColor = new Color3(1, 0.86, 0.55)
    this.tailMaterial = pbr(scene, 'buggy tail lamp', '#8a0a05', 0, 0.5)
    const body: Group = [], metal: Group = [], lens: Group = [], tail: Group = []
    const sides = (f: (s: number) => void) => { f(1); f(-1) }
    const mx = (s: number, p: P): P => [p[0] * s, p[1], p[2]]
    const vec = (p: P) => new Vector3(p[0], p[1], p[2])
    const tube = (g: Group, pts: P[], r: number, color: string, smooth = true) => {
      const path = smooth ? Curve3.CreateCatmullRomSpline(pts.map(vec), 5).getPoints() : pts.map(vec)
      g.push([MeshBuilder.CreateTube('tube', { path, radius: r, tessellation: 10, cap: Mesh.CAP_ALL }, scene), color])
    }
    const place = (g: Group, mesh: Mesh, color: string, pos: P, rot: P = [0, 0, 0], scale: P = [1, 1, 1]) => {
      mesh.position.set(...pos); mesh.rotation.set(...rot); mesh.scaling.set(...scale); g.push([mesh, color])
    }
    const ellipsoid = (g: Group, color: string, pos: P, size: P, rot?: P) => place(g, MeshBuilder.CreateSphere('e', { diameter: 1, segments: 14 }, scene), color, pos, rot, size)
    // Cylinder along an axis; axis 'x' or 'z' rotates the default y cylinder.
    const cyl = (g: Group, color: string, pos: P, r: number, len: number, axis: 'x' | 'y' | 'z' = 'y', r2 = r) => place(g,
      MeshBuilder.CreateCylinder('c', { diameterTop: r2 * 2, diameterBottom: r * 2, height: len, tessellation: 18 }, scene), color, pos,
      axis === 'x' ? [0, 0, Math.PI / 2] : axis === 'z' ? [Math.PI / 2, 0, 0] : [0, 0, 0])
    // Smooth lofted body shell: each section is a super-ellipse so panels stay rounded, never boxy.
    const loft = (sections: [number, number, number, number][], color: string, group: Group = body, top = false, grow = 0, power = 2.7) => {
      const ring = (w: number, yt: number, yb: number, k: number) => {
        const pts: Vector3[] = [], steps = top ? 14 : 28, span = top ? Math.PI : Math.PI * 2
        for (let i = 0; i <= steps; i++) {
          const t = i / steps * span, c = Math.cos(t), s = Math.sin(t), e = 2 / power
          pts.push(new Vector3(k * w * Math.sign(c) * Math.abs(c) ** e, (yt + yb) / 2 + k * (yt - yb) / 2 * Math.sign(s) * Math.abs(s) ** e + (top ? 0 : 0), 0))
        }
        return pts
      }
      const first = sections[0]!, last = sections[sections.length - 1]!
      const list = [[first[0] - 0.09, first, 0.08], [first[0] - 0.03, first, 0.6], ...sections.map(s => [s[0], s, 1] as const), [last[0] + 0.03, last, 0.7], [last[0] + 0.09, last, 0.12]] as const
      const pathArray = list.map(([z, s, k]) => ring(s[1] + grow, s[2] + grow, s[3] - (top ? -grow : grow), k).map(p => (p.z = z, p)))
      group.push([MeshBuilder.CreateRibbon('loft', { pathArray, closePath: !top, sideOrientation: Mesh.DOUBLESIDE }, scene), color])
    }

    // --- Chassis and bent-tube roll cage -------------------------------------------------
    sides(s => {
      tube(body, [[.46, -.5, 1.55], [.52, -.52, 1], [.54, -.52, 0], [.52, -.5, -1], [.46, -.42, -1.7], [.5, -.38, -1.88]].map(p => mx(s, p as P)), .042, CHAR)
      // A-pillar, roof rail and main hoop as one continuous bend.
      tube(body, [[.52, -.46, .92], [.51, -.02, .82], [.47, .4, .62], [.44, .68, .4], [.43, .75, .12], [.43, .75, -.3], [.45, .66, -.58], [.49, .36, -.7], [.52, -.06, -.76], [.53, -.46, -.78]].map(p => mx(s, p as P)), .037, ORANGE)
      tube(body, [[.45, .64, -.6], [.43, .4, -1], [.42, .14, -1.45], [.44, -.15, -1.72], [.5, -.38, -1.86]].map(p => mx(s, p as P)), .034, ORANGE)
      tube(body, [[.52, .06, .84], [.54, .08, .1], [.53, .06, -.74]].map(p => mx(s, p as P)), .032, ORANGE)
      tube(body, [[.54, -.44, .45], [.55, -.2, -.1], [.54, .04, -.7]].map(p => mx(s, p as P)), .028, ORANGE, false)
      // Coilover towers.
      tube(body, [[.5, -.5, 1.4], [.5, -.14, 1.4], [.5, .1, 1.4]].map(p => mx(s, p as P)), .032, ORANGE, false)
      tube(body, [[.5, .1, 1.4], [.51, .04, .84]].map(p => mx(s, p as P)), .028, ORANGE, false)
      tube(body, [[.44, -.5, -1.4], [.44, -.15, -1.4], [.44, .2, -1.38]].map(p => mx(s, p as P)), .03, ORANGE, false)
      // Rim hoop that cups the bonnet, in the manner of a dune buggy.
      tube(body, [[.52, -.04, .84], [.56, -.1, 1.25], [.55, -.14, 1.7], [.4, -.16, 1.96], [.1, -.17, 2.02]].map(p => mx(s, p as P)), .034, ORANGE)
      // Bull bar.
      tube(body, [[.5, -.46, 1.55], [.6, -.3, 1.86], [.48, -.24, 2.05], [.1, -.25, 2.1]].map(p => mx(s, p as P)), .04, DARK)
      // Seats.
      const x = s * 0.25
      ellipsoid(body, CHAR, [x, -.36, -.15], [.46, .14, .52])
      ellipsoid(body, CHAR, [x, .0, -.47], [.44, .7, .16], [-.2, 0, 0])
      ellipsoid(body, DARK, [x - .21 * s * -1, .0, -.4], [.08, .52, .24], [-.2, 0, 0])
      ellipsoid(body, DARK, [x + .21 * s, .0, -.4], [.08, .52, .24], [-.2, 0, 0])
      ellipsoid(body, CHAR, [x, .4, -.58], [.3, .2, .08], [-.2, 0, 0])
      // Rear tail lamp and brake light.
      place(tail, MeshBuilder.CreateSphere('tail', { diameter: 1, segments: 14 }, scene), '#ffffff', [s * .54, -.2, -1.93], [0, 0, 0], [.12, .18, .05])
    })
    for (const [z, y] of [[.38, .74], [-.32, .74]] as const) tube(body, [[-.44, y, z], [0, y + .06, z], [.44, y, z]], .033, ORANGE)
    tube(body, [[-.5, .36, -.7], [0, .4, -.7], [.5, .36, -.7]], .03, ORANGE)
    tube(body, [[-.5, -.5, .9], [.5, -.5, .9]], .035, CHAR, false); tube(body, [[-.5, -.5, -.3], [.5, -.5, -.3]], .035, CHAR, false)
    tube(body, [[-.46, -.5, -1.2], [.46, -.5, -1.2]], .035, CHAR, false)
    tube(body, [[-.5, -.4, -1.86], [-.58, -.4, -1.96], [-.3, -.4, -2.04], [.3, -.4, -2.04], [.58, -.4, -1.96], [.5, -.4, -1.86]], .04, DARK)
    // Winch and nose lamps.
    place(body, MeshBuilder.CreateBox('winch', { width: .32, height: .14, depth: .16 }, scene), DARK, [0, -.3, 2.0])
    cyl(metal, STEEL, [0, -.29, 2.0], .05, .28, 'x')
    place(body, MeshBuilder.CreateTorus('hook', { diameter: .09, thickness: .018, tessellation: 18 }, scene), '#d0261a', [.2, -.3, 2.1], [0, 0, 0])

    // --- Body panels ---------------------------------------------------------------------
    const nose: [number, number, number, number][] = [[.55, .5, .03, -.46], [.9, .52, 0, -.46], [1.3, .53, -.1, -.46], [1.7, .5, -.19, -.43], [1.95, .4, -.26, -.38]]
    loft(nose, CHAR, body, false, 0, 2.2); loft(nose, BRAND, body, true, .012, 2.1)
    loft([[-.8, .5, -.15, -.5], [-1.1, .5, -.1, -.5], [-1.5, .46, -.14, -.48]], CHAR)
    sides(s => {
      const rows = [-.46, .0].map(y => [.85, .3, -.4, -.78].map(z => new Vector3(s * .53, y + (z < -.5 ? .1 * (y + .46) * 2 : 0), z)))
      body.push([MeshBuilder.CreateRibbon('door', { pathArray: rows, sideOrientation: Mesh.DOUBLESIDE }, scene), CHAR])
    })
    // Dash, steering column and gauge pod.
    ellipsoid(body, DARK, [0, .04, .62], [1.0, .12, .3])
    // Fuel tank strapped behind the seats, as on the classic dune buggy.
    cyl(metal, '#7a8088', [0, .12, -1.0], .15, .78, 'x')
    for (const x of [-.22, .22]) place(body, MeshBuilder.CreateTorus('strap', { diameter: .31, thickness: .022, tessellation: 24 }, scene), DARK, [x, .12, -1.0], [0, 0, Math.PI / 2])
    // Engine, header and exhaust.
    ellipsoid(body, DARK, [0, -.26, -1.15], [.5, .34, .45])
    sides(s => { cyl(metal, STEEL, [s * .16, -.1, -1.2], .08, .34, 'z'); cyl(body, ORANGE, [s * .16, -.1, -1.37], .075, .06, 'z') })
    tube(metal, [[.2, -.3, -1.0], [.33, -.3, -1.3], [.4, -.29, -1.6]], .028, STEEL)
    cyl(metal, STEEL, [.4, -.28, -1.62], .062, .46, 'z')
    cyl(metal, '#e5e7ea', [.4, -.28, -1.93], .052, .1, 'z', .066)
    cyl(body, '#050505', [.4, -.28, -1.985], .048, .01, 'z')

    // --- Driver in a bucket seat (right-hand drive) --------------------------------------
    const xd = .25
    ellipsoid(body, '#2e4a6a', [xd, .02, -.34], [.34, .6, .22], [-.2, 0, 0])
    ellipsoid(body, '#2e4a6a', [xd, -.22, -.12], [.3, .16, .42])
    ellipsoid(body, '#2e4a6a', [xd, -.2, .25], [.22, .16, .5], [.05, 0, 0])
    ellipsoid(body, '#f4efe4', [xd, .47, -.41], [.31, .33, .34])
    ellipsoid(body, '#0d1013', [xd, .47, -.265], [.25, .075, .1])
    place(body, MeshBuilder.CreateTorus('stripe', { diameter: .3, thickness: .03, tessellation: 24 }, scene), ORANGE, [xd, .54, -.4], [0, 0, 0], [1, 1, 1.05])
    for (const k of [-1, 1]) {
      tube(body, [[xd + k * .17, .22, -.36], [xd + k * .2, .08, -.05], [xd + k * .1, .1, .22]], .042, '#2e4a6a')
      ellipsoid(body, '#111', [xd + k * .1, .1, .24], [.1, .1, .1])
      tube(body, [[xd + k * .1, .38, -.5], [xd + k * .09, .1, -.33], [xd + k * .05, -.22, -.18]], .016, ORANGE, false)
    }

    // --- Roof light bar: four round lamps ------------------------------------------------
    for (const x of [-.36, -.12, .12, .36]) {
      place(body, MeshBuilder.CreateCylinder('housing', { diameter: .2, height: .12, tessellation: 28 }, scene), DARK, [x, .9, .4], [Math.PI / 2, 0, 0])
      place(metal, MeshBuilder.CreateTorus('bezel', { diameter: .2, thickness: .016, tessellation: 28 }, scene), STEEL, [x, .9, .46], [Math.PI / 2, 0, 0])
      place(lens, MeshBuilder.CreateSphere('lens', { diameter: .18, segments: 16 }, scene), '#fff3cf', [x, .9, .455], [0, 0, 0], [1, 1, .35])
      cyl(metal, STEEL, [x, .81, .38], .014, .09)
      for (const dy of [-.045, 0, .045]) place(body, MeshBuilder.CreateBox('grille', { width: .17, height: .012, depth: .012 }, scene), DARK, [x, .9 + dy, .472])
    }
    sides(s => {
      place(body, MeshBuilder.CreateCylinder('headlamp', { diameter: .15, height: .09, tessellation: 24 }, scene), DARK, [s * .37, -.17, 1.94], [Math.PI / 2, 0, 0])
      place(metal, MeshBuilder.CreateTorus('headlamp bezel', { diameter: .15, thickness: .013, tessellation: 24 }, scene), STEEL, [s * .37, -.17, 1.99], [Math.PI / 2, 0, 0])
      place(lens, MeshBuilder.CreateSphere('headlamp lens', { diameter: .13, segments: 14 }, scene), '#fff6dc', [s * .37, -.17, 1.99], [0, 0, 0], [1, 1, .3])
    })

    this.body = Mesh.MergeMeshes(body.map(([m, hex]) => {
      const c = Color3.FromHexString(hex).toLinearSpace(), colors = new Float32Array(m.getTotalVertices() * 4)
      for (let i = 0; i < colors.length; i += 4) colors.set([c.r, c.g, c.b, 1], i)
      m.setVerticesData(VertexBuffer.ColorKind, colors); return m
    }), true, true)!
    this.body.name = 'buggy body'; this.body.material = bodyMat; this.body.parent = this.root; this.body.isPickable = false
    const bake = (g: Group, name: string, mat: PBRMaterial) => {
      for (const [m, hex] of g) {
        const c = Color3.FromHexString(hex).toLinearSpace(), colors = new Float32Array(m.getTotalVertices() * 4)
        for (let i = 0; i < colors.length; i += 4) colors.set([c.r, c.g, c.b, 1], i)
        m.setVerticesData(VertexBuffer.ColorKind, colors)
      }
      const mesh = Mesh.MergeMeshes(g.map(([m]) => m), true, true)!
      mesh.name = name; mesh.material = mat; mesh.parent = this.root; mesh.isPickable = false; return mesh
    }
    bake(metal, 'buggy metal', metalMat); bake(lens, 'buggy lamps', lensMat); bake(tail, 'buggy tail lamps', this.tailMaterial)

    // --- Wheels: lathe tyre with procedural tread, multi-spoke rim ----------------------
    const half: [number, number][] = [[0, .43], [.06, .429], [.11, .423], [.155, .408], [.19, .383], [.213, .35], [.226, .318], [.222, .288], [.204, .268], [.168, .258], [.14, .256]]
    const profile: [number, number][] = [...half.slice(1).reverse().map(([a, r]) => [-a, r] as [number, number]), ...half]
    const { mesh: tyre, arc } = revolve(scene, profile, 64)
    const tread = profile.findIndex(([, r]) => r >= .4), tread1 = profile.length - 1 - [...profile].reverse().findIndex(([, r]) => r >= .4)
    const tex = tyreTextures(scene, arc[tread]!, arc[tread1]!)
    const tyreMat = pbr(scene, 'tyre', '#ffffff', 0, 0.88)
    tyreMat.albedoTexture = tex.albedo; tyreMat.bumpTexture = tex.normal; tyreMat.bumpTexture.level = 1.4
    tyre.material = tyreMat
    tyre.setVerticesData(VertexBuffer.ColorKind, new Float32Array(tyre.getTotalVertices() * 4).fill(1))
    const rim: Group = []
    const barrel = MeshBuilder.CreateCylinder('barrel', { diameter: .5, height: .3, tessellation: 40, cap: Mesh.NO_CAP, sideOrientation: Mesh.DOUBLESIDE }, scene)
    place(rim, barrel, '#17191c', [0, 0, 0], [0, 0, Math.PI / 2])
    cyl(rim, '#7d8289', [.06, 0, 0], .2, .015, 'x')
    for (const x of [-.145, .152]) place(rim, MeshBuilder.CreateTorus('lip', { diameter: .5, thickness: .042, tessellation: 44 }, scene), x > 0 ? ORANGE : '#3a3d42', [x, 0, 0], [0, 0, Math.PI / 2])
    for (let i = 0; i < 10; i++) {
      const ang = i * Math.PI / 5
      place(rim, MeshBuilder.CreateCylinder('spoke', { diameterTop: .05, diameterBottom: .075, height: .2, tessellation: 12 }, scene), ORANGE,
        [.128, Math.cos(ang) * .155, Math.sin(ang) * .155], [ang, 0, 0], [.42, 1, 1])
    }
    cyl(rim, ORANGE, [.14, 0, 0], .075, .04, 'x')
    for (let i = 0; i < 5; i++) { const ang = i * Math.PI * 2 / 5; cyl(rim, STEEL, [.16, Math.cos(ang) * .045, Math.sin(ang) * .045], .014, .03, 'x') }
    for (const [m, hex] of rim) {
      const c = Color3.FromHexString(hex).toLinearSpace(), colors = new Float32Array(m.getTotalVertices() * 4)
      for (let i = 0; i < colors.length; i += 4) colors.set([c.r, c.g, c.b, 1], i)
      m.setVerticesData(VertexBuffer.ColorKind, colors)
    }
    const rimMesh = Mesh.MergeMeshes(rim.map(([m]) => m), true, true)!
    rimMesh.material = pbr(scene, 'rim', '#ffffff', env ? 0.6 : 0.3, 0.32)
    this.wheelSource = Mesh.MergeMeshes([tyre, rimMesh], true, true, undefined, false, true)!
    this.wheelSource.name = 'wheel source'; this.wheelSource.isVisible = false; this.wheelSource.isPickable = false

    // Suspension parts, instanced so every corner animates for free.
    const strutSource = MeshBuilder.CreateCylinder('arm', { diameter: .065, height: 1, tessellation: 12 }, scene)
    const damperSource = MeshBuilder.CreateCylinder('damper', { diameter: .1, height: .34, tessellation: 18 }, scene)
    const rodSource = MeshBuilder.CreateCylinder('rod', { diameter: .04, height: 1, tessellation: 12 }, scene)
    const coilPath: Vector3[] = []
    for (let i = 0; i <= 160; i++) { const t = i / 160, a = t * Math.PI * 2 * 9; coilPath.push(new Vector3(Math.cos(a) * .075, t, Math.sin(a) * .075)) }
    const coilSource = MeshBuilder.CreateTube('coil', { path: coilPath, radius: .014, tessellation: 7, cap: Mesh.CAP_ALL }, scene)
    for (const m of [strutSource, damperSource, rodSource]) m.bakeTransformIntoVertices(Matrix.Translation(0, m === damperSource ? .17 : .5, 0))
    strutSource.material = pbr(scene, 'arm', CHAR, 0.8, 0.4); rodSource.material = pbr(scene, 'rod', '#e8eaec', 1, 0.3)
    damperSource.material = pbr(scene, 'damper', '#ffc21a', 0.7, 0.3); coilSource.material = pbr(scene, 'coil', '#e2271c', 0.5, 0.35)
    this.sources = [strutSource, damperSource, rodSource, coilSource]
    for (const m of this.sources) { m.isVisible = false; m.isPickable = false }
    const inst = (source: Mesh, name: string, parent: TransformNode = this.root) => {
      const m = source.createInstance(name); m.parent = parent; m.rotationQuaternion = Quaternion.Identity(); m.isPickable = false; return m
    }
    for (let i = 0; i < 4; i++) {
      const hub = new TransformNode('hub', scene), steer = new TransformNode('wheel steer', scene), spin = new TransformNode('wheel spin', scene)
      hub.parent = this.root; steer.parent = hub; spin.parent = steer
      const mesh = this.wheelSource.createInstance('wheel ' + i); mesh.parent = spin; this.wheelMeshes.push(mesh)
            this.wheels.push({ hub, steer, spin, arms: Array.from({ length: 5 }, () => inst(strutSource, 'arm')), body: inst(damperSource, 'damper'), rod: inst(rodSource, 'rod'), coil: inst(coilSource, 'coil') })
    }
    const spare = this.wheelSource.createInstance('spare wheel'); spare.parent = this.root; spare.position.set(0, .08, -1.78)
    spare.rotationQuaternion = Quaternion.RotationAxis(Vector3.Right(), -.2).multiply(Quaternion.RotationAxis(Vector3.Up(), Math.PI / 2))
    this.wheelMeshes.push(spare)

    // Steering wheel turns with the front wheels.
    const wheelParts: Group = []
    place(wheelParts, MeshBuilder.CreateTorus('steering', { diameter: .3, thickness: .034, tessellation: 28 }, scene), '#15171a', [0, 0, 0], [Math.PI / 2, 0, 0])
    for (const a of [0, 2.1, 4.2]) place(wheelParts, MeshBuilder.CreateCylinder('spoke', { diameter: .025, height: .14, tessellation: 8 }, scene), STEEL, [Math.sin(a) * .07, Math.cos(a) * .07, 0], [Math.PI / 2, 0, -a], [1, 1, 1])
    for (const [m, hex] of wheelParts) { const c = Color3.FromHexString(hex).toLinearSpace(), cs = new Float32Array(m.getTotalVertices() * 4); for (let i = 0; i < cs.length; i += 4) cs.set([c.r, c.g, c.b, 1], i); m.setVerticesData(VertexBuffer.ColorKind, cs) }
    const wheelMesh = Mesh.MergeMeshes(wheelParts.map(([m]) => m), true, true)!
    wheelMesh.material = bodyMat; wheelMesh.isPickable = false
    const column = new TransformNode('steering column', scene); column.parent = this.root; column.position.set(xd, .1, .24); column.rotation.x = -.95
    this.wheelNode = new TransformNode('steering turn', scene); this.wheelNode.parent = column; wheelMesh.parent = this.wheelNode

    this.shadow = contactPatch(scene).createInstance('buggy shadow')
    this.shadow.scaling.set(1.94, 1, 2.85)
    this.shadow.isPickable = false

    this.particles = new ParticleSystem('spray and dust', 200, scene)
    const bytes = new Uint8Array(32 * 32 * 4)
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const a = Math.max(0, 1 - Math.hypot(x - 15.5, y - 15.5) / 15.5)
      bytes.set([255, 255, 255, a * a * 180], (y * 32 + x) * 4)
    }
    this.particles.particleTexture = RawTexture.CreateRGBATexture(bytes, 32, 32, scene, false, false, Texture.BILINEAR_SAMPLINGMODE)
    this.particles.emitter = Vector3.Zero(); this.particles.minEmitBox.set(-1, -0.4, -1.6); this.particles.maxEmitBox.set(1, -0.4, -1)
    this.particles.minLifeTime = 0.3; this.particles.maxLifeTime = 0.9; this.particles.minSize = 0.12; this.particles.maxSize = 0.6
    this.particles.direction1.set(-2, 1, -1); this.particles.direction2.set(2, 3, 0)
    this.particles.gravity.set(0, -2, 0); this.particles.minEmitPower = 0.7; this.particles.maxEmitPower = 2
    this.particles.blendMode = ParticleSystem.BLENDMODE_STANDARD; this.particles.emitRate = 0; this.particles.start()
  }
  get shadowCasters() { return [this.body, this.wheelSource, ...this.wheelMeshes] }
  update(vehicle: Vehicle, alpha: number, dt: number, active: boolean) {
    const pose = vehicle.interpolated(alpha)
    this.root.position.copyFrom(pose.position); this.root.rotationQuaternion!.copyFrom(pose.rotation)
    this.spin += vehicle.signedSpeed / WHEEL_R * dt
    vehicle.wheels.forEach((wheel, i) => {
      const w = this.wheels[i]!, s = wheel.mount.x < 0 ? -1 : 1, z = wheel.mount.z, hubY = wheel.mount.y - wheel.length
      w.hub.position.set(wheel.mount.x, hubY, z)
      w.steer.rotation.y = (z > 0 ? -vehicle.steerAngle : 0) + (s < 0 ? Math.PI : 0)
      w.spin.rotation.x = s * this.spin
      const A = (x: number, y: number, zz: number) => new Vector3(s * x, y, zz)
      // Wishbones and upright from chassis pivots to the hub.
      strut(w.arms[0]!, A(.4, -.5, z + .28), A(.82, hubY - .14, z)); strut(w.arms[1]!, A(.4, -.5, z - .28), A(.82, hubY - .14, z))
      strut(w.arms[2]!, A(.42, -.3, z + .24), A(.82, hubY + .17, z)); strut(w.arms[3]!, A(.42, -.3, z - .24), A(.82, hubY + .17, z))
      strut(w.arms[4]!, A(.82, hubY - .14, z), A(.82, hubY + .17, z))
      // Coilover: body hangs from the chassis, rod rises from the hub, and the spring stretches between.
      const top = A(z > 0 ? .5 : .44, z > 0 ? .1 : .2, z), bottom = A(.78, hubY + .18, z), d = Vector3.Distance(top, bottom)
      strut(w.body, top, bottom, 1); strut(w.rod, bottom, top, Math.max(0.04, d - 0.26)); strut(w.coil, Vector3.Lerp(bottom, top, 0.06 / d), top, Math.max(0.1, d - 0.12))
    })
    const braking = vehicle.braking
    this.glow += (braking - this.glow) * Math.min(1, dt * 20 + (dt === 0 ? 1 : 0))
    this.tailMaterial.emissiveColor.set(0.95, 0.02, 0.01).scaleInPlace(0.25 + this.glow * 0.75)
    this.wheelNode.rotation.z = -vehicle.steerAngle * 2.4
    const contact = vehicle.wheels.find(w => w.grounded)
    this.shadow.isVisible = !!contact
    if (contact) {
      const n = contact.normal, p = pose.position
      const y = contact.point.y - ((p.x-contact.point.x)*n.x+(p.z-contact.point.z)*n.z)/Math.max(n.y,.2)
      this.shadow.position.set(p.x,y+.092,p.z)
      this.shadow.rotationQuaternion = Quaternion.FromUnitVectorsToRef(Vector3.Up(),n,Quaternion.Identity())
        .multiply(Quaternion.RotationAxis(Vector3.Up(),Math.atan2(vehicle.forward.x,vehicle.forward.z)))
    }
    const water = vehicle.wheels.some(w => w.water > 0.08 && w.grounded)
    const loose = vehicle.surface === Surface.Dirt || vehicle.surface === Surface.Mud || vehicle.surface === Surface.Sand
    this.particles.emitter = pose.position
    this.particles.emitRate = active && vehicle.grounded ? Math.min(90, vehicle.speed * (water ? 5 : loose ? 1.3 : 0)) : 0
    const color = water ? new Color3(0.6, 0.8, 0.8) : vehicle.surface === Surface.Mud ? new Color3(0.28, 0.23, 0.18) : new Color3(0.65, 0.58, 0.4)
    this.particles.color1 = Color4.FromColor3(color, 0.35); this.particles.color2 = Color4.FromColor3(color, 0.1)
    this.particles.colorDead = Color4.FromColor3(color, 0)
  }
  dispose() { this.root.dispose(); this.wheelSource.dispose(); for (const m of this.sources) m.dispose(); this.particles.dispose() }
}

const DIR = new Vector3()
/** Points a unit-length y-axis instance from a towards b; `length` scales the instance along its axis. */
function strut(mesh: InstancedMesh, a: Vector3, b: Vector3, length?: number) {
  b.subtractToRef(a, DIR)
  const d = DIR.length()
  mesh.position.copyFrom(a)
  Quaternion.FromUnitVectorsToRef(Vector3.Up(), DIR.scaleInPlace(1 / d), mesh.rotationQuaternion!)
  mesh.scaling.y = length ?? d
}
