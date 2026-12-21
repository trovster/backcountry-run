import { Group, Scene, Vector3, WebGLRenderer } from 'three'
import { World } from '../world/World'
import type { WorldData } from '../world/World'
import { Streamer } from '../world/Streamer'
import { createSky } from '../world/Sky'
import { createLook, readQuality } from '../world/Look'
import { release } from '../world/Props'
import { Showcase } from '../world/Showcase'
import { generateTrack, type Track } from '../race/Track'
import { Race, colours, type Options } from '../race/Race'
import { markers } from '../race/Markers'
import { Buggy, loadBuggy } from './Buggy'
import { ChaseCamera } from './ChaseCamera'
import { Hud } from './Hud'
import { Input } from './Input'
import { Spray } from './Spray'
import { SkidMarks } from './SkidMarks'
import { Sound, readMuted, saveMuted } from './Sound'
import { TouchControls } from './TouchControls'
import { Vehicle } from './Vehicle'

const STEP = 1 / 120
export class Game {
  readonly engine: WebGLRenderer
  readonly scene = new Scene()
  readonly input = new Input()
  readonly vehicle = new Vehicle()
  readonly controls: TouchControls
  world?: World
  streamer?: Streamer
  race?: Race
  sound?: Sound
  paused = false
  started = false
  muted = readMuted()
  generationMs = 0
  private valley?: World
  private track?: Track
  private model?: Group
  private buggies: Buggy[] = []
  private showcase = new Showcase()
  private sky = createSky()
  private stage = new Group()
  private light: ReturnType<typeof createLook>
  private spray?: Spray
  private skids?: SkidMarks
  private chase = new ChaseCamera()
  private hud?: Hud
  private worker?: Worker
  private accumulator = 0
  private last = 0
  private controller = new AbortController()

  constructor(canvas: HTMLCanvasElement, parent: HTMLElement, seed: number, stats = false) {
    const quality = readQuality()
    this.engine = new WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' })
    // Keep the existing east/north world and vehicle coordinates in the simulation.
    this.stage.scale.x = -1
    this.stage.add(this.showcase.root)
    this.scene.add(this.stage,this.sky)
    this.light = createLook(this.scene,this.engine,quality)
    this.controls = new TouchControls(parent,this.input,{
      start: options => this.start(options), pause: () => this.togglePause(), reset: () => this.reset(), mute: () => this.toggleMute(),
      menu: () => this.menu(), restart: () => this.start(this.race?.options),
      generate: () => this.track = generateTrack(this.valley!, Math.floor(Math.random()*2**32)),
    })
    this.controls.setMuted(this.muted)
    const resize = () => {
      const width = canvas.clientWidth || 1, height = canvas.clientHeight || 1
      const ratio = Math.min(devicePixelRatio, quality === 'high' ? 1.5 : quality === 'medium' ? 1.25 : 1, 1920/width)
      this.engine.setSize(Math.round(width*ratio),Math.round(height*ratio),false)
      this.chase.resize(width,height)
      if (!this.started) this.chase.showcase(this.vehicle)
      this.render()
    }
    const sizer = new ResizeObserver(resize)
    resize(); sizer.observe(canvas)
    const {signal} = this.controller
    signal.addEventListener('abort',()=>sizer.disconnect())
    const pause = () => { if (this.started && !this.paused) this.togglePause() }
    addEventListener('blur',pause,{signal})
    document.addEventListener('visibilitychange',()=>{ if (document.hidden) pause() },{signal})
    const startTime = performance.now()
    const valley = new Promise<World>((resolve,reject)=>{
      const worker = this.worker = new Worker(new URL('../world/generate.worker.ts', import.meta.url),{type:'module'})
      worker.onmessage = (event: MessageEvent<{data?: WorldData; error?: string}>)=>{
        if (event.data.data) resolve(new World(event.data.data))
        else reject(new Error(event.data.error))
      }
      worker.onerror = reject
      worker.postMessage(seed)
    })
    Promise.all([valley,loadBuggy()]).then(([world,model])=>{
      if (signal.aborted) { release(model); return }
      this.model = model; this.valley = world
      this.generationMs = performance.now()-startTime
      this.hud = new Hud(parent,world,stats)
      this.buggies = colours.map(c=>new Buggy(model,c))
      this.stage.add(...this.buggies.map(b=>b.root))
      this.menu()
      this.controls.ready()
      this.engine.setAnimationLoop(()=>this.frame())
    }).catch(error=>{
      console.error(error)
      this.controls.error('The valley or buggy could not load. Please reload.')
    }).finally(()=>{ this.worker?.terminate(); this.worker = undefined })
  }

