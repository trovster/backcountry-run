export type Control = 'left' | 'right' | 'throttle' | 'brake' | 'handbrake' | 'reset' | 'pause' | 'mute'
const KEYS: Record<string, Control> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'throttle', KeyW: 'throttle', ArrowDown: 'brake', KeyS: 'brake',
  Space: 'handbrake', KeyR: 'reset', KeyP: 'pause', Escape: 'pause', KeyM: 'mute',
}

export function tiltSteer(beta: number, gamma: number, angle = 0) {
  const r = Math.PI / 180
  const gx = Math.cos(beta * r) * Math.sin(gamma * r), gy = -Math.sin(beta * r)
  const a = angle * r, right = gx * Math.cos(a) - gy * Math.sin(a), up = gx * Math.sin(a) + gy * Math.cos(a)
  const deg = Math.atan2(right, -up) / r
  return Math.sign(deg) * Math.min(1, Math.max(0, (Math.abs(deg) - 3) / 22))
}

/** Keys and pointers are separate sources, so releasing one finger never releases another. */
export class Input {
  private held = new Map<Control, Set<string>>()
  private actions = new Set<Control>()
  private controller?: AbortController
  private tiltTarget = 0
  private tiltRequest = 0
  tilt = false
  steer = 0

  constructor(listen = true) {
    if (!listen) return
    const controller = this.controller = new AbortController(), options = { signal: controller.signal }
    window.addEventListener('deviceorientation', e => {
      if (this.tilt && e.beta !== null && e.gamma !== null) {
        const angle = screen.orientation?.angle ?? Number((window as { orientation?: number }).orientation ?? 0)
        this.tiltTarget = tiltSteer(e.beta, e.gamma, angle)
      }
    }, options)
    window.addEventListener('keydown', e => {
      const c = KEYS[e.code]
      if (!c || (e.target instanceof HTMLElement && (
        (c !== 'pause' && /INPUT|TEXTAREA/.test(e.target.tagName)) ||
        (e.code === 'Space' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))
      ))) return
      e.preventDefault()
      if (!e.repeat) this.press(c, 'key:' + e.code)
    }, options)
    window.addEventListener('keyup', e => {
      const c = KEYS[e.code]
      if (c) { e.preventDefault(); this.release(c, 'key:' + e.code) }
    }, options)
    addEventListener('blur', () => this.clear(), options)
    document.addEventListener('visibilitychange', () => document.hidden && this.clear(), options)
  }

  bind(el: HTMLElement, control: Control) {
    el.style.touchAction = 'none'
    const up = (e: PointerEvent) => {
      this.release(control, 'ptr:' + e.pointerId)
      el.classList.toggle('pressed', this.isHeld(control))
    }
    el.addEventListener('pointerdown', e => {
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      this.press(control, 'ptr:' + e.pointerId)
      el.classList.add('pressed')
    })
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('lostpointercapture', up)
    el.addEventListener('contextmenu', e => e.preventDefault())
  }
  press(c: Control, source: string) {
    if (!this.isHeld(c)) this.actions.add(c)
    let set = this.held.get(c)
    if (!set) this.held.set(c, set = new Set())
    set.add(source)
  }
  release(c: Control, source: string) { this.held.get(c)?.delete(source) }
  isHeld(c: Control) { return (this.held.get(c)?.size ?? 0) > 0 }
  consume(c: Control) { const pressed = this.actions.has(c); this.actions.delete(c); return pressed }
  clear() {
    this.held.clear(); this.actions.clear(); this.steer = this.tiltTarget = 0
    if (typeof document !== 'undefined') document.querySelectorAll('.pressed').forEach(el => el.classList.remove('pressed'))
  }
  get throttle() { return this.isHeld('throttle') ? 1 : 0 }
  get brake() { return this.isHeld('brake') ? 1 : 0 }
  get handbrake() { return this.isHeld('handbrake') ? 1 : 0 }

  /** Call directly from a gesture, including the permission request on iOS. */
  async setTilt(on: boolean): Promise<boolean | null> {
    const req = ++this.tiltRequest
    this.tilt = false; this.tiltTarget = 0
    const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined
    if (!on || !D) return false
    const allowed = !D.requestPermission || await D.requestPermission().catch(() => 'denied') === 'granted'
    const ok = allowed && await new Promise<boolean>(resolve => {
      const done = (result: boolean) => { clearTimeout(timer); removeEventListener('deviceorientation', read); resolve(result) }
      const read = (event: DeviceOrientationEvent) => { if (event.beta !== null && event.gamma !== null) done(true) }
      const timer = setTimeout(() => done(false), 1500)
      addEventListener('deviceorientation', read)
    })
    if (req !== this.tiltRequest) return null
    this.tilt = ok
    return ok
  }
  update(dt: number) {
    const target = (this.isHeld('right') ? 1 : 0) - (this.isHeld('left') ? 1 : 0)
    if (this.tilt && target === 0) { this.steer += (this.tiltTarget - this.steer) * (1 - Math.exp(-12 * dt)); return }
    const rate = target === 0 || Math.sign(target) !== Math.sign(this.steer) ? 7 : 3.5
    this.steer += Math.sign(target - this.steer) * Math.min(Math.abs(target - this.steer), rate * dt)
  }
  dispose() { this.controller?.abort(); this.clear() }
}
