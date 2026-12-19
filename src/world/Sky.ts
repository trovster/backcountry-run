import { Color3, Color4, DirectionalLight, HemisphericLight, Mesh, MeshBuilder, ReflectionProbe, Scene, ShaderMaterial, StandardMaterial, Vector3, VertexData } from '@babylonjs/core'
import { fbm, noise, smooth } from './Noise'

export const SUN_DIRECTION = new Vector3(.6, -.45, -1).normalize()
const hex = Color3.FromHexString
const mix = Color3.Lerp

// The cloud plane is projected onto the dome. Its pattern stays in the sky as the camera pitches.
const vertexSource = `
  attribute vec3 position;
  uniform mat4 worldViewProjection;
  varying vec3 ray;
  void main() {
    ray = position;
    gl_Position = worldViewProjection * vec4(position, 1.);
  }`
const fragmentSource = `
  precision highp float;
  varying vec3 ray;
  float hash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * .1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise(vec2 p) {
    vec2 f = fract(p), i = floor(p);
    f = f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  float billows(vec2 p) {
    return noise(p)*.52 + noise(2.04*p)*.28 + noise(4.1*p)*.13 + noise(8.2*p)*.07;
  }
  void main() {
    vec3 d = normalize(ray);
    float h = max(d.y,0.);
    vec3 sky = mix(vec3(1.,.876,.69),vec3(.30,.66,.91),smoothstep(.04,.235,h));
    sky = mix(sky,vec3(.11,.39,.72),smoothstep(.26,.85,h));
    float sun = max(0.,dot(d,vec3(${-SUN_DIRECTION.x},${-SUN_DIRECTION.y},${-SUN_DIRECTION.z})));
    sky += vec3(.69,.37,.10)*pow(sun,29.);
    vec2 uv = d.xz/(h+.025)*2.3;
    float v = billows(uv);
    vec3 cloud = mix(vec3(.74,.78,.85),vec3(1.,.99,.91),smoothstep(.33,.64,billows(uv+vec2(-.12,.18))));
    sky = mix(sky,cloud,smoothstep(.485,.60,v)*smoothstep(.085,.23,h));
    sky += vec3(1.,.92,.65)*(pow(sun,110.)*.6 + smoothstep(.9995,.9998,sun));
    gl_FragColor = vec4(pow(sky,vec3(2.2)),1.);
  }`

/** Three overlapping radial ridges, with fluted rock faces and snow collecting on the upper shelves. */
function skyline(scene: Scene) {
  const positions: number[] = [], indices: number[] = [], colors: number[] = [], normals: number[] = []
  const samples = 768, rows = 15
  for (let layer = 0; layer < 3; layer++) {
    const base = positions.length / 3, radius = 1250 - layer * 210
    for (let i = 0; i <= samples; i++) {
      const a = (i % samples) * 2 * Math.PI / samples
      const x = Math.sin(a), z = Math.cos(a)
      const ridge = (scale: number) => noise(x * scale, z * scale, 12 + layer * 773)
      const summit = Math.max(0, 1 - Math.hypot(x - .18, z - .984) * 3.6)
      const rough = ridge(6) * .045 + ridge(16) * .025 + ridge(50) * .012 + ridge(100) * .006
      const peak = layer === 0 ? .109 + rough * .79 + .087 * summit ** 1.45
        : layer === 1 ? .074 + rough * .57 : .04 + rough * .36
      for (let j = 0; j <= rows; j++) {
        const t = j / rows
        const fold = fbm(x * 19 + t * 1.7, z * 19 - t * 1.2, 15 + layer)
        const r = radius * (.84 + .16 * t + .056 * fold * (1 - t))
        const y = peak * t - .08 * (1 - t) ** 2
        positions.push(x * r, y * radius, z * r)
        normals.push(0, 1, 0)
        const veins = fbm(x * 43 + t * t * 3, z * 43 + t * 4, 193 + layer)
        const light = smooth(-.48,.6,fold * .64 + veins * .76 + ridge(9) * .21)
        let c = layer === 0 ? mix(hex('#566986'), hex('#b0b8bb'), light)
          : layer === 1 ? mix(hex('#496578'), hex('#829591'), light)
          : mix(hex('#486963'), hex('#96aa78'), light)
        if (!layer) {
          const snow = smooth(.149, .19, y + veins * .043 + ridge(85) * .015 + light * .012)
          c = mix(c, mix(hex('#b8cee0'), hex('#fff5db'), light), snow)
        }
        c = mix(hex('#bdd4d4'), c, smooth(-.012, [.135, .087, .058][layer]!, y))
        colors.push(c.r, c.g, c.b, 1)
        if (j && i) {
          const n = base + i * (rows + 1) + j
          indices.push(n - 1, n, n - rows - 1, n - rows - 1, n - rows - 2, n - 1)
        }
      }
    }
  }
  const mesh = new Mesh('alpine skyline', scene), data = new VertexData()
  Object.assign(data, { positions, normals, colors, indices }); data.applyToMesh(mesh)
  const mat = new StandardMaterial('atmospheric perspective', scene)
  mat.disableLighting = true; mat.fogEnabled = false; mat.emissiveColor = Color3.White()
  mat.backFaceCulling = false; mat.freeze()
  mesh.material = mat; mesh.infiniteDistance = true; mesh.isPickable = false
  return mesh
}

export function createSky(scene: Scene) {
  scene.fogColor = hex('#bdd4d4')
  scene.clearColor = Color4.FromColor3(scene.fogColor)
  scene.fogMode = Scene.FOGMODE_EXP2
  scene.fogDensity = .0037
  const hemi = new HemisphericLight('blue sky fill', Vector3.Up(), scene)
  hemi.diffuse = hex('#c7ddff'); hemi.groundColor = hex('#887e80'); hemi.intensity = .8
  const sun = new DirectionalLight('afternoon sun', SUN_DIRECTION.clone(), scene)
  sun.diffuse = hex('#ffe4b8'); sun.intensity = 1.6
  const sky = MeshBuilder.CreateSphere('sky dome', { diameter: 3200, segments: 24, sideOrientation: Mesh.BACKSIDE }, scene)
  sky.material = new ShaderMaterial('sky', scene, { vertexSource, fragmentSource }, {
    attributes: ['position'], uniforms: ['worldViewProjection'],
  })
  sky.isPickable = false; sky.infiniteDistance = true
  const ridges = skyline(scene)
  // One-off image-based lighting: the dome and ridges are baked once into a mipped cube for PBR reflections (offline, no assets).
  const probe = new ReflectionProbe('sky probe', 128, scene, true)
  probe.renderList!.push(sky, ridges); probe.refreshRate = 0; probe.position.set(0, 2, 0)
  scene.environmentTexture = probe.cubeTexture; scene.environmentIntensity = .9
  return sun
}
