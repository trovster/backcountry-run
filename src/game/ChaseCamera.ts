import { FreeCamera, Vector3 } from '@babylonjs/core'
import type { Scene } from '@babylonjs/core'
import type { Vehicle } from './Vehicle'
import type { World } from '../world/World'

const SWING_SECONDS = 1.8, ZOOM_SECONDS = 1.1, DOLLY = 1.6 // the swing ends this many times further out along the chase camera's own sight line
const SHOWCASE_BACK = 1.15 // the start screen sits a little further out, so the sweep opens wide
const smooth = (t: number) => t * t * (3 - 2 * t)
interface Pose { pos: Vector3; target: Vector3; fov: number }

export class ChaseCamera {
  camera: FreeCamera
  private sweep?: { t: number; p: Vector3; from: Pose; to: Pose; wide: Vector3; a: number; da: number; r: number[]; y: number[] }
  private direction = new Vector3(0, 0, 1)
  private up = new Vector3(0, 1, 0)
  private jolt = 0
  private aim = new Vector3() // camera.getTarget() lags a render behind setTarget(), so keep the target here
  constructor(scene: Scene) {
    this.camera = new FreeCamera('chase camera', new Vector3(0, 16, -9), scene)
    this.camera.minZ = 0.15; this.camera.maxZ = 2000; this.camera.fov = 0.86
    this.camera.inputs.clear()
  }
  showcase(vehicle: Vehicle) {
    const p = vehicle.position
    const aspect = this.camera.getEngine().getAspectRatio(this.camera)
    const portrait = aspect < 1
    this.camera.position.copyFrom(p).addInPlaceFromFloats(5.42 * SHOWCASE_BACK, 1.94 * SHOWCASE_BACK, -6.31 * SHOWCASE_BACK)
    this.camera.fov = portrait ? Math.max(1.24, 2*Math.atan(.39/aspect)) : Math.max(.79,2*Math.atan(.59/aspect))
    const shift = portrait ? 0 : Math.min(2.5,aspect * 1.16)
    this.camera.setTarget(this.aim = p.add(new Vector3(-shift, portrait ? 1.55 : .28, -shift * .85)))
  }
  /** Intro: swing round the car from the showcase pose to behind it, pulled well back on the chase sight line (phase 1), then dolly straight in to the exact chase pose (phase 2). The car sits still, so the end poses are known up front. */
  beginSweep(vehicle: Vehicle, world: World) {
    this.showcase(vehicle)
    const c = this.camera, p = vehicle.position.clone()
    const from = { pos: c.position.clone(), target: this.aim, fov: c.fov }
    this.update(vehicle, world, 1, 0, true)
    const to = { pos: c.position.clone(), target: this.aim, fov: c.fov }
    const wide = to.target.add(to.pos.subtract(to.target).scale(DOLLY)) // so the zoom is a straight push along the view
    const polar = (v: Vector3) => ({ a: Math.atan2(v.z - p.z, v.x - p.x), r: Math.hypot(v.x - p.x, v.z - p.z), y: v.y })
    const a = polar(from.pos), b = polar(wide)
    this.sweep = { t: 0, p, from, to, wide, a: a.a, da: Math.atan2(Math.sin(b.a - a.a), Math.cos(b.a - a.a)), r: [a.r, b.r], y: [a.y, b.y] }
    this.sweepStep(0)
  }
  get sweeping() { return !!this.sweep }
  /** Advances the intro; returns true on the frame it lands exactly on the chase pose. */
  sweepStep(dt: number) {
    const s = this.sweep
    if (!s) return false
    s.t = Math.min(1, s.t + dt / (SWING_SECONDS + ZOOM_SECONDS))
    const swing = Math.min(1, s.t * (SWING_SECONDS + ZOOM_SECONDS) / SWING_SECONDS), zoom = Math.max(0, (s.t * (SWING_SECONDS + ZOOM_SECONDS) - SWING_SECONDS) / ZOOM_SECONDS)
    const e = smooth(swing), z = smooth(zoom), mix = (x: number, y: number, k: number) => x + (y - x) * k
    if (s.t >= 1) this.camera.position.copyFrom(s.to.pos)
    else if (zoom > 0) Vector3.LerpToRef(s.wide, s.to.pos, z, this.camera.position)
    else {
      const angle = s.a + s.da * e, r = mix(s.r[0], s.r[1], e)
      this.camera.position.set(s.p.x + Math.cos(angle) * r, mix(s.y[0], s.y[1], e), s.p.z + Math.sin(angle) * r)
    }
    this.camera.setTarget(s.t >= 1 ? s.to.target : Vector3.Lerp(s.from.target, s.to.target, e))
    this.camera.fov = s.t >= 1 ? s.to.fov : mix(s.from.fov, s.to.fov, e)
    if (s.t < 1) return false
    this.sweep = undefined
    return true
  }
  shake(amount: number) { this.jolt = Math.max(this.jolt, Math.min(1, amount)) }
  update(vehicle: Vehicle, world: World, alpha: number, dt: number, snap = false) {
    const ease = (rate: number) => snap ? 1 : 1 - Math.exp(-rate * dt)
    const pose = vehicle.interpolated(alpha), forward = vehicle.forward
    forward.y *= 0.2; forward.normalize()
    this.direction = Vector3.Lerp(this.direction, forward, ease(4)).normalize()
    // Keep the horizon mostly level, even when the buggy rolls.
    const bodyUp = vehicle.up
    const desiredUp = new Vector3(bodyUp.x * 0.12, 1, bodyUp.z * 0.12).normalize()
    this.up = Vector3.Lerp(this.up, desiredUp, ease(3)).normalize()
    const speed = Math.min(1, vehicle.speed / 65)
    const target = pose.position.subtract(this.direction.scale(8.35 + speed * .9)).add(new Vector3(0, 2.49 + speed * 0.55, 0))
    const ground = world.groundAt(target.x, target.z, target.y)
    target.y = Math.max(target.y, ground.height + 1.1)
    // Inside the tunnel keep the camera beneath the arch.
    for (const f of world.features) if (f.kind === 'tunnel' && Math.abs(target.x - f.x) < f.halfWidth && Math.abs(target.z - f.z) < f.halfLength && pose.position.y < f.y + 6) target.y = Math.min(target.y, f.y + 4.2)
    if (!snap) this.camera.position.addInPlace(vehicle.velocity.scale(dt))
    Vector3.LerpToRef(this.camera.position, target, ease(8), this.camera.position)
    this.camera.upVector.copyFrom(this.up)
    this.camera.setTarget(this.aim = pose.position.add(new Vector3(0, 0.36, 0)).add(this.direction.scale(4 + speed * 3)))
    this.camera.fov += (0.82 + speed * 0.15 - this.camera.fov) * ease(3)
    if (this.jolt > 0.01) {
      this.camera.position.y += Math.sin(performance.now() * 0.06) * this.jolt * 0.12
      this.jolt *= Math.exp(-9 * dt)
    }
  }
}
