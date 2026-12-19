import { MaterialPluginBase, RawTexture, Texture } from '@babylonjs/core'
import type { Scene, StandardMaterial } from '@babylonjs/core'
import { hash, lerp } from './Noise'
import { Surface } from './Roads'
import { SUN_DIRECTION } from './Sky'

/** Detail layer (an RGBA channel of the detail atlas) used by each surface. */
const LAYER: Record<number, number> = {
  [Surface.Grass]: 0, [Surface.Mud]: 1, [Surface.Dirt]: 1, [Surface.Rock]: 2, [Surface.Sand]: 3, [Surface.Water]: 3, [Surface.Tarmac]: 3,
}
export const surfaceLayer = (s: number) => LAYER[s] ?? 0

const N = 256
/** Periodic value noise: `cells` lattice cells across the tile. */
function tile(cells: number, seed: number) {
  const out = new Float32Array(N * N), step = cells / N
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x * step, fy = y * step, ix = Math.floor(fx), iy = Math.floor(fy)
    const tx = fx - ix, ty = fy - iy, u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty)
    const h = (a: number, b: number) => hash(((a % cells) + cells) % cells, ((b % cells) + cells) % cells, seed)
    out[y * N + x] = lerp(lerp(h(ix, iy), h(ix + 1, iy), u), lerp(h(ix, iy + 1), h(ix + 1, iy + 1), u), v)
  }
  return out
}
const fbm = (seed: number, cells: number[]) => {
  const layers = cells.map((c, i) => tile(c, seed + i * 17)), out = new Float32Array(N * N)
  let total = 0; cells.forEach((_, i) => total += .5 ** i)
  for (let i = 0; i < out.length; i++) { let v = 0; layers.forEach((l, k) => v += (l[i]! - .5) * .5 ** k); out[i] = v / total }
  return out
}
/** Periodic cellular noise: returns edge distance (F2 - F1) and a per-cell tone. */
function cells(grid: number, seed: number) {
  const edge = new Float32Array(N * N), tone = new Float32Array(N * N), size = N / grid
  const pt = (cx: number, cy: number) => { const wx = ((cx % grid) + grid) % grid, wy = ((cy % grid) + grid) % grid; return [cx + hash(wx, wy, seed), cy + hash(wx, wy, seed + 5), hash(wx, wy, seed + 9)] as const }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = x / size, py = y / size, gx = Math.floor(px), gy = Math.floor(py)
    let f1 = 9, f2 = 9, id = 0
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const [qx, qy, t] = pt(gx + i, gy + j), d = Math.hypot(qx - px, qy - py)
      if (d < f1) { f2 = f1; f1 = d; id = t } else if (d < f2) f2 = d
    }
    edge[y * N + x] = f2 - f1; tone[y * N + x] = id
  }
  return { edge, tone }
}

/** Tiling detail atlas, one surface per channel: R turf, G dirt and mud, B cracked rock, A fine grit for sand and tarmac. */
export function detailAtlas(scene: Scene) {
  const grass = fbm(3, [8, 16, 32]), dirt = fbm(7, [6, 12, 24, 48]), rockFbm = fbm(11, [8, 24, 64]), grit = fbm(13, [4, 48, 96])
  const rock = cells(7, 21), rock2 = cells(19, 23)
  const bytes = new Uint8Array(N * N * 4), byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)))
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x
    const r = .5 + grass[i]! * .9
    const g = .5 + dirt[i]! * 1.1 + (hash(x, y, 5) > .99 ? .16 : 0)
    const crack = Math.min(1, rock.edge[i]! / .1), crack2 = Math.min(1, rock2.edge[i]! / .12)
    const b = .28 + (rock.tone[i]! - .5) * .26 + rockFbm[i]! * .6 + crack * .22 + crack2 * .1
    const a = .5 + (hash(x, y, 8) - .5) * .2 + grit[i]! * .5 + Math.sin((x + grit[i]! * 90) * Math.PI * 2 / N * 8) * .05
    bytes.set([byte(r), byte(g), byte(b), byte(a)], i * 4)
  }
  const tex = RawTexture.CreateRGBATexture(bytes, N, N, scene, true, false, Texture.TRILINEAR_SAMPLINGMODE)
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE; tex.anisotropicFilteringLevel = 16
  return tex
}

/**
 * Splats the per-vertex `surf` weights (grass, dirt, rock, grit) onto a StandardMaterial: three detail scales, a slope-driven rock
 * blend with strata, and a distance-faded derivative bump so the ground reads as relief under the sun. Lights, shadows and fog still come from the host.
 */
