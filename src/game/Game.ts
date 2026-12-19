import { Engine, Scene } from '@babylonjs/core'
import type { ShadowGenerator } from '@babylonjs/core'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { World } from '../world/World'
import type { WorldData } from '../world/World'
import { Streamer } from '../world/Streamer'
import { createSky } from '../world/Sky'
import { createLook, createShadows, readQuality } from '../world/Look'
import { Buggy } from './Buggy'
import { ChaseCamera } from './ChaseCamera'
import { Hud } from './Hud'
import { Input } from './Input'
import { SkidMarks } from './SkidMarks'
import { Sound, readMuted, saveMuted } from './Sound'
import { TouchControls } from './TouchControls'
import { Vehicle } from './Vehicle'

const STEP = 1 / 120
export class Game {
  readonly engine: Engine
  readonly scene: Scene
  readonly input = new Input()
  readonly vehicle = new Vehicle()
  readonly controls: TouchControls
  world?: World
  streamer?: Streamer
  sound?: Sound
  paused = false
  started = false
  muted = readMuted()
  generationMs = 0
  private buggy?: Buggy
  private skids?: SkidMarks
  private chase: ChaseCamera
  private hud?: Hud
  private worker?: Worker
  private shadow?: ShadowGenerator
  private accumulator = 0
  private last = 0
  private controller = new AbortController()

