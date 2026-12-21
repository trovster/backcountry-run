import { Quaternion, Vector3 } from 'three'
import { clamp } from '../world/Noise'
import { Surface } from '../world/Roads'
import type { SurfaceId } from '../world/Roads'
import type { GroundWorld } from '../world/World'
import type { Collider, Wall } from '../world/Obstacles'

export const TUNING = {
  mass: 600, inertia: new Vector3(460, 850, 740), gravity: 9.81,
  spring: 24500, damping: 2850, restLength: 0.64, travel: 0.4, wheelRadius: 0.43,
  antiRoll: 2900, rollCenter: 0.28, engineForce: 6400, brakeForce: 11000, drag: 1.05,
  lateralStiffness: 7.5, steerAngle: 0.49, waterDrag: 1000, waterDragDepth: 1.2, wetGripMin: 0.45, // drag scales with depth up to waterDragDepth (m); traction never drops below wetGripMin
  // Heavy turning: fraction of speed shed per radian turned (reference game: 0.45), yaw rate counted up to turnScrubMax rad/s.
  turnScrub: 0.3, turnScrubMax: 1.8,
  skidSlip: 3, // sideways tyre speed (m/s) where cornering starts to mark the ground
  // Solid scenery: footprint half sizes (m), restitution, share of the off-centre spin kept and its cap (rad/s), sliding friction.
  halfWidth: 1.05, halfLength: 1.85, hitBounce: 0.25, hitSpin: 0.5, hitSpinMax: 5, hitFriction: 0.12,
  // Air control once all wheels leave the ground: forward/back pitch towards ±airPitchMax, left/right roll towards ±airRollMax (rad);
  // stiffness 1/s², angular acceleration cap rad/s².
  airPitchMax: 0.75, airRollMax: 0.5, airStiffness: 14, airAccel: 6,
  grip: [0.73, 0.35, 0.9, 0.57, 0.5, 1.08, 0.82],
  rollingDrag: [0.025, 0.19, 0.035, 0.075, 0.08, 0.013, 0.035],
}
export interface DriveInput { steer: number; throttle: number; brake: number; handbrake: number }
export interface Wheel {
  mount: Vector3; length: number; compression: number; grounded: boolean
  surface: SurfaceId; point: Vector3; normal: Vector3; load: number; slip: number; water: number
  /** 0..1: sliding hard enough to leave a mark (handbrake, locked braking or heavy cornering). */
  skid: number
}
/** obstacle: closing speed (m/s) against a tree or rock; wall: against bridges, tunnels and the map edge. */
export interface VehicleEvents { landing: number; bottomOut: number; wall: number; splash: number; obstacle: number }
/** Closest points between 2D segments p1-p2 and q1-q2 (x, z pairs): [on p, on q]. */
function closestOnSegments(p1x: number, p1z: number, p2x: number, p2z: number, q1x: number, q1z: number, q2x: number, q2z: number) {
  const d1x = p2x - p1x, d1z = p2z - p1z, d2x = q2x - q1x, d2z = q2z - q1z, rx = p1x - q1x, rz = p1z - q1z
  const a = d1x * d1x + d1z * d1z, e = d2x * d2x + d2z * d2z, b = d1x * d2x + d1z * d2z, c = d1x * rx + d1z * rz, f = d2x * rx + d2z * rz
  const denom = a * e - b * b
  let s = denom > 1e-9 ? clamp((b * f - c * e) / denom, 0, 1) : 0, t = e > 1e-9 ? (b * s + f) / e : 0
  if (t < 0) { t = 0; s = a > 1e-9 ? clamp(-c / a, 0, 1) : 0 } else if (t > 1) { t = 1; s = a > 1e-9 ? clamp((b - c) / a, 0, 1) : 0 }
  return [[p1x + d1x * s, p1z + d1z * s], [q1x + d2x * t, q1z + d2z * t]] as const
}
const dot = (a: Vector3, b: Vector3) => a.dot(b)
const cross = (a: Vector3, b: Vector3) => new Vector3().crossVectors(a, b)
const UP = new Vector3(0, 1, 0)
const FORWARD = new Vector3(0, 0, 1)
const RIGHT = new Vector3(1, 0, 0)
const BODY_POINTS = [
  ...[-0.8, 0.8].flatMap(x => [-1.2, 1.2].map(z => new Vector3(x, -0.32, z))),
  ...[-0.6, 0.6].flatMap(x => [-0.8, 0.65].map(z => new Vector3(x, 0.98, z))),
]

