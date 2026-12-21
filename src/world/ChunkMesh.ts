import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshLambertMaterial, ShaderMaterial } from 'three'
import { detailAtlas, surfaceLayer } from './Surfaces'
import { SUN_DIRECTION } from './Sky'
import { Surface } from './Roads'
import { hash, lerp, noise, fbm, smooth } from './Noise'
import { inside } from './Features'
import type { World } from './World'

export const CHUNK_SIZE = 128
export const TERRAIN_COLORS = ['#a4b655', '#795038', '#8a8885', '#dfc08a', '#4a9b9e', '#615b51', '#cb9765'].map(c => new Color(c))
export interface TerrainData { positions: number[]; normals: number[]; colors: number[]; indices: number[]; surf: number[] }

// Baked into the vertex colours: hills shade the valley floor along the sun direction, and hollows hold a little occlusion.
const SUN_X = -SUN_DIRECTION.x / Math.hypot(SUN_DIRECTION.x, SUN_DIRECTION.z), SUN_Z = -SUN_DIRECTION.z / Math.hypot(SUN_DIRECTION.x, SUN_DIRECTION.z)
const SUN_RISE = -SUN_DIRECTION.y / Math.hypot(SUN_DIRECTION.x, SUN_DIRECTION.z)
function bakedLight(world: World, wx: number, wz: number, y: number) {
  let shadow = 0
  for (const d of [4, 9, 15, 23, 33, 46, 62]) shadow = Math.max(shadow, smooth(-.3, 3.5, world.heightAt(wx + SUN_X * d, wz + SUN_Z * d) - y - d * SUN_RISE))
  const around = (world.heightAt(wx + 7, wz) + world.heightAt(wx - 7, wz) + world.heightAt(wx, wz + 7) + world.heightAt(wx, wz - 7)) / 4
  return { shadow, occlusion: Math.max(-.12, Math.min(.3, (around - y) * .1)) }
}

