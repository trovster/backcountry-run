// Original tube-frame buggy. Build a portable GLB in metres, +Z forward, pivot at the centre of mass.
import { mkdirSync, writeFileSync } from 'node:fs'
import { BoxGeometry, BufferGeometry, CatmullRomCurve3, CylinderGeometry, DoubleSide, Float32BufferAttribute,
  Group, Quaternion, LatheGeometry, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3 } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'

// GLTFExporter uses the browser FileReader API for its final binary buffer.
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend() }
}
const car = new Group()
car.name = 'Backcountry'
const parts = new Map()
function finish(name) {
  const group = new Group()
  group.name = name
  // Moving components would otherwise require a draw for each material on every wheel of every car.
  if (name !== 'Chassis') {
    const batch = []
    for (const [m,geometries] of parts) {
      if (m === orange) continue
      for (const g of geometries) {
        const colours = new Float32Array(g.attributes.position.count*3)
        for (let i=0;i<colours.length;i+=3) m.color.toArray(colours,i)
        g.setAttribute('color', new Float32BufferAttribute(colours,3))
        batch.push(g)
      }
      parts.delete(m)
    }
    parts.set(name==='Wheel' ? rim : hardware, batch)
  }
  for (const [material, geometries] of parts) {
    const mesh = new Mesh(mergeVertices(mergeGeometries(geometries)), material)
    group.add(mesh)
  }
  parts.clear()
  return group
}
function paint(name, color, metalness = .1, roughness = .55, emissive = 0) {
  const m = new MeshStandardMaterial({ color, metalness, roughness, emissive, side: DoubleSide })
  m.name = name
  return m
}
const orange = paint('Livery', 0xff790a, .27, .29), black = paint('Cage', 0x202329, .55, .39)
const dark = paint('Graphite', 0x101218), steel = paint('Alloy', 0xaab3b9, .67, .3), rubber = paint('Tyre', 0x202125, 0, .89)
const tread = paint('Tread', 0x2c2c2c, 0, .83), white = paint('Ivory', 0xfff4da), red = paint('Spring', 0xf02518)
const lamp = paint('Headlights', 0xfff5e1, .2, .25, 0xfff3cb), brake = paint('Brakes', 0xe01809, .2, .35, 0x700300)
const blue = paint('Visor', 0x116790, .6, .15)
const rim = paint('Wheel assembly', 0xffffff,.14,.75), hardware = paint('Suspension',0xffffff,.4,.38)
rim.vertexColors = hardware.vertexColors = true
const PI = Math.PI, up = new Vector3(0, 1, 0), vec = a => new Vector3(...a)
function add(m, g, p = [0, 0, 0]) {
  g.translate(...p)
  if (g.index) g = g.toNonIndexed()
  g.deleteAttribute('uv')
  if (!parts.has(m)) parts.set(m, [])
  parts.get(m).push(g)
}
function box(m, p, w, h, d, angle = 0, radius = 0) {
  add(m, (radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new BoxGeometry(w, h, d)).rotateX(angle), p)
}
function bar(m, a, b, r, sides = 10) {
  const dir = vec(b).sub(vec(a))
  const tube = new CylinderGeometry(r, r, dir.length(), sides)
  tube.applyQuaternion(new Quaternion().setFromUnitVectors(up, dir.normalize()))
  add(m, tube, vec(a).lerp(vec(b), .5).toArray())
}
function panel(m, ...points) {
  const vertices = []
  for (let i = 2; i < points.length; i++) vertices.push(...points[0], ...points[i-1], ...points[i])
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(vertices, 3)); g.computeVertexNormals()
  add(m, g)
}
function ring(m, p, r, tube, axis = 0, segments = 32) {
  add(m, new TorusGeometry(r, tube, 6, segments).rotateY(axis), p)
}
function shock(a, b) {
  bar(steel, a, b, .035)
  const dir = vec(b).sub(vec(a)), q = new Quaternion().setFromUnitVectors(up, dir.clone().normalize())
  bar(dark, a, vec(a).lerp(vec(b), .68).toArray(), .054)
  const coil = Array.from({ length: 105 }, (_, i) => {
    const t = i / 104, angle = t * PI * 16
    return new Vector3(Math.cos(angle) * .076, dir.length() * (.06 + t * .77), Math.sin(angle) * .076).applyQuaternion(q).add(vec(a))
  })
  add(red, new TubeGeometry(new CatmullRomCurve3(coil), 104, .016, 5))
}
// A single wheel mesh set is shared by the four animated hubs and the spare.
const profile = [[-.17,.215],[-.198,.25],[-.21,.33],[-.197,.398],[-.164,.428],[0,.433],[.164,.428],[.197,.398],[.21,.33],[.198,.25],[.17,.215]]
add(rubber, new LatheGeometry(profile.map(([x,r]) => new Vector2(r,x)), 48).rotateZ(PI/2))
for (let i = 0; i < 32; i++) {
  for (const s of [-1, 1]) {
    const a = (i + s * .13) * PI / 16
    add(tread, new BoxGeometry(.121, .062, .063).rotateY(.33*s).translate(.058*s, .435, 0).rotateX(a))
    add(tread, new BoxGeometry(.122, .059, .064).rotateY(-.22*s).rotateZ(-.25*s).translate(.153*s, .416, 0).rotateX(a+.048))
  }
}
bar(dark, [-.16,0,0], [.16,0,0], .226, 40)
for (const s of [-1,1]) {
  for (const [r,t,m,x] of [[.36,.005,tread,.206],[.28,.007,tread,.206],[.237,.014,black,.192],[.218,.013,orange,.199],[.196,.008,steel,.195]])
    ring(m,[s*x,0,0],r,t,PI/2,40)
  for (let i = 0; i < 12; i++) {
    const a = i * PI / 6
    add(black, new BoxGeometry(.044,.146,.036).translate(.18*s,.13,0).rotateX(a))
    bar(steel,[.197*s,Math.cos(a)*.22,Math.sin(a)*.22],[.214*s,Math.cos(a)*.22,Math.sin(a)*.22],.009,6)
    if (i % 2) bar(steel,[.204*s,Math.cos(a)*.057,Math.sin(a)*.057],[.222*s,Math.cos(a)*.057,Math.sin(a)*.057],.011,6)
  }
  bar(black, [.158*s,0,0], [.21*s,0,0], .083)
  bar(steel, [.21*s,0,0], [.225*s,0,0], .036)
}
const wheel = finish('Wheel')
for (const [i,z] of [-1.4,1.4].entries()) for (const [j,x] of [-.99,.99].entries()) {
  const hub = wheel.clone()
  hub.name = 'Wheel' + (2*i+j); hub.position.set(x,-.56,z)
  car.add(hub)
}
wheel.name = 'Spare'; wheel.position.set(0,.28,-1.27); wheel.rotation.z = PI/2; wheel.rotation.x = -.36
car.add(wheel)