/** A six degree-of-freedom rigid body. The only dependencies are maths and the ground facade. */
export class Vehicle {
  position = new Vector3(0, 13.2, 0)
  rotation = new Quaternion()
  velocity = new Vector3()
  angularVelocity = new Vector3()
  previousPosition = this.position.clone()
  previousRotation = this.rotation.clone()
  wheels: Wheel[] = [-1, 1].flatMap(z => [-1, 1].map(x => ({
    mount: new Vector3(x * 0.96, -0.04, z * 1.4), length: TUNING.restLength,
    compression: 0, grounded: false, surface: Surface.Grass as SurfaceId,
    point: new Vector3(), normal: UP.clone(), load: 0, slip: 0, water: 0, skid: 0,
  })))
  events: VehicleEvents = { landing: 0, bottomOut: 0, wall: 0, splash: 0, obstacle: 0 }
  grounded = 0
  steerAngle = 0
  /** Last step's inputs, 0..1, for the brake lamps: braking is the larger of brake and handbrake. */
  braking = 0
  handbrake = 0
  distance = 0
  airTime = 0
  private reverseTime = 0
  private force = new Vector3()
  private torque = new Vector3()
  private wasGrounded = 0
  private near: Collider[] = []
  private walls: Wall[] = []

  get forward() { return FORWARD.clone().applyQuaternion(this.rotation) }
  get up() { return UP.clone().applyQuaternion(this.rotation) }
  get speed() { return Math.hypot(this.velocity.x, this.velocity.z) }
  get signedSpeed() { return dot(this.velocity, this.forward) }
  get surface() { return this.wheels.find(w => w.grounded)?.surface ?? Surface.Grass }
  get skid() { return this.wheels.reduce((v, w) => Math.max(v, w.skid), 0) }
  get slip() { return this.wheels.reduce((v, w) => v + w.slip, 0) / 4 }

  reset(position: Vector3, yaw = Math.atan2(this.forward.x, this.forward.z)) {
    this.position.copy(position)
    this.rotation.setFromAxisAngle(UP, yaw)
    this.velocity.setScalar(0); this.angularVelocity.setScalar(0)
    this.previousPosition.copy(this.position); this.previousRotation.copy(this.rotation)
    this.grounded = this.wasGrounded = 0; this.airTime = this.reverseTime = 0
    for (const w of this.wheels) { w.length = TUNING.restLength; w.compression = 0; w.grounded = false }
  }

  /** Drives the angle about axis towards amount × max with a critically damped spring (only while a key is held). */
  private airControl(axis: Vector3, amount: number, max: number, angle: number, inertia: number) {
    if (!amount) return
    const k = TUNING.airStiffness, accel = k * (amount * max - angle) - 2 * Math.sqrt(k) * dot(this.angularVelocity, axis)
    this.torque.addScaledVector(axis, clamp(accel, -TUNING.airAccel, TUNING.airAccel) * inertia)
  }
  private apply(force: Vector3, offset: Vector3) {
    this.force.add(force)
    this.torque.add(cross(offset, force))
  }
  private pointVelocity(offset: Vector3) { return this.velocity.clone().add(cross(this.angularVelocity, offset)) }
  private inverseInertia(v: Vector3) {
    const local = v.clone().applyQuaternion(this.rotation.clone().invert())
    local.x /= TUNING.inertia.x; local.y /= TUNING.inertia.y; local.z /= TUNING.inertia.z
    return local.applyQuaternion(this.rotation)
  }