export class TerrainPlugin extends MaterialPluginBase {
  private atlas: RawTexture
  constructor(material: StandardMaterial, atlas: RawTexture) {
    super(material, 'Terrain', 200, { TERRAIN: false })
    this.atlas = atlas
    this._enable(true)
  }
  prepareDefines(defines: Record<string, unknown>) { defines.TERRAIN = true }
  getClassName() { return 'TerrainPlugin' }
  getSamplers(samplers: string[]) { samplers.push('terrainAtlas') }
  getAttributes(attributes: string[]) { attributes.push('surf') }
  bindForSubMesh(uniformBuffer: { setTexture(name: string, texture: RawTexture): void }) { uniformBuffer.setTexture('terrainAtlas', this.atlas) }
  getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType === 'vertex') return { CUSTOM_VERTEX_DEFINITIONS: 'attribute vec4 surf; varying vec4 vSurf;', CUSTOM_VERTEX_MAIN_END: 'vSurf = surf;' }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        varying vec4 vSurf;
        uniform sampler2D terrainAtlas;
        vec2 terrainGrad;
      `,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        {
          vec3 wp = vPositionW;
          float dist = length(vEyePosition.xyz - wp);
          float steep = smoothstep(.2, .5, 1. - normalW.y);
          vec4 w = mix(vSurf, vec4(0., 0., 1., 0.), steep);
          w /= max(dot(w, vec4(1.)), .001);
          // Two projections (top-down and side-on) blended by slope, so cliffs do not stretch; the mid layer is rotated against the grid.
          vec2 pA = wp.xz, pB = vec2(wp.x + wp.z, wp.y * 1.3);
          mat2 rot = mat2(.8, -.6, .6, .8);
          vec4 t1 = texture2D(terrainAtlas, pA / 2.3), t2 = texture2D(terrainAtlas, rot * pA / 9.1 + .37), t3 = texture2D(terrainAtlas, pA / 51. + .71);
          if (steep > .02) {
            t1 = mix(t1, texture2D(terrainAtlas, pB / 2.3), steep); t2 = mix(t2, texture2D(terrainAtlas, rot * pB / 9.1 + .37), steep); t3 = mix(t3, texture2D(terrainAtlas, pB / 51. + .71), steep);
          }
          vec2 p = pA;
          float near = 1. - smoothstep(30., 110., dist);
          float tiny = 1. - smoothstep(3., 15., dist);
          vec4 t0 = texture2D(terrainAtlas, p / .53 + .13);
          float d1 = dot(t1, w) - .5, d2 = dot(t2, w) - .5, d3 = dot(t3, w) - .5;
          float shade = 1. + (dot(t0, w) - .5) * .5 * tiny + d1 * .5 * near + d2 * .45 + d3 * .4;
          float e = 1. / 256.;
          terrainGrad = vec2(dot(texture2D(terrainAtlas, p / 2.3 + vec2(e, 0.)), w) - dot(t1, w), dot(texture2D(terrainAtlas, p / 2.3 + vec2(0., e)), w) - dot(t1, w)) * near * (1. - steep);
          vec3 c = baseColor.rgb;
          // Dry meadow patches and wet darkening, from the large scale layer.
          c *= mix(vec3(1.), vec3(1.06, 1.0, .86), w.x * smoothstep(.08, .4, d3));
          c *= mix(vec3(1.), vec3(.8, .92, .75), w.x * smoothstep(.08, .4, -d3));
          // Rock faces: warm strata over cool grey, brighter ledges on flatter shelves.
          float strata = sin(wp.y * 2.4 + t3.b * 5.) * .5 + .5;
          vec3 rockTint = mix(vec3(.5, .46, .43), vec3(.66, .58, .5), strata) * (.75 + t2.b * .5);
          c = mix(c, rockTint, steep * .75);
          baseColor.rgb = c * shade;
        }
      `,
      CUSTOM_FRAGMENT_BEFORE_LIGHTS: `
        normalW = normalize(normalW - vec3(terrainGrad.x, 0., terrainGrad.y) * 4.);
      `,
    }
  }
}

/**
 * Foliage and structure shading for the shared scenery material. Vertex alpha marks the kind: 1 static (stone, timber), about .92 rock
 * (cracked detail), .945 timber grain, .965 masonry, below .9 wood that bends in the wind, below .65 leaves that also get leaf-cluster speckle and a soft sun-lit rim.
 */
