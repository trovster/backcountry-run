import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshLambertMaterial } from 'three'
import { Batch } from './Props'
import { hash, mulberry32 } from './Noise'
import { Surface } from './Roads'
import { CHUNK_SIZE } from './ChunkMesh'
import { FENCE, fencePosts } from './Fences'
import type { World } from './World'

const grassRoot = new Color('#3f5319'), grassMid = new Color('#7f9a2c')
const grassTips = ['#afbd46', '#e5b645', '#c4d15c', '#9bb83c', '#e7d477', '#b8c85a'].map(c => new Color(c))
const flowers = ['#f4f0e6', '#ffd23f', '#e0589a', '#7d93ff', '#ffffff'].map(c => new Color(c))
export class Grass {
  private positions: number[] = []
  private colors: number[] = []
  private vert(x: number,y: number,z: number,c: Color) {
    this.positions.push(x,y,z); this.colors.push(c.r,c.g,c.b)
  }
  tuft(x: number,y: number,z: number,rng: ()=>number, height: number) {
    const tip = grassTips[Math.floor(rng()*grassTips.length)]
    for (let j=0;j<9;j++) {
      const a = rng()*Math.PI*2, u = x+(rng()-.5)*.55, v = z+(rng()-.5)*.55
      const h = height*(.44+rng()*.76), dx = Math.cos(a)*.036, dz = Math.sin(a)*.036
      this.vert(u-dx,y,v-dz,grassRoot); this.vert(u+dx,y,v+dz,grassMid)
      this.vert(u+dz*h*12,y+h,v-dx*h*12,tip)
    }
    if (rng() > .17) return
    const c = flowers[Math.floor(rng()*flowers.length)], r = .054
    this.vert(x-.011,y,z,grassRoot); this.vert(x+.011,y,z,grassMid); this.vert(x,y+height,z,tip)
    for(let i=0;i<5;i++) {
      const a = i*Math.PI*.4
      this.vert(x,y+height,z,grassTips[1])
      this.vert(x+r*Math.cos(a),y+height+.027,z+r*Math.sin(a),c)
      this.vert(x+r*Math.cos(a+1.24),y+height+.028,z+r*Math.sin(a+1.24),c)
    }
  }
  mesh() {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position',new Float32BufferAttribute(this.positions,3))
    geometry.setAttribute('color',new Float32BufferAttribute(this.colors,3))
    const normals = new Float32Array(this.positions.length)
    for (let i=1;i<normals.length;i+=3) normals[i]=1
    geometry.setAttribute('normal',new Float32BufferAttribute(normals,3))
    const mesh = new Mesh(geometry,new MeshLambertMaterial({side:DoubleSide,vertexColors:true}))
    mesh.receiveShadow = true
    return mesh
  }
}

export function verge(world: World, cx: number, cz: number) {
  const rng = mulberry32(hash(cx,cz,world.seed+91)*0xffffffff)
  const grass = new Grass()
  for(let i=0;i<1150;i++) {
    const x = (cx+rng())*CHUNK_SIZE, z = (cz+rng())*CHUNK_SIZE
    if (world.surfaceAt(x,z)!==Surface.Grass || world.normalAt(x,z).y<.91) continue
    if ([world.surfaceAt(x+2,z),world.surfaceAt(x-2,z),world.surfaceAt(x,z+2),world.surfaceAt(x,z-2)].every(s=>s<Surface.Tarmac))
      grass.tuft(x,world.heightAt(x,z)-.04,z,rng,.24+rng()*.38)
  }
  const parts = new Batch()
  for (const { x, z, rail } of fencePosts(cx, cz)) {
    const y = world.heightAt(x,z), next = world.heightAt(x,z+FENCE.spacing)
    parts.box(x,y+.59,z,.21,1.52,.21,'#684530')
    parts.box(x,y+1.24,z,.22,.13,.22,'#ffc94d')
    if (!rail) continue
    for (const offset of [.51,1.01]) parts.box(x+.11,(y+next)/2+offset,z+FENCE.spacing/2,.09,.16,4.06,'#976139',-Math.atan2(next-y,FENCE.spacing))
  }
  return parts.parts.length ? [grass.mesh(),parts.mesh()] : [grass.mesh()]
}