  private spawn() {
    this.vehicle.reset(this.valley!.resetPoint(0,0),0)
    for(let i=0;i<180;i++) this.vehicle.step(STEP,{steer:0,throttle:0,brake:0,handbrake:0},this.valley!)
  }
  private menu() {
    this.started = this.paused = false
    this.input.clear(); this.sound?.setActive(false)
    this.streamer?.dispose(); this.streamer = undefined
    this.skids?.dispose(); this.skids = undefined
    this.spray?.dispose(); this.spray = undefined
    this.race = undefined; this.track = undefined; this.world = this.valley!
    this.spawn()
    this.chase.showcase(this.vehicle)
    this.showcase.root.visible = true
    this.buggies.forEach((b,i)=>b.root.visible=i===0)
    this.buggies[0].update(this.vehicle,this.world,1,0,true)
    this.controls.menu()
    this.render()
  }
  start(options?: Options) {
    if (!this.valley) return
    try { this.sound ??= new Sound(this.muted); this.sound.setActive(true) } catch { /* Web Audio is optional. */ }
    this.input.clear(); this.started = true; this.paused = false
    this.showcase.root.visible = false
    this.controls.start(!!options)
    if (options && this.track) {
      this.world = this.race?.world ?? this.track.buildWorld(this.valley)
      this.race = new Race(this.track,this.world,options,this.vehicle)
    } else this.world = this.valley
    if (!this.streamer) {
      this.streamer = new Streamer(this.world)
      if (this.race) this.streamer.root.add(markers(this.race.track))
      this.stage.add(this.streamer.root)
    }
    this.skids?.dispose(); this.skids = new SkidMarks(this.stage)
    this.spray?.dispose(); this.spray = new Spray(); this.stage.add(this.spray.mesh)
    this.streamer.update(this.vehicle.position.x,this.vehicle.position.z,13)
    if (this.race || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.chase.update(this.vehicle,this.world,1,0,true)
      this.controls.play()
    } else this.chase.beginSweep()
    this.last = performance.now(); this.accumulator = 0
  }
  togglePause() {
    if (!this.started) { this.controls.back(); return }
    if (this.race?.player.finish) return
    this.paused = !this.paused; this.accumulator = 0; this.input.clear()
    this.sound?.setActive(!this.paused); this.controls.setPaused(this.paused)
  }
  toggleMute() {
    this.muted = !this.muted; saveMuted(this.muted); this.sound?.setMuted(this.muted); this.controls.setMuted(this.muted)
  }
  reset() {
    if (!this.world || !this.started || this.paused || this.chase.sweeping || this.race?.countdown || this.race?.player.finish) return
    if (this.race) this.race.recover()
    else this.vehicle.reset(this.world.resetPoint(this.vehicle.position.x,this.vehicle.position.z))
    this.accumulator = 0; this.chase.update(this.vehicle,this.world,1,0,true)
  }
  /** Development helper, in valley coordinates. */
  teleport(x: number,z: number,y?: number,yaw=0) {
    if (!this.world) return
    const height = y ?? this.world.groundAt(x,z,this.world.heightAt(x,z)+1).height+1.05
    this.vehicle.reset(new Vector3(x,height,z),yaw)
    this.streamer?.update(x,z,13); this.accumulator = 0
    this.chase.update(this.vehicle,this.world,1,0,true)
  }
  private render() {
    const p = this.vehicle.position
    this.light(p.x,p.y,p.z,!this.started)
    this.sky.position.copy(this.chase.camera.position)
    this.engine.render(this.scene,this.chase.camera)
  }
  private frame() {
    const now = performance.now(), frameMs = now-this.last, dt = Math.min(.1,frameMs/1000)
    this.last = now
    if (this.input.consume('mute')) this.toggleMute()
    if (this.input.consume('pause')) this.togglePause()
    if (this.input.consume('reset')) this.reset()
    if (!this.world || !this.streamer || this.paused || this.race?.player.finish) return
    const active = !this.chase.sweeping
    if (active) {
      this.accumulator += dt
      while (this.accumulator >= STEP) {
        this.input.update(STEP)
        if (this.race) this.race.step(STEP,this.input)
        else this.vehicle.step(STEP,this.input,this.world)
        const e = this.vehicle.events
        this.sound?.events(e)
        this.chase.shake(Math.max(e.landing/12,e.wall/15,e.obstacle/12))
        this.accumulator -= STEP
      }
      if (!Number.isFinite(this.vehicle.position.y) || this.vehicle.position.y < -80) this.reset()
    }
    const alpha = active ? this.accumulator/STEP : 1
    this.buggies.forEach((buggy,i)=>{
      const racer = this.race?.racers[i]
      buggy.root.visible = !i || !!racer && !racer.finish && racer.car.position.distanceToSquared(this.vehicle.position) < 260**2
      if (!buggy.root.visible) return
      const car = racer?.car ?? this.vehicle
      buggy.update(car,this.world!,alpha,active ? dt : 0)
      if (active && car.position.distanceToSquared(this.vehicle.position)<100**2) this.spray?.emit(car,dt)
    })
    this.spray?.update(dt,this.engine.domElement.height)
    if (this.skids) {
      this.vehicle.wheels.forEach((w,i)=>this.skids!.mark(i,w.point,w.normal,w.surface,active && w.grounded && w.water<.05 && w.skid>.25))
      this.skids.flush()
    }
    if (this.chase.sweeping) {
      if (this.chase.sweepStep(this.vehicle,dt)) {
        this.chase.update(this.vehicle,this.world,1,0,true); this.controls.play()
      }
    } else this.chase.update(this.vehicle,this.world,alpha,dt)
    this.streamer.update(this.vehicle.position.x,this.vehicle.position.z)
    this.sound?.update(this.vehicle,this.input.throttle)
    this.hud?.update(this.vehicle,this.engine,this.streamer,frameMs,this.race)
    this.render()
    if (this.race?.player.finish) {
      this.sound?.setActive(false); this.controls.finish(this.race); this.input.clear()
    }
  }
  dispose() {
    this.worker?.terminate(); this.controller.abort(); this.engine.setAnimationLoop(null)
    this.input.dispose(); this.sound?.dispose(); this.spray?.dispose(); this.skids?.dispose(); this.streamer?.dispose()
    this.buggies.forEach(b=>b.dispose())
    this.showcase.dispose(); release(this.sky)
    if(this.model) release(this.model)
    this.engine.dispose(); this.controls.root.remove(); this.hud?.root.remove()
  }
}
