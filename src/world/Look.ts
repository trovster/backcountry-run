import { DefaultRenderingPipeline, ImageProcessingConfiguration, ShadowGenerator } from '@babylonjs/core'
import type { AbstractMesh, Camera, DirectionalLight, Scene, Vector3 } from '@babylonjs/core'
import type { Streamer } from './Streamer'

export type Quality = 'low' | 'medium' | 'high'

/** `?quality=low|medium|high`; touch devices default to medium. */
export function readQuality(): Quality {
  const q = new URLSearchParams(location.search).get('quality')
  if (q === 'low' || q === 'medium' || q === 'high') return q
  return matchMedia('(pointer: coarse)').matches ? 'medium' : 'high'
}

/**
 * Post-processing: ACES tone mapping, mild bloom, grade and anti-aliasing.
 * StandardMaterial decodes its gamma-space hex palettes to linear when image processing is a post-process, and PBR is
 * linear already, so both land correctly. Custom ShaderMaterials must `pow(c, 2.2)` their output. Heavy stages scale with `quality`.
 */
export function createLook(scene: Scene, camera: Camera, quality: Quality) {
  const pipe = new DefaultRenderingPipeline('look', true, scene, [camera])
  pipe.samples = quality === 'high' ? 4 : 1
  pipe.fxaaEnabled = quality !== 'high'
  pipe.bloomEnabled = quality !== 'low'
  pipe.bloomThreshold = .82; pipe.bloomWeight = quality === 'high' ? .24 : .16
  pipe.bloomKernel = quality === 'high' ? 56 : 32; pipe.bloomScale = .5
  pipe.imageProcessingEnabled = true
  const ip = pipe.imageProcessing
  ip.toneMappingEnabled = true; ip.toneMappingType = ImageProcessingConfiguration.TONEMAPPING_ACES
  ip.exposure = 1.05; ip.contrast = 1.1
  ip.colorCurvesEnabled = true
  const curves = ip.colorCurves!
  curves.globalSaturation = 8; curves.shadowsHue = 238; curves.shadowsDensity = 10; curves.highlightsHue = 40; curves.highlightsDensity = 12
  scene.metadata = { ...scene.metadata, look: pipe }
  return pipe
}

/**
 * One sun shadow map follows the car. It holds the buggy plus the trees and rocks within `NEAR` metres, refreshed a few times a second
 * (casters are individual instances, so the cost stays at a few dozen small draws however big the view is).
 */
const NEAR = 38
export function createShadows(scene: Scene, sun: DirectionalLight, quality: Quality, casters: AbstractMesh[], streamer: Streamer, focus: Vector3) {
  const gen = new ShadowGenerator(quality === 'high' ? 2048 : 1024, sun)
  gen.usePercentageCloserFiltering = true; gen.filteringQuality = quality === 'high' ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_MEDIUM
  gen.bias = .0006; gen.normalBias = .02; gen.darkness = .12
  sun.shadowMinZ = 1; sun.shadowMaxZ = 140; sun.shadowFrustumSize = 60
  const list = gen.getShadowMap()!.renderList!
  let frame = 0
  scene.onBeforeRenderObservable.add(() => {
    if (frame++ % 12) return
    list.length = 0; list.push(...casters)
    if (quality !== 'low') list.push(...streamer.sceneryNear(focus.x, focus.z, NEAR))
  })
  return gen
}
