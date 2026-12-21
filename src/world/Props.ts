import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, IcosahedronGeometry,
  InstancedMesh, Mesh, MeshLambertMaterial, Object3D } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { mulberry32 } from './Noise'
import type { PropPlacement } from './Placements'

/** Static scenery is batched by vertex colour, including rails, signs and bridge timbers. */
export class Batch {
  parts: BufferGeometry[] = []
  add(g: BufferGeometry, tint: string) {
    const c = new Color(tint)
    const colors = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors,i)
    g.setAttribute('color', new Float32BufferAttribute(colors,3))
    g.deleteAttribute('uv')
    this.parts.push(g.index ? g.toNonIndexed() : g)
  }
  box(x: number,y: number,z: number,w: number,h: number,d: number,tint: string,rx=0,ry=0,rz=0) {
    this.add(new BoxGeometry(w,h,d).rotateX(rx).rotateZ(rz).rotateY(ry).translate(x,y,z),tint)
  }
  mesh() {
    const mesh = new Mesh(mergeGeometries(this.parts),new MeshLambertMaterial({vertexColors:true, side:DoubleSide}))
    mesh.receiveShadow = mesh.castShadow = true
    return mesh
  }
}

function tree(kind: number, far: boolean) {
  const rng = mulberry32(963+kind)
  const batch = new Batch()
  if (kind < 3) batch.add(new CylinderGeometry(.082, .29, 5.8, far ? 4 : 9).translate(0,2.65,0), kind === 2 ? '#bfad87' : '#573724')
  if (kind < 2) {
    const h = kind === 1 ? 12 : 9, width = kind === 1 ? 1.76 : 2.2
    const layers = far ? 4 : 9
    for (let j=0;j<layers;j++) {
      const t = j/layers, top = h * (.4 + .6*j/(layers-1)), r = width*(1-t*.79)
      const count = far ? 7 : 28
      const vertices: number[] = []
      const edge = Array.from({length: count}, (_,i) => {
        const a = i/count*Math.PI*2 + j*2, radius = r*(.83+rng()*.27)*(i%2 ? .68 : 1)
        return [Math.cos(a)*radius, top-h*(far ? .315 : .31-t*.19)+rng()*.35+(i%2)*.24, Math.sin(a)*radius]
      })
      for (let i=0;i<count;i++) vertices.push(0,top,0,...edge[(i+1)%count],...edge[i])
      const g = new BufferGeometry()
      g.setAttribute('position',new Float32BufferAttribute(vertices,3)); g.computeVertexNormals()
      batch.add(g, new Color(kind ? 0x204936 : 0x35603a).lerp(new Color(0x82974c),t*t*.64).multiplyScalar(.7+rng()*.4).getStyle())
    }
  } else {
    const count = far || kind === 3 ? 1 : 11
    for (let i = 0; i < count; i++) {
      const rock = kind === 3, shrub = kind === 4, r = rock ? 1.3 : (shrub ? .7 : 1.62)*(i ? .5 : 1)
      const a = i*2.4, off = i ? r * (1 + rng()*.58) : 0
      const g = new IcosahedronGeometry(r, far || i ? 0 : 1)
      g.scale(1,rock ? .52 : shrub ? .66 : 1.2,.9).rotateY(a).translate(off*Math.cos(a),
        rock ? -.08 : shrub ? .29 : 5.1 + (i ? rng()*2.4-1.2 : 0),off*Math.sin(a))
      batch.add(g,rock ? '#978878' : shrub ? ['#7b802e','#888f42','#5e722d'][i%3] : ['#839033','#b7ab34','#969e37'][i%3])
    }
  }
  return mergeGeometries(batch.parts)
}

/** Reuse geometry between chunks and across all instances. */
export class Props {
  private shapes = Array.from({length:10},(_,i)=>tree(i%5,i>=5))
  private material = new MeshLambertMaterial({vertexColors:true,side:DoubleSide})
  build(items: PropPlacement[], far = false) {
    const dummy = new Object3D(), out: InstancedMesh[] = []
    for (let k = 0; k < 5; k++) {
      const group = items.filter(p=>p.kind===k)
      if (!group.length) continue
      const mesh = new InstancedMesh(this.shapes[k+(far ? 5 : 0)],this.material,group.length)
      group.forEach(({x,y,z,scale,yaw},i)=>{
        dummy.position.set(x,y,z); dummy.scale.setScalar(scale); dummy.rotation.y = yaw
        dummy.updateMatrix(); mesh.setMatrixAt(i,dummy.matrix)
        mesh.setColorAt(i,new Color().setScalar(.78 + scale*.24))
      })
      mesh.castShadow = mesh.receiveShadow = !far
      out.push(mesh)
    }
    return out
  }
  dispose() { this.shapes.forEach(g=>g.dispose()); this.material.dispose() }
}

/** Called for a complete subtree. Instanced scenery owns just its instance buffers. */
export function release(root: Object3D) {
  root.removeFromParent()
  root.traverse(m=>{
    if (m instanceof InstancedMesh) m.dispose()
    else if (m instanceof Mesh) {
      m.geometry.dispose()
      for (const material of [m.material].flat()) material.dispose()
    }
  })
}