  constructor(canvas: HTMLCanvasElement, parent: HTMLElement, seed: number, stats = false) {
    this.engine = new Engine(canvas, true, { stencil: true, powerPreference: 'high-performance' }, true)
    const quality = readQuality()
    // Render pixels per CSS pixel by quality (touch devices default to medium), capped at 1920 pixels across for big desktop windows.
    const ratio = Math.min(devicePixelRatio, quality === 'high' ? 1.5 : quality === 'medium' ? 1.25 : 1)
    this.engine.setHardwareScalingLevel(Math.max(1 / ratio, canvas.clientWidth / 1920))
    this.scene = new Scene(this.engine)
    this.scene.skipPointerMovePicking = true
    const sun = createSky(this.scene)
    this.chase = new ChaseCamera(this.scene)
    this.scene.activeCamera = this.chase.camera
    createLook(this.scene, this.chase.camera, quality)
    this.controls = new TouchControls(parent, this.input, {
      start: () => this.start(), pause: () => this.togglePause(), reset: () => this.reset(), mute: () => this.toggleMute(),
    })
    this.controls.setMuted(this.muted)
    // Follow the canvas's own size, not window resize: iOS rotations and the home-screen height fix change it without a usable resize event.
    const sizer = new ResizeObserver(() => this.engine.resize())
    sizer.observe(canvas); this.controller.signal.addEventListener('abort', () => sizer.disconnect())
    addEventListener('blur', () => { if (this.started && !this.paused) this.togglePause() }, { signal: this.controller.signal })
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.started && !this.paused) this.togglePause() }, { signal: this.controller.signal })
    this.engine.runRenderLoop(() => this.frame())
    const startTime = performance.now()
    this.worker = new Worker(new URL('../world/generate.worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = async (event: MessageEvent<{ data?: WorldData; error?: string }>) => {
      if (event.data.error || !event.data.data) { this.controls.error('The valley could not load. Please reload.'); this.worker?.terminate(); return }
      this.world = new World(event.data.data)
      this.worker?.terminate(); this.worker = undefined
      this.generationMs = performance.now() - startTime
      this.controls.loading('Rolling out your buggy…')
      this.streamer = new Streamer(this.scene, this.world)
      this.streamer.update(0, 0, 13)
      this.buggy = new Buggy(this.scene)
      this.skids = new SkidMarks(this.scene)
      this.vehicle.reset(this.world.resetPoint(0, 0), 0)
      for (let i = 0; i < 240; i++) this.vehicle.step(STEP, { steer: 0, throttle: 0, brake: 0, handbrake: 0 }, this.world)
      this.buggy.update(this.vehicle, 1, 0, false)
      this.chase.update(this.vehicle, this.world, 1, 0, true)
      this.hud = new Hud(parent, this.world, stats)
      this.shadow = createShadows(this.scene, sun, quality, this.buggy.shadowCasters, this.streamer, this.vehicle.position)
      await this.scene.whenReadyAsync()
      this.controls.ready()
    }
    this.worker.onerror = () => { this.controls.error('The valley could not load. Please reload.'); this.worker?.terminate() }
    this.worker.postMessage(seed)
    this.scene.onBeforeRenderObservable.add(() => {
      sun.position.copyFrom(this.vehicle.position).addInPlace(sun.direction.scale(-60))
    })
  }
  start() {
    if (!this.world || this.started) return
    try { this.sound = new Sound(this.muted); this.sound.setActive(true) } catch { /* Driving remains available without Web Audio. */ }
    this.started = true; this.chase.beginSweep(this.vehicle, this.world); this.last = performance.now(); this.accumulator = 0
  }
  /** The intro orbit has landed on the chase pose: now the HUD fades in and the buggy takes input. */
  private beginDriving() { this.accumulator = 0; this.input.clear(); this.controls.play() }
  togglePause() {
    if (!this.started) return
    this.paused = !this.paused; this.accumulator = 0; this.input.clear()
    this.sound?.setActive(!this.paused); this.controls.setPaused(this.paused)
  }
  toggleMute() {
    this.muted = !this.muted; saveMuted(this.muted); this.sound?.setMuted(this.muted); this.controls.setMuted(this.muted)
  }
  reset() {
    if (!this.world || !this.started || this.chase.sweeping) return
    this.vehicle.reset(this.world.resetPoint(this.vehicle.position.x, this.vehicle.position.z))
    this.accumulator = 0; this.chase.update(this.vehicle, this.world, 1, 0, true)
  }
  /** Development console helper: coordinates are metres; y defaults to the drivable ground. */
  teleport(x: number, z: number, y?: number, yaw = 0) {
    if (!this.world) return
    const height = y ?? this.world.groundAt(x, z, this.world.heightAt(x, z) + 1).height + 1.05
    this.vehicle.reset(new Vector3(x, height, z), yaw)
    this.streamer?.update(x, z, 13); this.accumulator = 0
    this.chase.update(this.vehicle, this.world, 1, 0, true)
  }
  private frame() {
    const now = performance.now(), dt = Math.min(0.05, this.last ? (now - this.last) / 1000 : 0)
    this.last = now
    if (this.input.consume('mute')) this.toggleMute()
    if (this.input.consume('pause')) this.togglePause()
    if (this.input.consume('reset')) this.reset()
    if (this.world && this.streamer && this.buggy) {
      const active = this.started && !this.paused && !this.chase.sweeping
      if (active) {
        this.accumulator += dt
        while (this.accumulator >= STEP) {
          this.input.update(STEP)
          this.vehicle.step(STEP, this.input, this.world)
          this.sound?.events(this.vehicle.events)
          this.chase.shake(Math.max(this.vehicle.events.landing / 12, this.vehicle.events.wall / 15, this.vehicle.events.obstacle / 12))
          this.accumulator -= STEP
        }
        if (!Number.isFinite(this.vehicle.position.y) || this.vehicle.position.y < -80) this.reset()
      }
      const alpha = active ? this.accumulator / STEP : 1
      this.buggy.update(this.vehicle, alpha, active ? dt : 0, active)
      if (this.skids) {
        this.vehicle.wheels.forEach((w, i) => this.skids!.mark(i, w.point, w.normal, w.surface, active && w.grounded && w.water < 0.05 && w.skid > 0.25))
        this.skids.flush()
      }
      if (this.chase.sweeping) { if (!this.paused && this.chase.sweepStep(dt)) this.beginDriving() }
      else if (this.started) this.chase.update(this.vehicle, this.world, alpha, dt)
      else this.chase.showcase(this.vehicle)
      this.streamer.update(this.vehicle.position.x, this.vehicle.position.z)
      this.sound?.update(this.vehicle, this.input.throttle)
      this.hud?.update(this.vehicle, this.engine, this.scene, this.streamer, dt * 1000)
    }
    this.scene.render()
  }
  dispose() {
    this.worker?.terminate(); this.controller.abort(); this.engine.stopRenderLoop()
    this.input.dispose(); this.sound?.dispose(); this.buggy?.dispose(); this.skids?.dispose(); this.streamer?.dispose(); this.shadow?.dispose()
    this.scene.dispose(); this.engine.dispose(); this.controls.root.remove(); this.hud?.root.remove()
  }
}
