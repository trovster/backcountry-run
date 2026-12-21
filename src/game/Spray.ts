import { BufferAttribute, BufferGeometry, Points, ShaderMaterial, Vector3 } from 'three'
import { Surface } from '../world/Roads'
import type { Vehicle } from './Vehicle'

const CAPACITY = 480

/** One particle pool for the full field. Particles stay behind in world space after leaving a tyre. */
export class Spray {
  private position = new BufferAttribute(new Float32Array(CAPACITY*3),3)
  private tint = new BufferAttribute(new Float32Array(CAPACITY*4),4)
  private particles = Array.from({length:CAPACITY},()=>({ life:0, wet:false, velocity:new Vector3() }))
  private next = 0
  readonly mesh = new Points(new BufferGeometry(), new ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { height: {value:1} },
    vertexShader: `
      uniform float height;
      attribute vec4 tint;
      varying vec4 colour;
      void main() {
        colour = tint;
        vec4 p = modelViewMatrix*vec4(position,1.);
        gl_Position = projectionMatrix*p;
        gl_PointSize = clamp((1.24-tint.a)*height*projectionMatrix[1][1]/max(1.,-p.z),1.,175.);
      }`,
    fragmentShader: `
      varying vec4 colour;
      void main() {
        float fade = max(0.,1.-length(gl_PointCoord-.5)*2.);
        gl_FragColor = vec4(colour.rgb,fade*fade*colour.a*.54);
        #include <colorspace_fragment>
      }`,
  }))

  constructor() {
    this.mesh.geometry.setAttribute('position',this.position)
    this.mesh.geometry.setAttribute('tint',this.tint)
    this.mesh.frustumCulled = false
  }

  emit(car: Vehicle, dt: number) {
    if (car.speed < 3 || !car.grounded) return
    for (const wheel of car.wheels) {
      const wet = wheel.water > .08
      if (!wheel.grounded || (!wet && (wheel.mount.z>0 || (wheel.surface!==Surface.Dirt && wheel.surface!==Surface.Sand && wheel.surface!==Surface.Mud)))) continue
      let amount = car.speed * dt * (wet ? 1.7 : .9 + wheel.skid)
      while (amount-- > Math.random()) {
        const i = this.next++ % CAPACITY, p = this.particles[i]
        p.wet = wet; p.life = .62 + Math.random()*.35
        const f = car.forward, side = Math.sign(wheel.mount.x)*(Math.random()*1.8+.36)
        p.velocity.set(f.z*side,wet ? 2+Math.random()*3 : .65+Math.random(),-f.x*side).addScaledVector(car.velocity,-.045)
        const {x,y,z} = wheel.point
        this.position.setXYZ(i,x,y+.16+wheel.water,z)
        if (wet) this.tint.setXYZ(i,.65,.92,1)
        else if (wheel.surface===Surface.Mud) this.tint.setXYZ(i,.18,.1,.05)
        else this.tint.setXYZ(i,.86,.57,.29)
      }
    }
  }
  update(dt: number, height: number) {
    this.mesh.material.uniforms.height.value = height
    this.mesh.visible = false
    this.particles.forEach((p,i)=>{
      if (p.life<=0) return
      this.mesh.visible = true
      p.life = Math.max(0,p.life-dt)
      p.velocity.y -= dt*(p.wet ? 10 : .86)
      this.position.setXYZ(i,this.position.getX(i)+p.velocity.x*dt,this.position.getY(i)+p.velocity.y*dt,this.position.getZ(i)+p.velocity.z*dt)
      this.tint.setW(i,p.life)
    })
    this.position.needsUpdate = this.tint.needsUpdate = true
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose(); this.mesh.material.dispose() }
}