export class FoliagePlugin extends MaterialPluginBase {
  private atlas: RawTexture
  constructor(material: StandardMaterial, atlas: RawTexture) {
    super(material, 'Foliage', 210, { FOLIAGE: false })
    this.atlas = atlas
    this._enable(true)
  }
  prepareDefines(defines: Record<string, unknown>) { defines.FOLIAGE = true }
  getClassName() { return 'FoliagePlugin' }
  getSamplers(samplers: string[]) { samplers.push('foliageAtlas') }
  getUniforms() { return { ubo: [{ name: 'windTime', size: 1, type: 'float' }], vertex: 'uniform float windTime;' } }
  bindForSubMesh(uniformBuffer: { setTexture(name: string, texture: RawTexture): void; updateFloat(name: string, value: number): void }) {
    uniformBuffer.setTexture('foliageAtlas', this.atlas); uniformBuffer.updateFloat('windTime', performance.now() * .001)
  }
  getCustomCode(shaderType: string): Record<string, string> {
    if (shaderType === 'vertex') return {
      CUSTOM_VERTEX_DEFINITIONS: 'varying vec3 vLeafP; varying float vKind;',
      CUSTOM_VERTEX_MAIN_BEGIN: 'vLeafP = position;',
      CUSTOM_VERTEX_UPDATE_WORLDPOS: `
        vKind = colorUpdated.a;
        if (colorUpdated.a < .45) {
          // Grass and flowers: alpha encodes height up the blade (.1 root to .4 tip); the tip leans with the wind and ripples.
          float f = (colorUpdated.a - .1) / .3, ph = worldPos.x * .35 + worldPos.z * .27;
          worldPos.x += (sin(windTime * 1.7 + ph) + .4 * sin(windTime * 4.3 + ph * 2.1)) * f * f * .13;
          worldPos.z += cos(windTime * 1.4 + ph * 1.2) * f * f * .08;
        } else if (colorUpdated.a < .9) {
          float bend = clamp(positionUpdated.y / 9., 0., 1.); bend *= bend;
          float ph = finalWorld[3].x * .21 + finalWorld[3].z * .17;
          float gust = sin(windTime * 1.3 + ph) + .5 * sin(windTime * 2.9 + ph * 2.3);
          worldPos.x += gust * bend * .16; worldPos.z += cos(windTime * 1.1 + ph) * bend * .09;
          if (colorUpdated.a < .65) worldPos.xyz += sin(vec3(windTime * 4.1 + position.x * 3., windTime * 3.3 + position.z * 3., windTime * 3.7 + position.y * 3.) + ph) * .03 * bend;
        }`,
    }
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `varying vec3 vLeafP; varying float vKind; uniform sampler2D foliageAtlas;
        float h31(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float vn3(vec3 x) {
          vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
          return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
            mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
        }`,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        if (vKind > .955 && vKind < .975) {
          float row = fract(vLeafP.y * 1.5), col = fract((vLeafP.x + vLeafP.z) * 1.05 + floor(vLeafP.y * 1.5) * .5);
          float joint = smoothstep(.0, .07, row) * smoothstep(.0, .05, col);
          float grain = texture2D(foliageAtlas, vec2(vLeafP.x + vLeafP.z, vLeafP.y) * .45).b;
          baseColor.rgb *= mix(.6, 1., joint) * (.78 + .5 * grain);
        } else if (vKind > .935 && vKind < .955) {
          vec2 q = vec2(vLeafP.x * 2.3 + vLeafP.y * 1.7, vLeafP.z * .16 + vLeafP.y * .2);
          baseColor.rgb *= .72 + .7 * texture2D(foliageAtlas, q).r;
        } else if (vKind > .9 && vKind < .935) {
          vec2 q = vLeafP.xz * .8 + vLeafP.y * vec2(.37, .61);
          float c1 = texture2D(foliageAtlas, q).b, c2 = texture2D(foliageAtlas, q * 3.7 + .2).b;
          baseColor.rgb *= .5 + 1.0 * c1 * (.75 + .5 * c2);
        }
        if (vKind > .45 && vKind < .65) {
          // Leaves: isotropic 3D value noise thresholded into soft clumps, fading out with distance (far LODs have no room for it).
          float fade = 1. - smoothstep(35., 100., length(vEyePosition.xyz - vPositionW));
          float sc = vKind > .55 ? 3.2 : 1.;
          float v = vn3(vLeafP * 20. * sc) * .55 + vn3(vLeafP * 44. * sc + 3.) * .45;
          float m = smoothstep(.2, .8, v);
          float warm = smoothstep(.55, .8, vn3(vLeafP * 2.6 + 9.));
          vec3 c = baseColor.rgb * mix(vKind > .55 ? .92 : .86, 1.07, m);
          c = mix(c, c * vec3(1.16, 1.04, .72), warm * .8);
          baseColor.rgb = mix(baseColor.rgb, c, fade);
        }`,
      CUSTOM_FRAGMENT_BEFORE_FRAGCOLOR: `
        if (vKind < .65) {
          vec3 v = normalize(vEyePosition.xyz - vPositionW);
          float rim = pow(1. - clamp(dot(normalW, v), 0., 1.), 2.5);
          vec3 sunTo = vec3(${-SUN_DIRECTION.x}, ${-SUN_DIRECTION.y}, ${-SUN_DIRECTION.z});
          float glow = pow(clamp(dot(-v, sunTo), 0., 1.), 3.) * (vKind > .55 ? .25 : .5);
          color.rgb += baseColor.rgb * (rim * .18 + .12 + glow * vec3(1., .8, .45));
        }`,
    }
  }
}
