import { Vector3 } from 'three'
import { Vehicle } from '../game/Vehicle'
import type { DriveInput } from '../game/Vehicle'
import { clamp } from '../world/Noise'
import type { World } from '../world/World'
import type { Track } from './Track'

export type Difficulty = 'Easy' | 'Medium' | 'Hard'
export interface Options { laps: 2 | 3 | 5; difficulty: Difficulty }
const pace = { Easy: .62, Medium: .83, Hard: 1 }
export const colours = [0xff7808, 0x158fff, 0xff3030, 0x66d22b, 0xa063ff, 0xffda15]
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: 0 }

class Racer {
  car: Vehicle
  distance = 0
  lane = 0
  offTrack = false
  wrongWay = false
  stalled = 0
  finish = 0
  lastLap = 0
  times: number[] = []
  constructor(car: Vehicle) { this.car = car }
}

export class Race {
  readonly track: Track
  readonly world: World
  readonly options: Options
  readonly racers: Racer[]
  countdown = 3
  time = 0

  constructor(track: Track, world: World, options: Options, player: Vehicle) {
    this.track = track
    this.world = world
    this.options = options
    this.racers = colours.map((_, i) => new Racer(i ? new Vehicle() : player))
    this.racers.forEach((r, i) => {
      const slot = i ? i-1 : 5
      r.distance = -5 - Math.floor(slot/2)*6.5 - (slot%2)*1.5
      r.lane = slot%2 ? 2.1 : -2.1
      this.place(r)
    })
  }
  get player() { return this.racers[0] }
  get lap() { return Math.min(this.options.laps, this.player.times.length + 1) }
  get position() {
    const p = this.player
    return 1 + this.racers.slice(1).filter(r => r.finish ? !p.finish || r.finish < p.finish : !p.finish && r.distance > p.distance).length
  }
  private place(r: Racer) {
    const p = this.track.at(r.distance, r.lane)
    r.car.reset(new Vector3(p.x, p.y+1.1, p.z),p.yaw)
    for (let i = 0; i < 80; i++) r.car.step(1/120, idle, this.world)
    r.car.velocity.setScalar(0)
    r.offTrack = r.wrongWay = false
    r.stalled = 0
  }
  recover(r = this.player) {
    r.lane = [0,-3.5,3.5].find(lane => this.racers.every(other => {
      const p = this.track.at(r.distance,lane)
      return other === r || Math.hypot(other.car.position.x-p.x,other.car.position.z-p.z)>4
    })) ?? 0
    this.place(r)
  }

  /** Steer towards a moving lookahead point and brake for the tightest bend within stopping distance. */
  private drive(r: Racer, index: number, dt: number): DriveInput {
    const { car, distance } = r, skill = pace[this.options.difficulty] * (1.028 - index*.021)
    const speed = car.speed
    let target = 38 * skill
    for (let d = 0; d < 96; d += 6) {
      const k = Math.abs(this.track.bend(distance + d))
      target = Math.min(target, Math.sqrt(6.4 * skill**2 / Math.max(k,.001) + Math.max(0,d-9)*10))
    }
    const home = (index%2 ? -1 : 1) * (1.3+index*.23)
    let lane = home
    for (const other of this.racers) {
      if (other === r || other.finish || other.offTrack) continue
      const ahead = other.distance-distance
      if (ahead <= 0 || ahead > 18) continue
      const p = this.track.at(other.distance)
      const across = (other.car.position.x-p.x)*Math.cos(p.yaw)-(other.car.position.z-p.z)*Math.sin(p.yaw)
      if (Math.abs(across-r.lane)<2.8) {
        lane = across > 0 ? -3.3 : 3.3
        if (ahead < 7) target = Math.min(target, other.car.speed*.93)
      }
    }
    r.lane += clamp(lane-r.lane,-dt*3,dt*3)
    const look = 5 + speed*.48, aim = this.track.at(distance+look,r.lane)
    const f = car.forward, dx = aim.x-car.position.x, dz = aim.z-car.position.z
    const angle = Math.atan2(f.z*dx-f.x*dz, f.x*dx+f.z*dz)
    const steer = clamp(angle*(1.8 + speed*.019) - car.angularVelocity.y*.11, -1,1)
    return { steer, throttle: clamp((target-speed)*.8+.38,0,1), brake: speed > target + 1 ? 1 : 0, handbrake: 0 }
  }

  step(dt: number, input: DriveInput) {
    if (this.player.finish) return
    if (this.countdown > 0) { this.countdown = Math.max(0,this.countdown-dt); return }
    this.time += dt
    this.racers.forEach((r,i) => {
      if (r.finish) return
      r.car.step(dt, i ? this.drive(r,i,dt) : input, this.world)
      const progress = this.track.project(r.car.position,r.distance)
      r.stalled = progress.offTrack || progress.distance < r.distance + dt ? r.stalled+dt : 0
      r.distance = progress.distance
      r.offTrack = progress.offTrack
      const f = r.car.forward, heading = this.track.at(r.distance).yaw
      r.wrongWay = f.x*Math.sin(heading) + f.z*Math.cos(heading) < -.25
      if (i && r.stalled > 2) this.recover(r)
      if (r.distance >= (r.times.length+1)*this.track.length) {
        r.times.push(this.time-r.lastLap)
        r.lastLap = this.time
        if (r.times.length === this.options.laps) r.finish = this.time
      }
    })
    for (let i = 0; i < this.racers.length; i++) for (let j = 0; j < i; j++) {
      const a = this.racers[i], b = this.racers[j]
      if (!a.finish && !b.finish) contact(a.car,b.car)
    }
  }
}

// Two overlapping circles per chassis. Share the push and normal impulse between both vehicles.
function contact(a: Vehicle,b: Vehicle) {
  if (a.position.distanceToSquared(b.position)>20 || Math.abs(a.position.y-b.position.y)>1.5) return
  const fa = a.forward, fb = b.forward
  for (const za of [-.86,.86]) for (const zb of [-.86,.86]) {
    const n = a.position.clone().addScaledVector(fa,za).sub(b.position).addScaledVector(fb,-zb)
    n.y = 0
    const overlap = 2.16-n.length()
    if (overlap <= 0) continue
    n.normalize()
    a.position.addScaledVector(n,overlap*.5); b.position.addScaledVector(n,-overlap*.5)
    const impact = Math.max(0,b.velocity.dot(n)-a.velocity.dot(n))
    a.velocity.addScaledVector(n,impact*.57); b.velocity.addScaledVector(n,-impact*.57)
    a.events.obstacle = b.events.obstacle = impact
  }
}
