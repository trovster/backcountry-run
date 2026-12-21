import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3 } from 'three'
import { modules } from './harness.mjs'

const { server, result: [{ World }, { generateTrack, HALF_WIDTH }, { Race }, { Vehicle }, { Surface }, { formatTime }, { Input }] } =
  await modules(['world/World','race/Track','race/Race','game/Vehicle','world/Roads','race/Map','game/Input'])
after(() => server.close())
const valley = World.generate(), track = generateTrack(valley, 52), world = track.buildWorld(valley)
const dt = 1/120, idle = { steer: 0, throttle: 0, brake: 0, handbrake: 0 }
const create = (laps=2,difficulty='Medium') => new Race(track,world,{laps,difficulty},new Vehicle())

test('the shipped GLB has a chassis, livery, lamps and four independent suspension assemblies', async () => {
  const file = await readFile(new URL('../public/assets/models/buggy.glb',import.meta.url))
  const { scene } = await new GLTFLoader().parseAsync(file.buffer.slice(file.byteOffset,file.byteOffset+file.length),'')
  assert(scene.getObjectByName('Chassis'))
  for (const part of ['Wheel','Arm','Strut']) for(let i=0;i<4;i++) assert(scene.getObjectByName(part+i))
  const materials = new Set()
  scene.traverse(o=>{if(o.isMesh) materials.add(o.material.name)})
  for(const m of ['Livery','Headlights','Brakes']) assert(materials.has(m))
})

test('random circuits vary, close smoothly, stay dry and pass through drivable terrain', () => {
  assert.deepEqual(generateTrack(valley,52).points,track.points)
  for(let i=0;i<24;i++) {
    const t = generateTrack(valley,i)
    assert.notEqual(t.length,track.length)
    assert(t.length>600 && t.length<2000)
    assert.deepEqual(t.at(0),t.at(t.length))
    assert(Math.hypot(t.at(-.1).x-t.at(.1).x,t.at(-.1).z-t.at(.1).z)<.21)
    for(const p of t.points) {
      assert(Math.abs(p.x)<1700 && Math.abs(p.z)<1700)
      assert.equal(valley.waterDepthAt(p.x,p.z),0)
      assert(valley.normalAt(p.x,p.z).y>.9)
    }
  }
})

test('race grading and obstacle removal leave the original free-roam valley untouched', () => {
  assert.equal(valley.roads.length,3)
  assert.equal(world.roads.length,4)
  assert.notEqual(world.data.heights,valley.data.heights)
  for(const p of track.points) {
    assert.equal(world.surfaceAt(p.x,p.z),Surface.Dirt)
    assert.notEqual(valley.surfaceAt(p.x,p.z),Surface.Dirt)
    assert(Math.abs(world.heightAt(p.x,p.z)-p.y)<.08)
    assert.equal(world.wallsNear(p.x,p.z,HALF_WIDTH).length,0)
    assert.equal(world.obstaclesNear(p.x,p.z,HALF_WIDTH).length,0)
  }
})

test('all six cars are held on the grid during the countdown and drive away on green', () => {
  const race = create(), grid = race.racers.map(r=>r.car.position.clone())
  assert.equal(grid.length,6)
  assert.equal(race.position,6)
  const throttle = {...idle,throttle:1}
  for(let i=0;i<360;i++) race.step(dt,throttle)
  assert.equal(race.time,0)
  assert.deepEqual(race.racers.map(r=>r.car.position),grid)
  for(let i=0;i<300;i++) race.step(dt,throttle)
  assert(race.racers.every(r=>r.car.speed>5 && r.distance>0))
  assert.equal(race.lap,1)
  assert.deepEqual(race.player.times,[])
})

test('cutting the course gains nothing, reset rejoins the right section and reversing loses distance', () => {
  const r = create()
  r.countdown = 0
  const before = r.player.distance
  const p = track.at(track.length*.6)
  r.player.car.reset(new Vector3(p.x,p.y+1,p.z),p.yaw)
  r.step(dt,idle)
  assert(r.player.offTrack)
  assert.equal(r.player.distance,before)
  r.recover()
  assert(!r.player.offTrack)
  r.player.car.velocity.copy(r.player.car.forward).multiplyScalar(-6)
  for (let i=0;i<90;i++) r.step(dt,idle)
  assert(r.player.distance<before-2)
  assert.equal(r.lap,1)
})

test('only completed circuits count for 2, 3 and 5 laps, with final place and clock frozen', () => {
  for(const laps of [2,3,5]) {
    const race = create(laps)
    race.countdown = 0
    // Follow the centreline through every sample. The first crossing starts lap one.
    for(let d=-19;d<track.length*laps+3;d+=2) {
      const p = track.at(d)
      race.player.car.reset(new Vector3(p.x,p.y+1,p.z),p.yaw)
      race.step(dt,idle)
      if(d>10 && d<track.length*laps-1) {
        assert.equal(race.lap,Math.floor(d/track.length)+1)
        assert.equal(race.player.finish,0)
      }
    }
    assert.equal(race.player.times.length,laps)
    assert.equal(race.position,1)
    assert(race.player.finish>0)
    race.step(dt,idle)
    assert.equal(race.time,race.player.finish)
  }
  assert.equal(formatTime(59.999),'1:00.00')
})

test('all five opponents can finish under their own power and harder settings improve their times', () => {
  const times = []
  for(const difficulty of ['Easy','Medium','Hard']) {
    const race = create(2,difficulty)
    // Park off the racing line while the opponents run both laps at simulation speed.
    race.player.car.reset(valley.resetPoint(0,0),0)
    for(let i=0;i<120*240 && race.racers.some((r,j)=>j && !r.finish);i++) race.step(dt,idle)
    assert.equal(race.position,6)
    assert(race.racers.slice(1).every(r=>r.times.length===2 && r.finish>0))
    times.push(race.racers[1].finish)
  }
  assert(times[0]>times[1] && times[1]>times[2],String(times))
})

test('a player can finish a two-lap race using digital driving controls without a reset', () => {
  const race = create(), car = race.player.car, input = new Input(false)
  const hold = (control, down) => down ? input.press(control,'keyboard') : input.release(control,'keyboard')
  for(let tick = 0; tick < 120*180 && !race.player.finish; tick++) {
    // Follow the line conservatively using only the steering and pedals available to a player.
    if (tick % 6 === 0) {
      const p = track.at(race.player.distance + 7 + car.speed*.5)
      const f = car.forward, dx = p.x-car.position.x, dz = p.z-car.position.z
      const err = Math.atan2(f.z*dx-f.x*dz,f.x*dx+f.z*dz) - car.angularVelocity.y*.08
      hold('throttle', car.speed < 17)
      hold('brake', car.speed > 19)
      hold('left', err < -.035)
      hold('right', err > .035)
    }
    input.update(dt)
    race.step(dt,input)
    assert(!race.player.offTrack)
  }
  assert(race.player.finish > 0)
  assert.equal(race.player.times.length,2)
  assert.equal(race.position,1 + race.racers.slice(1).filter(r=>r.finish && r.finish<race.player.finish).length)
})