export function terrainData(world: World, cx: number, cz: number): TerrainData {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], indices: number[] = [], surf: number[] = []
  const spacing = 4, cells = CHUNK_SIZE / spacing, stride = cells + 1
  const x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE
  for (let z = 0; z <= cells; z++) for (let x = 0; x <= cells; x++) {
    const wx = x0 + x * spacing, wz = z0 + z * spacing, y = world.heightAt(wx, wz), normal = world.normalAt(wx, wz)
    positions.push(wx, y, wz); normals.push(normal.x, normal.y, normal.z)
    const weights = [world.surfaceAt(wx, wz), world.surfaceAt(wx - 2, wz), world.surfaceAt(wx + 2, wz), world.surfaceAt(wx, wz - 2), world.surfaceAt(wx, wz + 2)]
    let r = 0, g = 0, b = 0
    for (const s of weights) { const c = TERRAIN_COLORS[s]!; r += c.r; g += c.g; b += c.b }
    const meadow = fbm(wx / 52, wz / 52, world.seed + 37)
    const v = 1.03 + meadow * .25 + noise(wx / 8, wz / 8, world.seed) * .075
    if (weights[0] === Surface.Grass) {
      r += meadow * .48
      b -= meadow * .078
    }
    const { shadow, occlusion } = bakedLight(world, wx, wz, y), lit = 1 - occlusion
    colors.push(r / 5 * v * lit * (1 - shadow * .46), g / 5 * v * lit * (1 - shadow * .4), b / 5 * v * lit * (1 - shadow * .26), 1)
    const layers = [0, 0, 0, 0]
    for (const s of weights) layers[surfaceLayer(s)]! += .2
    surf.push(...layers)
    if (x < cells && z < cells) {
      const i = z * stride + x
      const portal = world.features.some(f => f.kind === 'tunnel' &&
        Math.abs(wx + spacing / 2 - f.x) < f.halfWidth &&
        Math.abs(Math.abs(wz + spacing / 2 - f.z) - (f.halfLength - spacing / 2)) < spacing / 2)
      if (!portal) indices.push(i, i + stride, i + 1, i + 1, i + stride, i + stride + 1)
    }
  }
  // Generate a continuous ribbon using the same cross-section at both ends of each join.
  // Interpolate the actual rendered triangles to keep paint and gravel on top of the ground.
  function trackHeight(x: number, z: number) {
    const a = Math.floor(x / spacing) * spacing, b = Math.floor(z / spacing) * spacing
    const u = (x - a) / spacing, v = (z - b) / spacing
    const h10 = world.heightAt(a + spacing, b), h01 = world.heightAt(a, b + spacing)
    return u + v <= 1 ? world.heightAt(a, b) * (1 - u - v) + h10 * u + h01 * v
      : world.heightAt(a + spacing, b + spacing) * (u + v - 1) + h10 * (1 - v) + h01 * (1 - u)
  }
  for (const road of world.roads) {
    const paved = road.surface === Surface.Tarmac, circuit = road.circuit
    const red = new Color(0xe74418)
    const bands = circuit ? [-1.1,-1,-.95,-.91,-.58,-.39,-.24,-.1,.1,.24,.39,.58,.91,.95,1,1.1] : paved ? [-1.16, -1, -.94, -.89, -.57, -.33, -.026, .026, .33, .57, .89, .94, 1, 1.16]
      : [-1.18, -.87, -.66, -.42, -.18, .18, .42, .66, .87, 1.18]
    const palette = (circuit
      ? ['#957146','#f4e2c5','#c88d5a','#d9a26e','#c08b5b','#d09b6b','#c08b5b','#d29d70','#c08b5b','#d09b6b','#c08b5b','#d9a26e','#c88d5a','#f4e2c5','#957146']
      : paved
      ? ['#b29873','#505566','#fff5d8','#575b66','#505462','#575b67','#ffc860','#575b67','#505462','#575b66','#fff5d8','#505566','#b29873']
      : ['#998257','#c79969','#9e6f4c','#c3935e','#cfaa71','#c3935e','#9e6f4c','#c79969','#998257']).map(c => new Color(c))
    function section(j: number) {
      const p = road.points[j]!, prev = road.points[j-1] ?? (circuit ? road.points.at(-2)! : p), next = road.points[j+1] ?? (circuit ? road.points[1] : p)
      const dx = next.x - prev.x, dz = next.z - prev.z, scale = road.width / (2 * Math.hypot(dx, dz))
      return { x: p.x, z: p.z, dx: dz * scale, dz: -dx * scale }
    }
    for (let j = 1; j < road.points.length; j++) {
      const a = road.points[j - 1]!, b = road.points[j]!
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2
      if (mx < x0 || mx >= x0 + CHUNK_SIZE || mz < z0 || mz >= z0 + CHUNK_SIZE) continue
      const start = section(j - 1), end = section(j)
      const count = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 2)
      const row = (i: number) => {
        const t = i / count, x = lerp(a.x, b.x, t), z = lerp(a.z, b.z, t)
        const dx = lerp(start.dx, end.dx, t), dz = lerp(start.dz, end.dz, t)
        const jitter = hash(i===count?j+1:j,i%count,world.seed) * .085
        return bands.map((offset, k) => {
          const w = offset * (k === 0 || k === bands.length - 1 ? 1 + jitter : 1)
          const px = x + dx * w, pz = z + dz * w
          return { x: px, z: pz, y: trackHeight(px, pz) + .045 }
        })
      }
      let prev = row(0)
      for (let i = 1; i <= count; i++) {
        const next = row(i), center = next[Math.floor(bands.length / 2)]!
        if (!world.features.some(f => inside(f, center.x, center.z)) && !world.waterDepthAt(center.x, center.z)) {
          for (let k = 0; k < bands.length - 1; k++) {
            const base = positions.length / 3
            const kerb = circuit && (k === 1 || k === bands.length - 3) && j % 4 < 2
            const c = kerb ? red : palette[paved && k === 6 && j % 2 ? 5 : k]!
            const layer = surfaceLayer(paved && k > 0 && k < bands.length - 2 ? Surface.Tarmac : Surface.Dirt)
            for (const p of [prev[k]!, prev[k+1]!, next[k]!, next[k+1]!]) {
              positions.push(p.x, p.y, p.z); normals.push(0,1,0)
              colors.push(c.r,c.g,c.b,1)
              surf.push(layer === 0 ? 1 : 0, layer === 1 ? 1 : 0, layer === 2 ? 1 : 0, layer === 3 ? 1 : 0)
            }
            indices.push(base,base+2,base+1,base+1,base+2,base+3)
          }
        }
        prev = next
      }
    }
  }
  return { positions, normals, colors, indices, surf }
}

