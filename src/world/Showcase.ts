import { Color, DoubleSide, Group } from 'three'
import { groundMesh, terrainMaterial } from './ChunkMesh'
import type { TerrainData } from './ChunkMesh'
import { mulberry32, noise, smooth } from './Noise'
import { Props, release } from './Props'
import type { PropPlacement } from './Placements'
import { Grass } from './Verge'
import { SPAWN_Y } from './Terrain'

/** A dirt turnout for the title camera, with the same terrain materials, pines and skyline as the valley. */
export class Showcase {
  root = new Group()
  private props = new Props()
  constructor() {
    const rng = mulberry32(2004)
    const data: TerrainData = { positions:[], colors:[], normals:[], indices:[], surf:[] }
    const items: PropPlacement[] = [], far: PropPlacement[] = []
    const position = (u:number,v:number) => ({x:(v-u)*Math.SQRT1_2,z:-(v+u)*Math.SQRT1_2})
    const road = (u:number,v:number) => Math.abs(u+v*.78+Math.sin(v*.15)*2)
    const height = (u:number,v:number) => SPAWN_Y + smooth(4,35,v)*(-3+noise(u/25,v/30,6)*3)
      + smooth(10,64,Math.abs(u))*(5+noise(u/26,v/32,1)*5) + smooth(4,14,road(u,v))*noise(u/4,v/4,4)*.53
      + smooth(52,108,v)*(5+noise(u/25,v/34,191)*2.3)
    const side = 220
    for (let j=0;j<=side;j++) for (let i=0;i<=side;i++) {
      const u = (i-side/2)*.55,v = j*.55-10
      const p = position(u,v), d = road(u,v)
      const grass = smooth(3.6,5.4,d+noise(u,v,3)*.68)
      const colour = new Color(0xbf8c61).lerp(new Color(0x929733),grass)
      const rut = 1-smooth(.16,.47,Math.abs(d-1.35+noise(u*3,v*3,1)*.07))
      colour.multiplyScalar(.98+.11*noise(u*3,v*3,8)+.16*noise(u*.53,v*.53,5)-.2*rut)
      data.positions.push(p.x,height(u,v),p.z)
      data.normals.push(0,1,0); data.colors.push(colour.r,colour.g,colour.b,1)
      data.surf.push(grass,1-grass,0,0)
      const n = j*(side+1)+i
      if (i && j) data.indices.push(n,n-side-1,n-1,n-side-1,n-side-2,n-1)
    }
    const ground = groundMesh(data,terrainMaterial())
    ground.material.side = DoubleSide
    this.root.add(ground)
    const plant = (u:number,v:number,kind:number,scale:number) => {
      const p = position(u,v)
      const item = {kind,...p,y:height(u,v),scale,yaw:rng()*6.28}
      if (kind===3 && scale < .2) item.y += .009
      if (v>44) far.push(item)
      else items.push(item)
    }
    for(let i=0;i<1400;i++) {
      const v=9+rng()*97,u=(rng()-.5)*114
      if(Math.abs(u)<v*.24+3 || road(u,v)<6) continue
      plant(u,v,rng()>.64?0:1,.37+rng()*.86)
    }
    for(const [u,v,k,s] of [[-10,8,1,1.15],[-8,11,0,.81],[6.6,9,1,1.21],[7.4,12,0,.85],[8,7,3,1.5],[-5.5,2.4,3,.66]]) plant(u,v,k,s)
    // Tree lines on the far slopes frame the pass behind the buggy.
    for (let i=0;i<320;i++) {
      const u = rng()*96-48, v = 72+rng()*36
      plant(u,v,i%2,.26+rng()*.47)
    }
    const grass = new Grass()
    for(let i=0;i<3500;i++) {
      const u=(rng()-.5)*32,v=rng()*25-6
      if(road(u,v)>4+rng()) {
        grass.tuft(position(u,v).x,height(u,v)-.04,position(u,v).z,rng,.18+.34*rng())
        if(i%11===0) plant(u,v,i%3===0?3:4,.15+rng()*.54)
      } else if(v<9) plant(u,v,3,.009+rng()**4*.05)
    }
    this.root.add(grass.mesh(),...this.props.build(items),...this.props.build(far,true))
  }
  dispose() { release(this.root); this.props.dispose() }
}
