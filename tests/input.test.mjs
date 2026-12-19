import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'
const { server, result: [{ Input, tiltSteer }] } = await modules(['game/Input'])
after(() => server.close())
class Button extends EventTarget {
  style = {}; classes = new Set(); captured = new Set()
  classList = { add: c => this.classes.add(c), toggle: (c, on) => on ? this.classes.add(c) : this.classes.delete(c) }
  setPointerCapture(id) { this.captured.add(id) }
  pointer(type, pointerId) { const event = new Event(type, { cancelable: true }); event.pointerId = pointerId; this.dispatchEvent(event) }
}
test('pointer-bound buttons support simultaneous fingers and independent release', () => {
  const input = new Input(false), left = new Button(), gas = new Button(), brake = new Button()
  input.bind(left, 'left'); input.bind(gas, 'throttle'); input.bind(brake, 'handbrake')
  left.pointer('pointerdown', 11); gas.pointer('pointerdown', 12); brake.pointer('pointerdown', 13)
  assert(input.isHeld('left')); assert.equal(input.throttle, 1); assert.equal(input.handbrake, 1)
  gas.pointer('pointerup', 12)
  assert.equal(input.throttle, 0); assert(input.isHeld('left')); assert.equal(input.handbrake, 1)
  left.pointer('pointercancel', 11); brake.pointer('lostpointercapture', 13)
  assert(!input.isHeld('left')); assert.equal(input.handbrake, 0)
})
test('keys and two pointers sharing one control do not release one another', () => {
  const input = new Input(false)
  input.press('throttle', 'key:KeyW'); input.press('throttle', 'ptr:1'); input.press('throttle', 'ptr:2')
  input.release('throttle', 'ptr:1'); input.release('throttle', 'key:KeyW'); assert.equal(input.throttle, 1)
  input.clear(); assert.equal(input.throttle, 0)
})
test('tilt has a dead zone, reaches full lock and follows screen rotation', () => {
  assert.equal(tiltSteer(60, 0), 0); assert.equal(tiltSteer(60, 1), 0)
  assert(tiltSteer(30, 40) > 0.9)
  assert(Math.abs(tiltSteer(0, -35, 90)) < 0.01)
})