export function terrainMaterial() {
  const atlas = detailAtlas()
  const material = new MeshLambertMaterial({ vertexColors: true })
  material.addEventListener('dispose', () => atlas.dispose())
  // Retain Three's sun, fog and shadow code, with the four ground textures blended by surface.
  material.onBeforeCompile = shader => {
    shader.uniforms.atlas = { value: atlas }
    shader.vertexShader = 'attribute vec4 surf; varying vec4 weights; varying vec2 ground;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n weights = surf; ground = position.xz;')
    shader.fragmentShader = 'uniform sampler2D atlas; varying vec4 weights; varying vec2 ground;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        vec4 a = texture2D(atlas, ground / .74);
        vec4 b = texture2D(atlas, ground / 3.64);
        vec4 c = texture2D(atlas, mat2(.8,-.6,.6,.8)*ground / 19.);
        float shade = dot(a*.55 + b*.73 + c*.68, weights) + .02;
        diffuseColor.rgb *= max(.36, shade + (a.a-.5)*.63);
      `)
  }
  return material
}

export function groundMesh(data: TerrainData, material: MeshLambertMaterial) {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(data.positions,3))
  geometry.setAttribute('normal', new Float32BufferAttribute(data.normals,3))
  geometry.setAttribute('color', new Float32BufferAttribute(data.colors,4))
  geometry.setAttribute('surf', new Float32BufferAttribute(data.surf,4))
  geometry.setIndex(data.indices)
  const mesh = new Mesh(geometry, material)
  mesh.receiveShadow = true
  return mesh
}
export function buildTerrain(world: World, cx: number, cz: number, material: MeshLambertMaterial) {
  return groundMesh(terrainData(world,cx,cz),material)
}

/** Water tiles follow the baked river levels, including at chunk boundaries. Vertex alpha carries the water depth for shoreline blending. */
export function buildWater(world: World, cx: number, cz: number, material: ShaderMaterial) {
  const positions: number[] = [], indices: number[] = [], colors: number[] = []
  const step = 2, x0 = cx * CHUNK_SIZE, z0 = cz * CHUNK_SIZE
  for (let z = z0; z < z0 + CHUNK_SIZE; z += step) for (let x = x0; x < x0 + CHUNK_SIZE; x += step) {
    const waterY = world.waterYAt(x + step / 2, z + step / 2)
    if (waterY < -100 || world.heightAt(x + 1, z + 1) > waterY + 0.4) continue
    const base = positions.length / 3
    for (const [px, pz] of [[x, z], [x + step, z], [x, z + step], [x + step, z + step]]) {
      const sample = world.waterYAt(px!, pz!), y = (sample > -100 ? sample : waterY) + 0.04
      positions.push(px!, y, pz!); colors.push(1, 1, 1, Math.max(0, y - world.heightAt(px!, pz!)))
    }
    indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2)
  }
  if (!positions.length) return undefined
  const geometry = new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('tint',new Float32BufferAttribute(colors,4))
  geometry.setIndex(indices)
  return new Mesh(geometry,material)
}

const waterVertex = `
  attribute vec4 tint;
  varying vec3 wpos; varying float depth;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.);
    wpos = w.xyz; depth = tint.a;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`
const waterFragment = `
  precision highp float;
  varying vec3 wpos; varying float depth;
  uniform float time;  uniform vec3 sunDir; uniform vec3 fogColor; uniform float fogDensity;
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
  vec3 skyColour(vec3 d, vec3 sun) {
    float h = max(d.y, 0.);
    vec3 c = mix(vec3(1., .876, .69), vec3(.30, .66, .91), smoothstep(.04, .235, h));
    c = mix(c, vec3(.11, .39, .72), smoothstep(.26, .85, h));
    float s = max(0., dot(d, sun));
    return c + vec3(.69, .37, .10) * pow(s, 29.) + vec3(1., .92, .65) * pow(s, 110.) * .6;
  }
  void main() {
    vec3 v = cameraPosition - wpos; float dist = length(v); v /= dist;
    vec2 p = wpos.xz;
    // Gently animated ripples: four crossing wave trains plus a small noise cross-ripple, faded with distance.
    vec2 g = vec2(0.);
    g += vec2(.8, .6) * cos(dot(p, vec2(.8, .6)) * 1.1 + time * .8) * .07;
    g += vec2(-.5, .87) * cos(dot(p, vec2(-.5, .87)) * 2.1 - time * 1.0) * .05;
    g += vec2(.97, -.25) * cos(dot(p, vec2(.97, -.25)) * 3.7 + time * 1.4) * .02;
    g += (vec2(vnoise(p * 1.9 + time * .35), vnoise(p * 1.9 + 31. - time * .3)) - .5) * .1;
    g *= 1. - smoothstep(30., 200., dist) * .85;
    vec3 n = normalize(vec3(-g.x, 1., -g.y));
    float fres = .03 + .97 * pow(1. - max(dot(n, v), 0.), 5.);
    vec3 r = reflect(-v, n); r.y = abs(r.y);
    vec3 refl = skyColour(r, sunDir);
    float d = clamp(depth, 0., 3.);
    vec3 body = mix(vec3(.45, .75, .66), vec3(.06, .33, .45), smoothstep(.0, 1.6, d));
    vec3 col = mix(body, refl, clamp(fres * 1.15, 0., 1.));
    // Shoreline: soft edge, a wash of lighter shallows and a wobbling line of foam.
    float foamLine = smoothstep(.22, .0, depth + (vnoise(p * 2.3 + time * .2) - .5) * .18) * (.65 + .35 * sin(time * 1.2 + p.x * .9 + p.y * .7));
    col = mix(col, vec3(.95, .98, .95), clamp(foamLine, 0., 1.) * .7);
    float alpha = mix(.2, .93, smoothstep(.0, .7, depth)); alpha = max(alpha, fres * .8); alpha = max(alpha, foamLine * .8);
    float f = 1. - exp(-pow(dist * fogDensity, 2.));
    col = mix(col, fogColor, clamp(f, 0., 1.));
    gl_FragColor = vec4(pow(col, vec3(2.2)), alpha);
    #include <colorspace_fragment>
  }`

export function waterMaterial() {
  return new ShaderMaterial({
    vertexShader: waterVertex, fragmentShader: waterFragment, side: DoubleSide, transparent: true,
    uniforms: { sunDir: { value: SUN_DIRECTION.clone().negate() }, time: { value: 0 },
      fogColor: { value: new Color(0xbdd4d4) }, fogDensity: { value: .0033 } },
  })
}