// Aluminium skid pan, open footwell, tapered bonnet, black grille and bash bar.
box(dark, [0,-.244,0], 1.27,.245,2.95,0,.06)
box(steel, [0,-.375,.07], 1.15,.043,3.04)
box(black,[0,-.14,1.39],.92,.32,.86,.12,.07)
box(orange,[0,.125,1.18],1.054,.29,1.04,.187,.065)
box(dark,[0,-.044,1.695],.92,.188,.07,.187,.025)
for(let i=-6;i<=6;i++) box(black,[i*.063,-.041,1.737],.027,.14,.016,.187)
box(steel,[0,-.285,1.723],.71,.06,.42,.94)
for (const s of [-1,1]) {
  const x = s*.64
  // Rails, triangulated cage, roof extensions and upper side-impact protection.
  for (const [a,b] of [
    [[x,-.29,-1.56],[x,-.29,1.65]], [[x,-.28,-.88],[x,1,-.63]],
    [[x,1,-.63],[x,.98,.39]], [[x,.98,.39],[x,.24,.96]],
    [[x,.24,.96],[.47*s,-.03,1.76]], [[x,.985,-.62],[.55*s,.05,-1.68]],
    [[x,.29,-.83],[x,.25,.9]], [[x,.29,-.8],[x,-.24,.74]],
    [[x,.28,.78],[x,-.26,-.82]], [[x,.28,-.8],[x,-.28,-1.65]],
    [[x,-.28,-.8],[.55*s,.05,-1.68]], [[.54*s,-.23,1.91],[.63*s,-.25,1.38]],
    [[.55*s,-.235,1.915],[.42*s,.005,1.915]], [[.54*s,-.25,-1.82],[.54*s,.06,-1.67]]
  ]) bar(black,a,b,.043)
  bar(black,[x,1,-.62],[-x,.31,-.82],.032)
  bar(black,[x,.97,.39],[.08*s,.335,.83],.029)
  bar(orange,[.72*s,-.276,-.76],[.72*s,-.276,.8],.044)
  // Body cladding and two-tone diagonal livery, with racing number 27.
  const side = (m, dx, ...yz) => panel(m,...yz.map(([y,z])=>[s*dx,y,z]))
  side(orange,.678,[-.23,-.77],[.44,-.86],[.18,.28],[.28,.84],[-.23,.76])
  side(black,.68,[-.23,-.77],[.39,-.84],[.204,-.18],[-.23,.24])
  side(white,.683,[-.23,.3],[.18,-.09],[.157,.022],[-.23,.41])
  side(red,.683,[-.23,.47],[.17,.08],[.17,.13],[-.23,.56])
  const digit = (offset, ...yz) => side(white, offset, ...yz.map(([y,z])=>[y,s<0 ? -.924-z : z]))
  const segment = (z1,y1,z2,y2) => {
    const d = .026, skew = .13
    digit(.686,[y1-d,z1-d+y1*skew],[y1+d,z1-d+y1*skew],[y2+d,z2+d+y2*skew],[y2-d,z2+d+y2*skew])
  }
  for (const y of [-.105,.055,.215]) segment(-.66,y,-.518,y)
  digit(.687,[.055,-.545],[.22,-.525],[.22,-.47],[.055,-.49])
  digit(.687,[-.105,-.7],[.055,-.68],[.055,-.625],[-.105,-.645])
  segment(-.42,.215,-.28,.215)
  digit(.687,[-.13,-.425],[.21,-.285],[.21,-.225],[-.13,-.36])
  for (let i=0;i<3;i++) side(black,.69,[-.16,.535+i*.064],[-.04,.62+i*.064],[-.04,.66+i*.064],[-.16,.575+i*.064])
  // Nose stripes, lights and mirrors.
  box(black,[.155*s,.285,1.18],.16,.012,.922,.187)
  box(white,[.272*s,.287,1.18],.031,.012,.918,.187)
  bar(black,[.387*s,.124,1.635],[.387*s,.124,1.777],.137,24)
  ring(steel,[.387*s,.124,1.777],.102,.014)
  bar(lamp,[.387*s,.124,1.778],[.387*s,.124,1.79],.092,24)
  bar(black,[x,.38,.8],[.826*s,.43,.72],.019)
  box(black,[.838*s,.454,.71],.185,.118,.09,0,.032)
  box(steel,[.838*s,.454,.664],.153,.086,.014)
  // Exposed driveshafts, double wishbones, long-travel coilovers and rear engine bay.
  box(brake,[s*.463,.012,-1.736],.269,.107,.058,0,.021)
  bar(steel,[s*.424,-.135,-1.56],[s*.424,-.124,-1.902],.077)
  bar(dark,[s*.424,-.124,-1.9],[s*.424,-.122,-1.908],.06)
  box(black,[s*.335,.256,-.313],.494,.84,.2,-.154,.08)
  box(dark,[s*.335,.043,-.13],.467,.36,.487,0,.066)
  box(orange,[s*.335,.654,-.39],.294,.216,.145,0,.039)
  bar(red,[s*.447,.514,-.24],[s*.447,.042,.042],.038)
  bar(red,[s*.22,.514,-.24],[s*.22,.042,.042],.038)
}
for (const [y,z,w] of [[-.23,1.91,.55],[0,1.914,.43],[.98,.39,.64],[.98,-.63,.64],[.28,-.82,.64],[-.25,-1.82,.57],[.05,-1.68,.55]]) bar(black,[-w,y,z],[w,y,z],.045)
box(black,[0,-.106,-1.56],1.09,.406,.312,0,.048)
for (let i=-3;i<=3;i++) box(steel,[0,-.11+i*.036,-1.722],.611,.012,.023)
bar(black,[-.23,.47,-1.17],[-.23,.164,-1.8],.038)
bar(black,[.23,.47,-1.17],[.23,.164,-1.8],.038)
bar(black,[.57,.12,-1.23],[.61,1.44,-1.42],.009)
bar(orange,[.61,1.405,-1.414],[.61,1.48,-1.426],.017)
// Helmeted driver.
add(dark,new SphereGeometry(.25,16,12).scale(.91,1.35,.74),[-.33,.214,-.073])
for (const s of [-1,1]) {
  bar(dark,[-.33+s*.168,.36,-.043],[-.33+s*.17,.222,.18],.076)
  bar(orange,[-.33+s*.17,.222,.18],[-.33+s*.132,.34,.37],.063)
  bar(red,[-.33+s*.13,.443,-.01],[-.33+s*.095,.21,.11],.033)
}
ring(dark,[-.33,.327,.38],.15,.022)
add(white,new SphereGeometry(.2,24,16).scale(.92,1.03,1.1),[-.33,.639,-.075])
add(black,new SphereGeometry(.197,24,10,0,PI,.99,1.02).scale(.965,1,1.165),[-.33,.639,-.07])
add(blue,new SphereGeometry(.198,24,10,0,PI,1.07,.82).scale(.965,1,1.17),[-.33,.639,-.07])
box(orange,[-.33,.742,.095],.323,.033,.189,0,.012)
// Roof skin and LED bar.
box(orange,[0,1.03,-.127],1.421,.077,1.197,.026,.035)
box(black,[0,1.122,.347],1.172,.144,.178,0,.03)
for(let i=-6;i<=6;i++) box(lamp,[i*.084,1.123,.44],.067,.075,.018,0,.006)
car.add(finish('Chassis'))
// Author each strut and wishbone in its own pivot frame for suspension travel.
for (const [i,z] of [-1.4,1.4].entries()) for (const [j,s] of [-1,1].entries()) {
  const n = 2*i+j
  const anchor = [s*.54,.237,z*.865], tip = [s*.832,-.51,z]
  const axis = vec(tip).sub(vec(anchor))
  shock([0,0,0],[0,axis.length(),0])
  const spring = finish('Strut'+n)
  spring.position.set(...anchor); spring.quaternion.setFromUnitVectors(up,axis.normalize())
  car.add(spring)
  for (const y of [-.09,.12]) for (const dz of [-.29,.29])
    bar(black,[0,y,dz],[s*.59,y-.195,0],.034)
  bar(steel,[0,0,0],[.62*s,-.185,0],.03)
  const arm = finish('Arm'+n)
  arm.position.set(.32*s,-.38,z)
  car.add(arm)
}
const glb = await new GLTFExporter().parseAsync(car,{binary:true})
mkdirSync('public/assets/models',{recursive:true})
writeFileSync('public/assets/models/buggy.glb',new Uint8Array(glb))
console.log('buggy.glb', glb.byteLength, 'bytes')
