import { PerspectiveCamera, Vector3 } from 'three'
import type { Vehicle } from './Vehicle'
import type { World } from '../world/World'
import { lerp, smooth } from '../world/Noise'

// The valley uses east +X, north +Z. Reflect X for Three's right-handed camera.
const view = (p: Vector3) => new Vector3(-p.x,p.y,p.z)
export class ChaseCamera {
  camera = new PerspectiveCamera(50,1,.12,2100)
  private direction = new Vector3(0,0,1)
  private jolt = 0
  private sweep = 0
  private width = 1
  private height = 1
  resize(width: number,height: number) {
    this.width = width; this.height = height
    this.camera.aspect = width/height
    this.camera.updateProjectionMatrix()
  }
  showcase(v: Vehicle) {
    this.sweep = 0
    this.orbit(v,0)
  }
  beginSweep() { this.sweep = 1 }
  get sweeping() { return this.sweep>0 }
  sweepStep(v: Vehicle,dt: number) {
    this.sweep = Math.max(0,this.sweep-dt/1.65)
    this.orbit(v,smooth(0,1,1-this.sweep))
    return !this.sweeping
  }
  private orbit(v: Vehicle,t: number) {
    const c = this.camera, portrait = c.aspect <= 1
    const fov = 360/Math.PI*Math.atan(portrait ? Math.max(.577,.357/c.aspect) : Math.max(.328,.625/c.aspect))
    const narrow = 1-smooth(.42,1,c.aspect)
    const a = lerp(Math.PI*.25,Math.PI,t), r = lerp(7.7,8.35+narrow*2.1,t)
    c.position.copy(view(v.position)).add(new Vector3(Math.sin(a)*r,lerp(1.19,2.75+narrow*.9,t)+Math.sin(t*Math.PI)*1.6,Math.cos(a)*r))
    c.up.set(0,1,0)
    c.lookAt(view(v.position).add(new Vector3(0,lerp(.05,.28,t),4*t)))
    c.fov = lerp(fov,49+narrow*15,t)
    c.setViewOffset(this.width,this.height,-this.width*(portrait?0:.208)*(1-t),-this.height*(portrait ? .045 : .083)*(1-t),this.width,this.height)
  }
  shake(amount: number) { this.jolt = Math.max(this.jolt,Math.min(1,amount)) }
  update(v: Vehicle, world: World, alpha: number, dt: number, snap=false) {
    const ease = (rate:number)=>snap ? 1 : 1-Math.exp(-rate*dt)
    const pose = v.interpolated(alpha), forward = v.forward, c = this.camera
    if (c.view?.enabled) c.clearViewOffset()
    forward.y *= .2; forward.normalize()
    this.direction.lerp(forward,ease(5)).normalize()
    const speed = Math.min(1,v.speed/65)
    const narrow = 1-smooth(.42,1,c.aspect)
    const target = pose.position.clone().addScaledVector(this.direction,-8.35-speed*.9-narrow*2.1)
    target.y += 2.75+speed*.65+narrow*.9
    target.y = Math.max(target.y,world.groundAt(target.x,target.z,target.y).height+1.1)
    for (const f of world.features) if (f.kind==='tunnel' && Math.abs(target.x-f.x)<f.halfWidth && Math.abs(target.z-f.z)<f.halfLength && pose.position.y<f.y+6) target.y = Math.min(target.y,f.y+4.2)
    if (!snap) c.position.addScaledVector(view(v.velocity),dt)
    c.position.lerp(view(target),ease(9))
    if (snap) this.jolt = 0
    if (this.jolt > .01) {
      c.position.y += Math.sin(performance.now()*.06)*this.jolt*.12
      this.jolt *= Math.exp(-9*dt)
    }
    const aim = pose.position.addScaledVector(this.direction,4+speed*3); aim.y += .28
    c.lookAt(view(aim))
    c.fov = lerp(c.fov,49+speed*9+narrow*15,ease(3))
    c.updateProjectionMatrix()
  }
}
