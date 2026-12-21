import { BackSide, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, ShaderMaterial, SphereGeometry, Vector3 } from 'three'
import { fbm, noise, smooth } from './Noise'

export const SUN_DIRECTION = new Vector3(-.91, -.86, -.36).normalize()
const hex = (value: string) => new Color(value)
const mix = (a: Color, b: Color, t: number) => a.lerp(b,t)

// The cloud plane is projected onto the dome. Its pattern stays in the sky as the camera pitches.
const vertexSource = `

  varying vec3 ray;
  void main() {
    ray = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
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
    vec3 sky = mix(vec3(1.,.93,.77),vec3(.32,.72,.95),smoothstep(.025,.215,h));
    sky = mix(sky,vec3(.11,.39,.72),smoothstep(.26,.85,h));
    float sun = max(0.,dot(d,vec3(${-SUN_DIRECTION.x},${-SUN_DIRECTION.y},${-SUN_DIRECTION.z})));
    sky += vec3(.69,.37,.10)*pow(sun,29.);
    vec2 uv = d.xz/(h+.025)*2.3;
    float v = billows(uv);
    vec3 cloud = mix(vec3(.74,.78,.85),vec3(1.,.99,.91),smoothstep(.33,.64,billows(uv+vec2(-.12,.18))));
    sky = mix(sky,cloud,smoothstep(.49,.607,v)*smoothstep(.04,.16,h));
    sky += vec3(1.,.92,.65)*(pow(sun,110.)*.6 + smoothstep(.9995,.9998,sun));
    gl_FragColor = vec4(sky,1.);
  }`

/** Three overlapping radial ridges, with fluted rock faces and snow collecting on the upper shelves. */
function skyline(sector: number) {
  const positions: number[] = [], indices: number[] = [], colors: number[] = []
  const samples = 124, rows = 26
  for (let layer = 0; layer < 3; layer++) {
    const base = positions.length / 3, radius = 1450 - layer * 310
    for (let i = 0; i <= samples; i++) {
      const a = (sector + i / samples) * Math.PI / 6
      const x = Math.sin(a), z = Math.cos(a)
      const ridge = (scale: number) => noise(x * scale, z * scale, 12 + layer * 773)
      const summit = Math.max(0, 1 - Math.min(Math.hypot(x - .18, z - .984),Math.hypot(x+.687,z+.727)) * 4.2)
      const rough = ridge(6) * .045 + ridge(16) * .025 + ridge(50) * .012 + ridge(100) * .006 + ridge(185) * .003
      const peak = layer === 0 ? .121 + rough * .95 + .092 * summit ** 1.15
        : layer === 1 ? .083 + rough * .66 : .045 + rough * .36
      for (let j = 0; j <= rows; j++) {
        const t = j / rows
        const fold = fbm(x * 19 + t * 1.7, z * 19 - t * 1.2, 15 + layer)
        const r = radius * (.84 + .16 * t + .056 * fold * (1 - t))
        const y = peak * t - .08 * (1 - t) ** 2
        positions.push(x * r, y * radius, z * r)
        const veins = fbm(x * 43 + t * t * 3, z * 43 + t * 4, 193 + layer)
        const scree = noise(x*165+t*12,z*165-t*8,632)
        const light = smooth(-.48,.6,fold * .89 + veins * .92 + ridge(9) * .21 + scree*.18)
        let c = layer === 0 ? mix(hex('#566986'), hex('#b0b8bb'), light)
          : layer === 1 ? mix(hex('#496578'), hex('#829591'), light)
          : mix(hex('#486963'), hex('#96aa78'), light)
        if (!layer) {
          const snow = smooth(.14, .15, y + scree*.014 + veins * .061 + ridge(85) * .015 + light * .012)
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
  const geometry = new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new Float32BufferAttribute(colors,4))
  geometry.setIndex(indices)
  return new Mesh(geometry, new MeshBasicMaterial({vertexColors:true,side:DoubleSide,fog:false}))
}

export function createSky() {
  const sky = new Group()
  const dome = new Mesh(new SphereGeometry(1800,48,24), new ShaderMaterial({
    side: BackSide, depthWrite: false, vertexShader: vertexSource, fragmentShader: fragmentSource,
  }))
  dome.renderOrder = -1
  sky.add(dome)
  // Cull the sectors behind the chase camera.
  for (let i=0;i<12;i++) sky.add(skyline(i))
  return sky
}
