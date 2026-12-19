import { MeshBuilder, Vector3 } from '@babylonjs/core'
import type { Mesh, Scene } from '@babylonjs/core'
import { makeProp, STONE, TIMBER } from './Props'
import type { Feature } from './Features'

export function buildFeature(scene: Scene, f: Feature) {
  const parts: [Mesh, string, number?][] = []
  const box = (name: string, x: number, y: number, z: number, w: number, h: number, d: number, color: string, kind = 1) => {
    const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene)
    m.position.set(x, y, z); parts.push([m, color, kind]); return m
  }
  const length = f.halfLength * 2, width = f.halfWidth * 2
  box('deck', 0, -0.22, 0, width, 0.44, length, f.kind === 'bridge' ? '#b8b196' : '#565e59', f.kind === 'bridge' ? TIMBER : 1)
  if (f.kind === 'bridge') {
    for (const side of [-1, 1]) {
      box('rail', side * (f.halfWidth - 0.12), 1, 0, 0.22, 0.22, length, '#d1c5a0', TIMBER)
      box('rail', side * (f.halfWidth - 0.12), 0.5, 0, 0.14, 0.14, length, '#b4aa8e', TIMBER)
      for (let z = -f.halfLength + 1; z < f.halfLength; z += 6) box('post', side * (f.halfWidth - 0.12), 0.5, z, 0.24, 1.2, 0.24, '#c5bda1', TIMBER)
      for (const z of [-20, 20]) box('pier', side * 3.4, -4.3, z, 1.1, 8, 1.5, '#a3a899', STONE)
    }
    for (let z = -f.halfLength + 0.5; z < f.halfLength; z += 2.5) box('deck joint', 0, 0.008, z, width - 0.4, 0.016, 0.05, '#838579')
  } else {
    for (const side of [-1, 1]) box('wall', side * f.halfWidth, 1.5, 0, 0.42, 3, length, '#aaa998', STONE)
    const arch: Vector3[][] = []
    for (let i = 0; i <= 24; i++) {
      const a = i / 24 * Math.PI, x = Math.cos(a) * f.halfWidth, y = 2.4 + Math.sin(a) * 3.4
      arch.push([new Vector3(x, y, -f.halfLength), new Vector3(x, y, f.halfLength)])
    }
    const roof = MeshBuilder.CreateRibbon('arched roof', { pathArray: arch, sideOrientation: 2 }, scene)
    parts.push([roof, '#b5b2a3', STONE])
    for (const z of [-f.halfLength, f.halfLength]) {
      const path = Array.from({ length: 25 }, (_, i) => new Vector3(Math.cos(i / 24 * Math.PI) * f.halfWidth, 2.4 + Math.sin(i / 24 * Math.PI) * 3.4, z))
      // Fill the gap between the curved lining and the straight edge of the terrain cut.
      const backing = path.map(p => [new Vector3(p.x,p.y,z), new Vector3(p.x,18.9,z-Math.sign(z)*4.2)])
      parts.push([MeshBuilder.CreateRibbon('stone spandrel', {pathArray:backing,sideOrientation:2}, scene),'#a29d90',STONE])
      for(const side of [-1,1]){
        box('abutment',side*5.65,4.4,z-Math.sign(z)*1.8,1.5,9,4.4,'#8d8e88',STONE)
        box('base',side*5.75,1.3,z-Math.sign(z),2,2.6,3.8,'#6d7073',STONE)
      }
      const portal = MeshBuilder.CreateTube('portal arch', { path, radius: 0.48, tessellation: 12 }, scene)
      parts.push([portal, '#d4c9ad'])
      for (const side of [-1, 1]) {
        box('portal', side * f.halfWidth, 1.2, z, 0.95, 2.4, 0.95, '#d4c9ad')
        box('reflector', side * (f.halfWidth - 0.5), 1.1, z + (z > 0 ? 0.55 : -0.55), 0.22, 0.7, 0.1, '#edb85a')
      }
    }
    for (let z = -60; z < 64; z += 12) {
      box('ceiling lamp',0,5.64,z,1.3,.13,1.7,'#ffedb5')
      box('centre stripe',0,.016,z,.17,.03,5,'#edb54d')
      for(const side of [-1,1]) {
        box('edge marking',side*3.72,.016,z, .14,.03,12,'#ece3cc')
        box('wall stripe',side*4.76,.85,z,.08,.22,12,'#eb8d27')
      }
    }
  }
  const mesh = makeProp(scene, f.name, parts)
  mesh.isVisible = true; mesh.position.set(f.x, f.y, f.z); mesh.rotation.y = f.yaw
  mesh.receiveShadows = true; mesh.freezeWorldMatrix()
  return mesh
}
