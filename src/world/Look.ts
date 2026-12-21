import { DirectionalLight, FogExp2, HemisphereLight, PCFShadowMap, Scene, WebGLRenderer } from 'three'
import { SUN_DIRECTION } from './Sky'

export type Quality = 'low' | 'medium' | 'high'

/** `?quality=low|medium|high`; touch devices default to medium. */
export function readQuality(): Quality {
  const q = new URLSearchParams(location.search).get('quality')
  if (q === 'low' || q === 'medium' || q === 'high') return q
  return matchMedia('(pointer: coarse)').matches ? 'medium' : 'high'
}

export function createLook(scene: Scene, renderer: WebGLRenderer, quality: Quality) {
  scene.fog = new FogExp2(0xbdd4d4, .0034)
  const sun = new DirectionalLight(0xffe2b0, 2.78)
  const ambient = new HemisphereLight(0xd7ecff,0xffd7b2,1.65)
  scene.add(ambient,sun,sun.target)
  renderer.shadowMap.enabled = quality !== 'low'
  renderer.shadowMap.type = PCFShadowMap
  sun.castShadow = true
  sun.shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1024)
  sun.shadow.normalBias = .018
  sun.shadow.bias = -.00024
  sun.shadow.radius = 2
  const camera = sun.shadow.camera
  camera.near = .5; camera.far = 145
  return (x: number, y: number, z: number, menu: boolean) => {
    const size = menu ? 9 : 32
    if (camera.right !== size) {
      camera.right = camera.top = size; camera.left = camera.bottom = -size
      camera.updateProjectionMatrix()
    }
    sun.target.position.set(-x,y,z)
    sun.position.copy(sun.target.position).addScaledVector(SUN_DIRECTION,-70)
  }
}
