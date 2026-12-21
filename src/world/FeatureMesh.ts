import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, TubeGeometry, Vector3 } from 'three'
import { Batch } from './Props'
import type { Feature } from './Features'

function ribbon(path: Vector3[][]) {
  const g = new BufferGeometry(), indices = []
  g.setAttribute('position', new Float32BufferAttribute(path.flatMap(pair=>pair.flatMap(p=>p.toArray())),3))
  for(let i = 2; i < path.length*2; i+=2) indices.push(i-2,i-1,i,i-1,i+1,i)
  g.setIndex(indices); g.computeVertexNormals()
  return g
}
export function buildFeature(f: Feature) {
  const parts = new Batch()
  const box = parts.box.bind(parts)
  const length = f.halfLength * 2, width = f.halfWidth * 2
  box(0, -0.22, 0, width, 0.44, length, f.kind === 'bridge' ? '#b8b196' : '#565e59')
  if (f.kind === 'bridge') {
    for (const side of [-1, 1]) {
      box(side * (f.halfWidth - 0.12), 1, 0, 0.22, 0.22, length, '#d1c5a0')
      box(side * (f.halfWidth - 0.12), 0.5, 0, 0.14, 0.14, length, '#b4aa8e')
      for (let z = -f.halfLength + 1; z < f.halfLength; z += 6) box(side * (f.halfWidth - 0.12), 0.5, z, 0.24, 1.2, 0.24, '#c5bda1')
      for (const z of [-20, 20]) box(side * 3.4, -4.3, z, 1.1, 8, 1.5, '#a3a899')
    }
    for (let z = -f.halfLength + 0.5; z < f.halfLength; z += 2.5) box(0, 0.008, z, width - 0.4, 0.016, 0.05, '#838579')
  } else {
    for (const side of [-1, 1]) box(side * f.halfWidth, 1.5, 0, 0.42, 3, length, '#aaa998')
    const arch: Vector3[][] = []
    for (let i = 0; i <= 24; i++) {
      const a = i / 24 * Math.PI, x = Math.cos(a) * f.halfWidth, y = 2.4 + Math.sin(a) * 3.4
      arch.push([new Vector3(x, y, -f.halfLength), new Vector3(x, y, f.halfLength)])
    }
    parts.add(ribbon(arch),'#b5b2a3')
    for (const z of [-f.halfLength, f.halfLength]) {
      const path = Array.from({ length: 25 }, (_, i) => new Vector3(Math.cos(i / 24 * Math.PI) * f.halfWidth, 2.4 + Math.sin(i / 24 * Math.PI) * 3.4, z))
      // Fill the gap between the curved lining and the straight edge of the terrain cut.
      const backing = path.map(p => [new Vector3(p.x,p.y,z), new Vector3(p.x,18.9,z-Math.sign(z)*4.2)])
      parts.add(ribbon(backing),'#a29d90')
      for(const side of [-1,1]){
        box(side*5.65,4.4,z-Math.sign(z)*1.8,1.5,9,4.4,'#8d8e88')
        box(side*5.75,1.3,z-Math.sign(z),2,2.6,3.8,'#6d7073')
      }
      parts.add(new TubeGeometry(new CatmullRomCurve3(path),24,.48,10),'#d4c9ad')
      for (const side of [-1, 1]) {
        box(side * f.halfWidth, 1.2, z, 0.95, 2.4, 0.95, '#d4c9ad')
        box(side * (f.halfWidth - 0.5), 1.1, z + (z > 0 ? 0.55 : -0.55), 0.22, 0.7, 0.1, '#edb85a')
      }
    }
    for (let z = -60; z < 64; z += 12) {
      box(0,5.64,z,1.3,.13,1.7,'#ffedb5')
      box(0,.016,z,.17,.03,5,'#edb54d')
      for(const side of [-1,1]) {
        box(side*3.72,.016,z, .14,.03,12,'#ece3cc')
        box(side*4.76,.85,z,.08,.22,12,'#eb8d27')
      }
    }
  }
  const mesh = parts.mesh()
  mesh.position.set(f.x, f.y, f.z); mesh.rotation.y = f.yaw
  return mesh
}
