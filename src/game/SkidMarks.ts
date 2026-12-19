import { Color3, Mesh, StandardMaterial, VertexBuffer, VertexData } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import type { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { Surface } from '../world/Roads'
import type { SurfaceId } from '../world/Roads'

export const SKID = {
  quads: 1600, // ring buffer size: the oldest marks are overwritten
  halfWidth: 0.2, // half the width of a tyre mark (m)
  step: 0.3, // minimum distance between samples (m)
  lift: 0.06, // height above the ground along its normal (m)
}
// rgba per surface: near-black rubber on tarmac, a darker rut of the surface colour elsewhere.
const COLORS: Record<SurfaceId, number[]> = {
  [Surface.Grass]: [0.2, 0.17, 0.07, 0.55], [Surface.Mud]: [0.1, 0.06, 0.035, 0.7], [Surface.Rock]: [0.3, 0.28, 0.26, 0.45],
  [Surface.Sand]: [0.55, 0.42, 0.27, 0.5], [Surface.Water]: [0, 0, 0, 0], [Surface.Tarmac]: [0.02, 0.02, 0.025, 0.65],
  [Surface.Dirt]: [0.42, 0.27, 0.15, 0.6],
}
interface Trail { x: number; y: number; z: number; ax: number; ay: number; az: number; bx: number; by: number; bz: number }

/** One ring-buffer mesh of tyre marks that follow the terrain. Never touches the simulation. */
export class SkidMarks {
  private mesh: Mesh
  private positions = new Float32Array(SKID.quads * 12)
  private colors = new Float32Array(SKID.quads * 16)
  private next = 0
  private dirty = false
  private trails = new Map<number, Trail>()

  constructor(scene: Scene) {
    const indices: number[] = []
    for (let q = 0; q < SKID.quads; q++) indices.push(q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3)
    const data = new VertexData()
    Object.assign(data, { positions: this.positions, colors: this.colors, indices })
    this.mesh = new Mesh('tyre marks', scene)
    data.applyToMesh(this.mesh, true)
    const material = new StandardMaterial('tyre marks', scene)
    material.disableLighting = true; material.emissiveColor = Color3.White(); material.backFaceCulling = false
    material.zOffset = -2
    this.mesh.material = material; this.mesh.hasVertexAlpha = true
    this.mesh.isPickable = false; this.mesh.alwaysSelectAsActiveMesh = true
  }

  /** Call every frame per wheel with its ground contact; `on` while it is sliding on the ground (not in water or the air). */
  mark(key: number, point: Vector3, normal: Vector3, surface: SurfaceId, on: boolean) {
    const prev = this.trails.get(key)
    if (!on || surface === Surface.Water) { this.trails.delete(key); return }
    const x = point.x + normal.x * SKID.lift, y = point.y + normal.y * SKID.lift, z = point.z + normal.z * SKID.lift
    if (!prev) { this.trails.set(key, { x, y, z, ax: x, ay: y, az: z, bx: x, by: y, bz: z }); return }
    const dx = x - prev.x, dy = y - prev.y, dz = z - prev.z, d2 = dx * dx + dy * dy + dz * dz
    if (d2 < SKID.step ** 2) return
    if (d2 > 36) { this.trails.delete(key); return } // teleport or reset: start a new line
    // The mark's width runs across the direction of travel, in the ground plane: normal x direction.
    let sx = normal.y * dz - normal.z * dy, sy = normal.z * dx - normal.x * dz, sz = normal.x * dy - normal.y * dx
    const k = SKID.halfWidth / Math.hypot(sx, sy, sz)
    sx *= k; sy *= k; sz *= k
    const ax = x - sx, ay = y - sy, az = z - sz, bx = x + sx, by = y + sy, bz = z + sz
    if (prev.ax === prev.x) { prev.ax = prev.x - sx; prev.ay = prev.y - sy; prev.az = prev.z - sz; prev.bx = prev.x + sx; prev.by = prev.y + sy; prev.bz = prev.z + sz }
    this.positions.set([prev.ax, prev.ay, prev.az, prev.bx, prev.by, prev.bz, bx, by, bz, ax, ay, az], this.next * 12)
    const c = COLORS[surface]
    for (let i = 0; i < 4; i++) this.colors.set(c, this.next * 16 + i * 4)
    this.next = (this.next + 1) % SKID.quads
    this.dirty = true
    prev.x = x; prev.y = y; prev.z = z; prev.ax = ax; prev.ay = ay; prev.az = az; prev.bx = bx; prev.by = by; prev.bz = bz
  }

  /** Upload new marks once per frame. */
  flush() {
    if (!this.dirty) return
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.positions)
    this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.colors)
    this.dirty = false
  }

  dispose() { this.mesh.material?.dispose(); this.mesh.dispose() }
}