  step(dt: number, input: DriveInput, world: GroundWorld) {
    this.previousPosition.copy(this.position); this.previousRotation.copy(this.rotation)
    this.events = { landing: 0, bottomOut: 0, wall: 0, splash: 0, obstacle: 0 }
    const impactY = Math.max(0, -this.velocity.y)
    this.handbrake = input.handbrake; this.braking = Math.max(input.brake, input.handbrake)
    this.force.set(0, -TUNING.mass * TUNING.gravity, 0); this.torque.setScalar(0)
    const forward = this.forward, up = this.up
    const speed = dot(this.velocity, forward)
    this.steerAngle = -input.steer * TUNING.steerAngle / (1 + Math.abs(speed) * 0.026)
    if (input.brake && Math.abs(speed) < 0.65 && !input.throttle) this.reverseTime += dt
    else if (!input.brake || input.throttle) this.reverseTime = 0
    const reversing = this.reverseTime > 0.4
    this.grounded = 0
    // First pass: compression and support, then the anti-roll coupling can see both wheels.
    for (const w of this.wheels) {
      const offset = w.mount.clone().applyQuaternion(this.rotation), mount = this.position.clone().add(offset)
      const ground = world.groundAt(mount.x, mount.z, mount.y)
      const separation = (mount.y - ground.height) * ground.normal.y
      w.length = clamp(separation - TUNING.wheelRadius, TUNING.restLength - TUNING.travel, TUNING.restLength + 0.13)
      w.compression = TUNING.restLength - w.length
      w.grounded = up.y > 0.15 && separation <= TUNING.restLength + TUNING.wheelRadius && separation > -0.2
      w.surface = ground.surface; w.normal.copy(ground.normal)
      w.point.set(mount.x, ground.height, mount.z)
      w.water = world.waterDepthAt(mount.x, mount.z, ground.height)
      w.load = w.slip = w.skid = 0
      if (!w.grounded) continue
      this.grounded++
      const vn = dot(this.pointVelocity(offset), ground.normal)
      w.load = Math.max(0, TUNING.spring * Math.max(0, w.compression) - TUNING.damping * vn)
      const bump = Math.max(0, w.compression - TUNING.travel * 0.8)
      w.load += bump * bump * 350000
      w.load = Math.min(w.load, 22000)
      if (bump > 0.025) this.events.bottomOut = Math.max(this.events.bottomOut, -vn)
    }
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i]!
      if (!w.grounded) continue
      const other = this.wheels[i ^ 1]!
      w.load = Math.max(0, w.load + (w.compression - other.compression) * TUNING.antiRoll)
      const mountOffset = w.mount.clone().applyQuaternion(this.rotation)
      this.apply(w.normal.clone().multiplyScalar(w.load), mountOffset)
      const steer = w.mount.z > 0 ? -this.steerAngle : 0
      const dir = forward.clone().multiplyScalar(Math.cos(steer)).add(RIGHT.clone().applyQuaternion(this.rotation).multiplyScalar(Math.sin(steer)))
      const tangent = dir.addScaledVector(w.normal, -dot(dir, w.normal)).normalize()
      const side = cross(w.normal, tangent).normalize()
      const offset = w.point.clone().sub(this.position)
      const velocity = this.pointVelocity(offset), longitudinal = dot(velocity, tangent), lateral = dot(velocity, side)
      let drive = input.throttle * TUNING.engineForce * Math.max(0, 1 - Math.max(0, speed) / 65 * 0.28) / 4
      if (reversing) drive -= TUNING.engineForce * 0.55 * Math.max(0, 1 + Math.min(0, speed) / 13) / 4
      const rear = w.mount.z < 0
      const braking = (input.brake && !reversing ? 1 : 0) + (rear ? input.handbrake * 1.5 : 0)
      drive -= Math.sign(longitudinal) * Math.min(Math.abs(longitudinal) * TUNING.mass / (4 * dt), braking * TUNING.brakeForce / 4)
      drive -= longitudinal * TUNING.rollingDrag[w.surface]! * TUNING.mass * TUNING.gravity / 4 / 5
      let lateralForce = -lateral * TUNING.mass / 4 * TUNING.lateralStiffness
      const wetGrip = Math.max(TUNING.wetGripMin, 1 - w.water * 0.4)
      const grip = w.load * TUNING.grip[w.surface]! * wetGrip * (rear && input.handbrake ? 0.32 : 1)
      const requested = Math.hypot(drive, lateralForce)
      const saturated = requested > grip
      if (saturated) { const s = grip / requested; drive *= s; lateralForce *= s }
      w.skid = Math.max(saturated ? clamp((Math.abs(lateral) - TUNING.skidSlip) / 3, 0, 1) : 0,
        saturated && braking > 0 && Math.abs(longitudinal) > 6 ? 1 : 0, rear && input.handbrake && Math.abs(longitudinal) > 3 ? 1 : 0)
      w.slip = Math.min(1, Math.abs(lateral) / 6 + (rear ? input.handbrake * Math.abs(longitudinal) / 20 : 0))
      const tyreOffset = offset.clone()
      tyreOffset.y = Math.max(tyreOffset.y, -TUNING.rollCenter)
      this.apply(tangent.multiplyScalar(drive).addScaledVector(side, lateralForce), tyreOffset)
      if (w.water > 0) {
        this.apply(velocity.clone().multiplyScalar(-TUNING.waterDrag * Math.min(w.water, TUNING.waterDragDepth) / 4), tyreOffset)
        this.events.splash = Math.max(this.events.splash, Math.abs(longitudinal) * w.water)
      }
    }
    // Air control: forward/back tip the nose down/up and right/left roll the buggy that way, each towards a held angle, so
    // holding a key through a long drop can't flip it. Released, the body flies free.
    if (!this.grounded && this.airTime > 0.1) {
      const right = cross(up, forward) // spin about right tips the nose down; about -forward drops the right side
      this.airControl(right, input.throttle - input.brake, TUNING.airPitchMax, -Math.asin(clamp(forward.y, -1, 1)), TUNING.inertia.x)
      this.airControl(forward.clone().multiplyScalar(-1), input.steer, TUNING.airRollMax, -Math.asin(clamp(right.y, -1, 1)), TUNING.inertia.z)
    }
    this.force.addScaledVector(this.velocity, -TUNING.drag * this.velocity.length())
    // Weight transfer in a hard turn drags the tyres: shed speed in proportion to the yaw rate, like the reference game.
    if (this.grounded) {
      const flat = this.velocity.clone(); flat.y = 0
      this.force.addScaledVector(flat, -TUNING.turnScrub * Math.min(Math.abs(this.angularVelocity.y), TUNING.turnScrubMax) * TUNING.mass)
    }
    // Chassis corners and cage points keep an overturned body above the terrain.
    for (const point of BODY_POINTS) {
      const offset = point.clone().applyQuaternion(this.rotation), p = this.position.clone().add(offset)
      const ground = world.groundAt(p.x, p.z, p.y)
      const penetration = ground.height + 0.055 - p.y
      if (penetration > 0) {
        const vn = dot(this.pointVelocity(offset), ground.normal)
        this.apply(ground.normal.clone().multiplyScalar(clamp(penetration * 85000 - vn * 4500, 0, 45000)), offset)
      }
    }
    if (this.grounded && !this.wasGrounded && this.airTime > 0.15) this.events.landing = impactY
    this.airTime = this.grounded ? 0 : this.airTime + dt
    this.wasGrounded = this.grounded
    this.velocity.addScaledVector(this.force, dt / TUNING.mass)
    this.angularVelocity.add(this.inverseInertia(this.torque).multiplyScalar(dt))
    this.angularVelocity.multiplyScalar(Math.exp(-(this.grounded ? 1.1 : 0.3) * dt))
    // Quaternion derivative with world-space angular velocity.
    const spin = new Quaternion(this.angularVelocity.x, this.angularVelocity.y, this.angularVelocity.z, 0).multiply(this.rotation)
    this.rotation.set(this.rotation.x + spin.x * dt / 2, this.rotation.y + spin.y * dt / 2,
      this.rotation.z + spin.z * dt / 2, this.rotation.w + spin.w * dt / 2).normalize()
    this.position.addScaledVector(this.velocity, dt)
    this.distance += this.speed * dt
    this.events.wall = world.constrain(this.position, this.velocity, 1.15)
    this.collide(world)
    // A final small depenetration handles hard landings without allowing points through the floor.
    let correction = 0
    for (const point of BODY_POINTS) {
      const p = this.position.clone().add(point.clone().applyQuaternion(this.rotation))
      correction = Math.max(correction, world.groundAt(p.x, p.z, p.y).height + 0.02 - p.y)
    }
    if (correction > 0.015) { this.position.y += correction * 0.8; if (this.velocity.y < 0) this.velocity.y *= 0.5 }
  }

  /**
   * Solid scenery. Trees and rocks are vertical cylinders against the buggy's oriented box; bridge rails, tunnel walls and
   * fences are capsules against the buggy's own capsule (its centre line, radius halfWidth). Each overlap is pushed out
   * along the contact normal, then a rigid-body impulse at the contact removes the closing speed (a little bounce) and
   * kicks the yaw when it is off-centre; sliding friction is small so glancing blows slide along. A step moves at most
   * about 0.55 m against 1.2 m of combined radius or a 3.6 m box, so nothing can tunnel through at top speed.
   */
  private collide(world: GroundWorld) {
    const f = this.forward, len = Math.hypot(f.x, f.z)
    if (len < 0.2) return // standing on its nose: leave it to the body-point ground contact
    const fx = f.x / len, fz = f.z / len, rx = fz, rz = -fx, { halfWidth: hw, halfLength: hl } = TUNING
    const near = world.obstaclesNear?.(this.position.x, this.position.z, 2.4, this.near)
    if (near) for (const c of near) {
      if (this.position.y - 1.2 > c.top) continue // airborne above it
      const dx = c.x - this.position.x, dz = c.z - this.position.z
      const lx = dx * rx + dz * rz, lz = dx * fx + dz * fz
      let cx = clamp(lx, -hw, hw), cz = clamp(lz, -hl, hl), nx = lx - cx, nz = lz - cz, depth: number
      const dist = Math.hypot(nx, nz)
      if (dist > 1e-5) { if (dist >= c.r) continue; nx /= dist; nz /= dist; depth = c.r - dist }
      else { // centre inside the box: leave by the nearest face
        const ex = hw - Math.abs(lx), ez = hl - Math.abs(lz)
        if (ex < ez) { nx = Math.sign(lx) || 1; nz = 0; cx = nx * hw; cz = lz; depth = c.r + ex }
        else { nx = 0; nz = Math.sign(lz) || 1; cx = lx; cz = nz * hl; depth = c.r + ez }
      }
      // World normal pointing from the obstacle to the buggy, and the contact point relative to the centre of mass.
      this.impact(new Vector3(-(nx * rx + nz * fx), 0, -(nx * rz + nz * fz)), new Vector3(cx * rx + cz * fx, 0, cx * rz + cz * fz), depth, 'obstacle')
    }
    const walls = world.wallsNear?.(this.position.x, this.position.z, 2.4, this.walls)
    if (!walls) return
    const reach = hl - hw // half the length of the centre line the capsule is swept along
    for (const w of walls) {
      if (this.position.y - 1.2 > w.hi || this.position.y + 1 < w.lo) continue
      const px = this.position.x, pz = this.position.z
      const a = [px - fx * reach, pz - fz * reach], b = [px + fx * reach, pz + fz * reach]
      const [ca, cw] = closestOnSegments(a[0]!, a[1]!, b[0]!, b[1]!, w.x0, w.z0, w.x1, w.z1)
      let nx = ca[0]! - cw[0]!, nz = ca[1]! - cw[1]!, depth: number
      const dist = Math.hypot(nx, nz)
      if (dist > 1e-5) { if (dist >= hw + w.r) continue; nx /= dist; nz /= dist; depth = hw + w.r - dist }
      else { // the centre line crosses the wall: leave by the side the buggy's centre is on
        const dx = w.x1 - w.x0, dz = w.z1 - w.z0, l = Math.hypot(dx, dz) || 1, side = Math.sign((px - w.x0) * -dz + (pz - w.z0) * dx) || 1
        nx = -dz / l * side; nz = dx / l * side
        depth = hw + w.r - Math.min((a[0]! - w.x0) * nx + (a[1]! - w.z0) * nz, (b[0]! - w.x0) * nx + (b[1]! - w.z0) * nz)
      }
      this.impact(new Vector3(nx, 0, nz), new Vector3(ca[0]! - nx * hw - px, 0, ca[1]! - nz * hw - pz), depth, 'wall')
    }
  }

  private impact(n: Vector3, offset: Vector3, depth: number, event: 'obstacle' | 'wall') {
    this.position.addScaledVector(n, depth)
    const relative = this.pointVelocity(offset), vn = dot(relative, n)
    if (vn >= 0) return
    const arm = cross(offset, n), k = 1 / TUNING.mass + dot(cross(this.inverseInertia(arm), offset), n)
    const j = -(1 + (vn < -2 ? TUNING.hitBounce : 0)) * vn / k
    const slide = relative.addScaledVector(n, -vn); slide.y = 0
    const sliding = slide.length()
    const impulse = n.clone().multiplyScalar(j)
    if (sliding > 1e-3) impulse.addScaledVector(slide, -Math.min(TUNING.hitFriction * j, sliding * TUNING.mass * 0.5) / sliding)
    this.velocity.addScaledVector(impulse, 1 / TUNING.mass)
    this.angularVelocity.add(this.inverseInertia(cross(offset, impulse)).multiplyScalar(TUNING.hitSpin))
    this.angularVelocity.y = clamp(this.angularVelocity.y, -TUNING.hitSpinMax, TUNING.hitSpinMax)
    this.events[event] = Math.max(this.events[event], -vn)
  }

  interpolated(alpha: number) {
    return { position: this.previousPosition.clone().lerp(this.position, alpha), rotation: this.previousRotation.clone().slerp(this.rotation, alpha) }
  }
}
