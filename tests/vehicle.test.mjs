import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js'
import { modules } from './harness.mjs'
const { server, result: [{ Vehicle }, { Surface }] } = await modules(['game/Vehicle', 'world/Roads'])
after(() => server.close())
const idle = { steer: 0, throttle: 0, brake: 0, handbrake: 0 }
function flat(surface = Surface.Tarmac, water = 0) {
  return {
    groundAt: () => ({ height: 0, normal: new Vector3(0, 1, 0), surface }),
    waterDepthAt: () => water, constrain: () => 0,
  }
}
/** Flat ground with solid cylinders (x, z, r) and, optionally, a ford: water of `depth` between z = 20 and z = 60. */
function scene(colliders = [], depth = 0) {
  return {
    ...flat(Surface.Grass), waterDepthAt: (x, z) => z > 20 && z < 60 ? depth : 0,
    obstaclesNear: (x, z, reach, out = []) => { out.length = 0; for (const c of colliders) if (Math.hypot(c.x - x, c.z - z) < reach + c.r) out.push(c); return out },
  }
}
function car() { const v = new Vehicle(); v.reset(new Vector3(0, 1.2, 0), 0); return v }
function run(v, seconds, input = idle, world = flat()) { for (let i = 0; i < seconds * 120; i++) v.step(1 / 120, input, world) }

test('suspension settles at rest, upright and without sinking', () => {
  const v = car(); run(v, 6)
  assert(v.position.y > 0.85 && v.position.y < 1.1, String(v.position.y))
  assert(Math.abs(v.velocity.y) < 0.02)
  assert(v.up.y > 0.999); assert.equal(v.grounded, 4)
})
test('accelerates near 65 m/s, then service brakes stop it', () => {
  const v = car(); run(v, 40, { ...idle, throttle: 1 })
  assert(v.speed > 58 && v.speed < 70, String(v.speed))
  for (let i = 0; i < 1200 && v.speed > 0.3; i++) v.step(1 / 120, { ...idle, brake: 1 }, flat())
  assert(v.speed < 0.3, String(v.speed))
})
test('steering produces a turn while the body stays upright', () => {
  const v = car(); run(v, 3, { ...idle, throttle: 1 }); run(v, 2, { ...idle, throttle: 0.3, steer: 0.4 })
  assert(v.position.x > 3, String(v.position.x)); assert(v.forward.x > 0.1); assert(v.up.y > 0.7)
})
test('mud has less traction and more drag than grass', () => {
  const grass = car(), mud = car()
  run(grass, 9, { ...idle, throttle: 1 }, flat(Surface.Grass)); run(mud, 9, { ...idle, throttle: 1 }, flat(Surface.Mud))
  assert(mud.speed < grass.speed * 0.7, `${mud.speed} / ${grass.speed}`)
  const a = car(), b = car(); a.velocity.x = b.velocity.x = 8
  run(a, 0.5, idle, flat(Surface.Grass)); run(b, 0.5, idle, flat(Surface.Mud))
  assert(Math.abs(b.velocity.x) > Math.abs(a.velocity.x))
})
test('half a metre of water slows a moving buggy', () => {
  const dry = car(), wet = car(); run(dry, 2); run(wet, 2)
  dry.velocity.z = wet.velocity.z = 20
  run(dry, 1, idle, flat()); run(wet, 1, idle, flat(Surface.Water, 0.5))
  assert(wet.speed < dry.speed * 0.5, `${wet.speed} / ${dry.speed}`)
})
test('airborne motion is ballistic and reset clears angular and linear motion', () => {
  const v = car(); v.position.y = 40; v.velocity.set(0, 0, 20)
  run(v, 1)
  assert.equal(v.grounded, 0); assert(v.velocity.y < -9 && v.velocity.y > -10)
  v.angularVelocity.x = 4; v.reset(new Vector3(3, 1.2, 8), 0)
  assert.equal(v.velocity.length(), 0); assert.equal(v.angularVelocity.length(), 0); assert(v.up.y === 1)
})

test('in the air, forward pitches the nose down and back pitches it up, to a held angle; no input leaves it level', () => {
  const pitch = (input, seconds = 0.8) => { const v = car(); v.position.y = 80; v.velocity.set(0, 0, 20); run(v, seconds, input); return v.forward.y }
  assert(pitch({ ...idle, throttle: 1 }) < -0.3, 'nose down')
  assert(pitch({ ...idle, brake: 1 }) > 0.3, 'nose up')
  assert(Math.abs(pitch(idle)) < 0.02, 'level')
  const held = pitch({ ...idle, throttle: 1 }, 3)
  assert(held > -0.75 && held < -0.6, `held near 43° nose down, not flipped: ${held}`)
})
test('in the air, right rolls the right side down and left the left side, to a held angle', () => {
  const roll = (steer, seconds = 0.8) => {
    const v = car(); v.position.y = 80; v.velocity.set(0, 0, 20); run(v, seconds, { ...idle, steer })
    return Vector3.Cross(v.up, v.forward).y // the body's right side: below zero when it dips
  }
  assert(roll(1) < -0.25, 'right side down'); assert(roll(-1) > 0.25, 'left side down')
  const held = roll(1, 3)
  assert(held > -0.5 && held < -0.4, `held near 29°, not rolled over: ${held}`)
})
test('a tree stops or deflects the buggy head-on at 20 and 65 m/s, and a glancing blow slides', () => {
  for (const speed of [20, 65]) for (const x of [0, 0.6]) {
    const world = scene([{ x, z: 30, r: 0.3, top: 99 }]), v = car(); run(v, 2, idle, world)
    v.velocity.z = speed
    let front = -Infinity, hit = 0
    for (let i = 0; i < 360; i++) {
      v.step(1 / 120, idle, world); hit = Math.max(hit, v.events.obstacle)
      front = Math.max(front, v.position.z + v.forward.z * 1.8)
    }
    assert(hit > speed * 0.8, `${speed}: impact ${hit}`); assert(front < 30.4, `${speed} m/s: front reached ${front}`)
    assert(v.speed < speed * 0.4, `${speed}: ${v.speed}`); assert(v.up.y > 0.95)
  }
  const world = scene([{ x: 1.25, z: 30, r: 0.3, top: 99 }]), v = car(); run(v, 2, idle, world)
  v.velocity.z = 25; run(v, 2.5, idle, world)
  assert(v.position.z > 40 && v.speed > 12, `glancing: z ${v.position.z}, ${v.speed} m/s`)
})
test('a river ford slows the buggy but never flips it', () => {
  for (const depth of [0.5, 0.8, 1]) for (const speed of [15, 20]) {
    const world = scene([], depth), v = car(); run(v, 2, idle, world)
    v.velocity.z = speed
    let upright = 1, slowest = speed
    for (let i = 0; i < 960; i++) {
      v.step(1 / 120, { ...idle, throttle: 0.7 }, world)
      upright = Math.min(upright, v.up.y); if (v.position.z > 20) slowest = Math.min(slowest, v.speed)
    }
    assert(upright > 0.6, `depth ${depth} at ${speed}: up.y ${upright}`); assert(slowest < speed * 0.6, `depth ${depth}: slowest ${slowest}`)
  }
})
test('heavy steering at speed sheds more speed than coasting straight', () => {
  const straight = car(), turning = car(); run(straight, 2); run(turning, 2)
  straight.velocity.z = turning.velocity.z = 30
  run(straight, 2); run(turning, 2, { ...idle, steer: 1 })
  assert(turning.speed < straight.speed - 3, `${turning.speed} vs ${straight.speed}`)
})
