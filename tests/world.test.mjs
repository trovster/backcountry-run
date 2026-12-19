import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { NullEngine, Scene, Vector3, VertexBuffer } from '@babylonjs/core'
import { modules } from './harness.mjs'
const { server, result: [{ World }, { buildTerrain, terrainData, terrainMaterial }, { placements }, { Vehicle }, { KICKERS }, { CHUNK_SIZE }, { PLACEMENT_CHUNK }, { localPoint }, { roadSample }] } = await modules(['world/World', 'world/ChunkMesh', 'world/Props', 'game/Vehicle', 'world/Terrain', 'world/ChunkMesh', 'world/Placements', 'world/Features', 'world/Roads'])
after(() => server.close())
const before = performance.now(), world = World.generate(1847)
console.log(`World generation: ${Math.round(performance.now() - before)} ms`)
const idle = { steer: 0, throttle: 0, brake: 0, handbrake: 0 }

test('same seed produces identical world data and another seed changes the hills', () => {
  const other = World.generate(1847), changed = World.generate(19)
  assert.deepEqual(world.data.heights, other.data.heights)
  assert.deepEqual(world.data.surfaces, other.data.surfaces)
  assert.notEqual(world.heightAt(510, -470), changed.heightAt(510, -470))
})
test('spawn is a dry flat clearing; mountain ring is high and steep', () => {
  for (const x of [-12, 0, 12]) for (const z of [-12, 0, 12]) {
    assert.equal(world.heightAt(x, z), 12); assert(world.normalAt(x, z).y > 0.999)
    assert.equal(world.waterDepthAt(x, z), 0)
  }
  for (const [x, z] of [[1900, 0], [-1900, 0], [0, 1900], [0, -1900]]) {
    assert(world.heightAt(x, z) > 130); assert(world.normalAt(x - Math.sign(x) * 40, z - Math.sign(z) * 40).y < 0.75)
  }
})
test('terrain mesh heights and normals match the collision grid, including seams', () => {
  const engine = new NullEngine(), scene = new Scene(engine)
  try {
    const mesh = buildTerrain(scene, world, 0, 0, terrainMaterial(scene)), positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    for (let i = 0; i < 33 * 33 * 3; i += 3) assert(Math.abs(positions[i + 1] - world.heightAt(positions[i], positions[i + 2])) < 0.00001)
    const a = terrainData(world, 0, 0), b = terrainData(world, 1, 0)
    for (let z = 0; z < 33; z++) {
      assert.deepEqual(a.positions.slice((z * 33 + 32) * 3, (z * 33 + 33) * 3), b.positions.slice(z * 33 * 3, (z * 33 + 1) * 3))
      assert.deepEqual(a.normals.slice((z * 33 + 32) * 3, (z * 33 + 33) * 3), b.normals.slice(z * 33 * 3, (z * 33 + 1) * 3))
    }
  } finally { engine.dispose() }
})
test('river beds remain below their monotonically downhill water profiles', () => {
  for (const river of world.rivers) for (let i = 1; i < river.points.length; i++) {
    const a = river.points[i - 1], b = river.points[i]
    assert(b.waterY <= a.waterY)
    for (let j = 0; j <= 20; j++) {
      const t = j / 20, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, waterY = a.waterY + (b.waterY - a.waterY) * t
      assert(world.heightAt(x, z) < waterY, `${river.name} at ${x},${z}: ${world.heightAt(x, z)} >= ${waterY}`)
    }
  }
})
test('bridge has a deck and a separate river bed beneath', () => {
  const b = world.features.find(f => f.kind === 'bridge')
  assert.equal(world.groundAt(b.x, b.z, b.y + 1).height, b.y)
  assert.equal(world.groundAt(b.x, b.z, b.y - 2).height, world.heightAt(b.x, b.z))
  assert(world.heightAt(b.x, b.z) < b.y - 2)
})
test('tunnel has a floor below the ridge and continuous portal approaches', () => {
  const f = world.features.find(f => f.kind === 'tunnel')
  assert.equal(world.groundAt(f.x, f.z, f.y + 1).height, f.y)
  assert(world.groundAt(f.x, f.z, f.y + 25).height > f.y + 8)
  for (const side of [-1, 1]) {
    let last = null
    for (let i = -20; i <= 20; i++) {
      const z = f.z + side * f.halfLength + i * 0.22, h = world.groundAt(f.x, z, f.y + 1).height
      if (last !== null) assert(Math.abs(h - last) < 0.3, `${h} versus ${last}`)
      last = h
    }
  }
})
test('driving through the tunnel both ways at 15 and 45 m/s stays upright, and on the ground at the mouths and inside', () => {
  const f = world.features.find(f => f.kind === 'tunnel')
  for (const dir of [1, -1]) for (const speed of [15, 45]) {
    const v = new Vehicle(), z0 = f.z - dir * 110
    v.reset(new Vector3(f.x, world.heightAt(f.x, z0) + 1.1, z0), dir > 0 ? 0 : Math.PI)
    for (let i = 0; i < 120; i++) v.step(1 / 120, { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, world)
    v.velocity.copyFrom(v.forward.scale(speed))
    let air = 0
    for (let i = 0; i < 1800 && (v.position.z - f.z) * dir < 110; i++) {
      v.step(1 / 120, { steer: 0, throttle: 0.6, brake: 0, handbrake: 0 }, world)
      if (!v.grounded && Math.abs(v.position.z - f.z) < f.halfLength + 10) air += 1 / 120 // the climb to the north cutting can hop at 45 m/s
      assert(v.up.y > 0.95, `dir ${dir} at ${speed} m/s tipped to ${v.up.y} at z ${v.position.z}`)
    }
    assert((v.position.z - f.z) * dir >= 110, `dir ${dir} at ${speed} m/s stopped at z ${v.position.z}`)
    assert(air < 0.05, `dir ${dir} at ${speed} m/s flew ${air} s at the tunnel`)
  }
})
test('the map boundary removes into-wall velocity', () => {
  const p = new Vector3(2100, 10, 0), v = new Vector3(60, 0, 3)
  world.constrain(p, v); assert(p.x < 1980); assert.equal(v.x, 0); assert.equal(v.z, 3)
})
test('a 25 m/s run over the meadow kicker launches and lands safely', () => {
  const k = KICKERS[0], v = new Vehicle()
  v.reset(new Vector3(k.x, world.heightAt(k.x, k.z - k.length / 2 - 20) + 1, k.z - k.length / 2 - 20), 0)
  v.velocity.z = 25
  let longest = 0, airborne = 0, landed = false, wasAirborne = false
  for (let i = 0; i < 700; i++) {
    v.step(1 / 120, idle, world)
    if (!v.grounded) { airborne += 1 / 120; longest = Math.max(longest, airborne) }
    else { if (wasAirborne && airborne > 0.3) landed = true; airborne = 0 }
    wasAirborne = !v.grounded
    assert(v.position.y - 0.34 > world.groundAt(v.position.x, v.position.z, v.position.y).height - 0.1)
  }
  assert(longest > 0.3, String(longest)); assert(landed)
})
test('scenery placements repeat exactly on revisiting a chunk and avoid roads and water', () => {
  const a = placements(world, 1, 0); placements(world, -5, 8)
  assert.deepEqual(a, placements(world, 1, 0))
  assert(a.length > 0)
  for (const p of a) { assert([0, 2].includes(world.surfaceAt(p.x, p.z))); assert(world.normalAt(p.x, p.z).y > 0.84) }
})
test('no scenery on a kicker run-up or landing', () => {
  for (const k of KICKERS) {
    const x0 = Math.floor((k.x - k.width) / PLACEMENT_CHUNK), x1 = Math.floor((k.x + k.width) / PLACEMENT_CHUNK)
    const z0 = Math.floor((k.z - k.length / 2 - 60) / PLACEMENT_CHUNK), z1 = Math.floor((k.z + k.length / 2 + 120) / PLACEMENT_CHUNK)
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) for (const p of placements(world, cx, cz)) {
      assert(!(Math.abs(p.x - k.x) < k.width && p.z > k.z - k.length / 2 - 60 && p.z < k.z + k.length / 2 + 120), `prop at ${p.x}, ${p.z}`)
    }
  }
})
test('trees and rocks are solid colliders, scrub is passable, and the lookup matches the placements', () => {
  assert.equal(PLACEMENT_CHUNK, CHUNK_SIZE)
  const all = placements(world, 1, 0), solid = all.filter(p => p.kind < 4), scrub = all.filter(p => p.kind === 4)
  assert(solid.length > 0 && scrub.length > 0)
  for (const p of solid) assert(world.obstaclesNear(p.x, p.z, 0.1).some(c => c.x === p.x && c.z === p.z && c.r > 0.1), `kind ${p.kind}`)
  for (const p of scrub) assert(!world.obstaclesNear(p.x, p.z, 0.1).some(c => c.x === p.x && c.z === p.z))
  assert(world.obstaclesNear(0, 0, 10).length === 0)
})
test('crossing the Willow River at 15 and 20 m/s slows the buggy and keeps it upright', () => {
  const river = world.rivers[0], n = river.points.length - 1
  for (const along of [0.25, 0.5]) for (const speed of [15, 20]) {
    const i = Math.floor(along * n), a = river.points[i], b = river.points[i + 1], t = along * n - i
    const cx = a.x + (b.x - a.x) * t, cz = a.z + (b.z - a.z) * t, angle = Math.atan2(b.z - a.z, b.x - a.x)
    const dx = -Math.sin(angle), dz = Math.cos(angle), v = new Vehicle()
    v.reset(new Vector3(cx - dx * 28, world.heightAt(cx - dx * 28, cz - dz * 28) + 1.2, cz - dz * 28), Math.atan2(dx, dz))
    for (let k = 0; k < 120; k++) v.step(1 / 120, idle, world)
    v.velocity.set(dx * speed, 0, dz * speed)
    let upright = 1, slowest = speed
    for (let k = 0; k < 960; k++) {
      v.step(1 / 120, { ...idle, throttle: 0.7 }, world)
      upright = Math.min(upright, v.up.y); if (v.wheels.some(w => w.water > 0.1)) slowest = Math.min(slowest, v.speed)
    }
    assert(upright > 0.6, `${along} at ${speed}: up.y ${upright}`); assert(slowest < speed * 0.6, `slowest ${slowest}`)
  }
})
test('bridge and tunnel sit on the road: same axis, deck height equals road height at both ends', () => {
  for (const f of world.features) {
    for (const p of world.roads[0].points) {
      const l = localPoint(f, p.x, p.z)
      if (Math.abs(l.along) <= f.halfLength + 0.01 && Math.abs(l.across) < 30) { assert(Math.abs(l.across) < 0.01, `${f.name} across ${l.across}`); assert(Math.abs(p.y - f.y) < 0.01) }
    }
    for (const end of [-1, 1]) for (const out of [0, 2]) {
      const along = end * (f.halfLength + out), x = f.x + Math.sin(f.yaw) * along, z = f.z + Math.cos(f.yaw) * along
      const road = roadSample(world.roads[0], x, z)
      assert(road.distance < 0.15, `${f.name}: road ${road.distance} m off the axis`)
      assert(Math.abs(world.groundAt(x, z, f.y + 1).height - road.y) < 0.05, `${f.name} end ${end}: ground ${world.groundAt(x, z, f.y + 1).height} road ${road.y}`)
    }
  }
})
test('driving the road across the bridge has no vertical jolt and touches no rail', () => {
  const bridge = world.features[0], pts = world.roads[0].points
  for (const dir of [1, -1]) {
    const line = dir > 0 ? pts : [...pts].reverse()
    let i = line.findIndex(p => Math.abs(p.x) < 70 && Math.abs(p.z - bridge.z + dir * (bridge.halfLength + 60)) < 3)
    const p = line[i], q = line[i + 1], yaw = Math.atan2(q.x - p.x, q.z - p.z), v = new Vehicle()
    v.reset(new Vector3(p.x, world.groundAt(p.x, p.z, p.y + 2).height + 1.1, p.z), yaw)
    for (let k = 0; k < 120; k++) v.step(1 / 120, idle, world)
    v.velocity.set(Math.sin(yaw) * 18, 0, Math.cos(yaw) * 18)
    let jolt = 0, wall = 0, last = v.position.y, crossed = false
    for (let k = 0; k < 120 * 12; k++) {
      while (i < line.length - 2 && Math.hypot(line[i].x - v.position.x, line[i].z - v.position.z) < 10) i++
      const want = Math.atan2(line[i].x - v.position.x, line[i].z - v.position.z), have = Math.atan2(v.forward.x, v.forward.z)
      const d = Math.atan2(Math.sin(want - have), Math.cos(want - have))
      v.step(1 / 120, { ...idle, throttle: v.speed < 18 ? 1 : 0.1, steer: Math.max(-1, Math.min(1, d * 2)) }, world)
      if (Math.abs(localPoint(bridge, v.position.x, v.position.z).along) < bridge.halfLength) { crossed = true; jolt = Math.max(jolt, Math.abs(v.position.y - last)); wall = Math.max(wall, v.events.wall) }
      last = v.position.y
    }
    assert(crossed); assert(jolt < 0.3, `direction ${dir}: jolt ${jolt}`); assert.equal(wall, 0)
  }
})
test('the buggy cannot pass through a bridge rail or a roadside fence at 20 m/s, from either side', () => {
  const bridge = world.features[0]
  // Flat ground at deck height with the real rails, so every approach is on the deck level.
  const deck = { groundAt: () => ({ height: bridge.y, normal: new Vector3(0, 1, 0), surface: 5 }), waterDepthAt: () => 0, constrain: () => 0, wallsNear: (x, z, r, out) => world.wallsNear(x, z, r, out) }
  for (const side of [-1, 1]) for (const angle of [0.3, 0.7, 1.4]) {
    const v = new Vehicle(), across = side * (bridge.halfWidth - 0.12), start = across - side * 4
    v.reset(new Vector3(bridge.x + start, bridge.y + 1.1, bridge.z), side > 0 ? Math.PI / 2 - angle : -Math.PI / 2 + angle)
    for (let k = 0; k < 60; k++) v.step(1 / 120, idle, deck)
    v.velocity.set(Math.sin(v.rotation.toEulerAngles().y) * 20, 0, Math.cos(v.rotation.toEulerAngles().y) * 20)
    let farthest = 0, hit = 0
    for (let k = 0; k < 240; k++) { v.step(1 / 120, idle, deck); farthest = Math.max(farthest, side * (v.position.x - bridge.x)); hit = Math.max(hit, v.events.wall) }
    assert(hit > 3, `side ${side} angle ${angle}: no impact`); assert(farthest < bridge.halfWidth, `side ${side} angle ${angle}: reached ${farthest}`)
  }
  // The same from outside the rail, driving in.
  for (const side of [-1, 1]) {
    const v = new Vehicle(); v.reset(new Vector3(bridge.x + side * 8, bridge.y + 1.1, bridge.z), -side * Math.PI / 2 + side * 0.3)
    for (let k = 0; k < 60; k++) v.step(1 / 120, idle, deck)
    const yaw = v.rotation.toEulerAngles().y; v.velocity.set(Math.sin(yaw) * 20, 0, Math.cos(yaw) * 20)
    let nearest = Infinity
    for (let k = 0; k < 240; k++) { v.step(1 / 120, idle, deck); nearest = Math.min(nearest, side * (v.position.x - bridge.x)) }
    assert(nearest > bridge.halfWidth - 0.1, `from outside, side ${side}: reached ${nearest}`)
  }
  // Fence: west run at x = -7 (z 100..), east run at x = 7 (z 190..): both directions.
  for (const [fx, z, dir] of [[-7, 200, 1], [-7, 200, -1], [7, 230, 1], [7, 230, -1]]) {
    const v = new Vehicle(); v.reset(new Vector3(fx - dir * 5, world.heightAt(fx - dir * 5, z) + 1.1, z), Math.PI / 2 * dir - dir * 0.25)
    for (let k = 0; k < 120; k++) v.step(1 / 120, idle, world)
    const yaw = v.rotation.toEulerAngles().y; v.velocity.set(Math.sin(yaw) * 20, 0, Math.cos(yaw) * 20)
    let hit = 0, past = -Infinity
    for (let k = 0; k < 240; k++) { v.step(1 / 120, idle, world); hit = Math.max(hit, v.events.wall); past = Math.max(past, dir * (v.position.x - fx)) }
    assert(hit > 3, `fence ${fx} dir ${dir}: no impact`); assert(past < 0, `fence ${fx} dir ${dir}: passed by ${past}`)
  }
  // Gaps stay drivable: nothing solid at the opening between the two fence runs.
  assert.equal(world.wallsNear(-7, 70, 3).length, 0)
})
