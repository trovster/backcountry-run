import { Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, PlaneGeometry, CanvasTexture, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Surface } from '../world/Roads'
import type { Vehicle } from './Vehicle'
import type { World } from '../world/World'

export async function loadBuggy() {
  const {scene} = await new GLTFLoader().loadAsync(import.meta.env.BASE_URL + 'assets/models/buggy.glb')
  return scene
}

function contactPatch() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!, gradient = ctx.createRadialGradient(32,32,0,32,32,32)
  gradient.addColorStop(0,'#150b05e0'); gradient.addColorStop(.58,'#150b058a'); gradient.addColorStop(1,'#150b0500')
  ctx.fillStyle = gradient; ctx.fillRect(0,0,64,64)
  return new Mesh(new PlaneGeometry(3.5,5.7).rotateX(-Math.PI/2),new MeshBasicMaterial({
    map: new CanvasTexture(canvas), transparent: true, depthWrite: false,
  }))
}

const up = new Vector3(0,1,0)
export class Buggy {
  readonly root = new Group()
  private body: Group
  private wheels
  private patch = contactPatch()
  private brakes!: MeshStandardMaterial
  private livery!: MeshStandardMaterial
  private spin = 0

  constructor(model: Group, colour: number) {
    // Clones share GLB geometry and materials, except for individual paint and brake lights.
    this.body = model.clone()
    this.body.traverse(m=>{
      if (!(m instanceof Mesh)) return
      m.castShadow = m.receiveShadow = true
      if (m.material.name === 'Brakes') this.brakes = m.material = m.material.clone()
      if (m.material.name === 'Livery') {
        this.livery ??= m.material.clone()
        this.livery.color.setHex(colour)
        m.material = this.livery
      }
    })
    this.wheels = Array.from({length:4},(_,i)=>({
      hub: this.body.getObjectByName('Wheel'+i)!, arm: this.body.getObjectByName('Arm'+i)!,
      strut: this.body.getObjectByName('Strut'+i)!,
    }))
    this.root.add(this.body,this.patch)
  }
  update(v: Vehicle, world: World, alpha: number, dt: number, menu=false) {
    const {position, rotation} = v.interpolated(alpha)
    this.body.position.copy(position)
    this.body.quaternion.copy(rotation)
    this.spin = (this.spin + v.signedSpeed*dt/.46) % (Math.PI*2)
    this.wheels.forEach(({hub,arm,strut},i)=>{
      const wheel = v.wheels[i]
      const road = !menu && (wheel.surface === Surface.Tarmac || wheel.surface === Surface.Dirt)
      hub.position.y = wheel.mount.y-wheel.length+(road ? .073 : .031)
      const side = Math.sign(hub.position.x)
      const travel = hub.position.y + .565
      arm.rotation.z = side*(Math.atan2(travel-.185,.62)+Math.atan2(.185,.62))
      const axis = new Vector3(.832*side,hub.position.y+.055,hub.position.z).sub(strut.position)
      strut.scale.y = axis.length()/.825
      strut.quaternion.setFromUnitVectors(up,axis.normalize())
      hub.rotation.set(this.spin, i<2 ? 0 : menu ? -.18 : -v.steerAngle, 0, 'YXZ')
    })
    this.brakes.emissiveIntensity = v.braking ? 4 : .6
    const ground = world.groundAt(position.x,position.z,position.y)
    this.patch.position.copy(position); this.patch.position.y = ground.height+(menu ? .012 : .08)
    this.patch.quaternion.setFromUnitVectors(up,ground.normal)
    this.patch.rotateY(Math.atan2(v.forward.x,v.forward.z))
    this.patch.material.opacity = Math.max(0,Math.min(1,2-position.y+ground.height))
  }
  dispose() {
    this.root.removeFromParent()
    this.patch.geometry.dispose(); this.patch.material.map?.dispose(); this.patch.material.dispose()
    this.livery.dispose(); this.brakes.dispose()
  }
}
