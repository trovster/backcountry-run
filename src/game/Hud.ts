import type { WebGLRenderer } from 'three'
import type { Race } from '../race/Race'
import { drawCircuit, formatTime } from '../race/Map'
import type { Vehicle } from './Vehicle'
import type { Streamer } from '../world/Streamer'
import type { World } from '../world/World'
import { Surface } from '../world/Roads'
import { SURFACE_NAMES } from '../world/Roads'
import { icons } from './icons'

export class Hud {
  readonly root: HTMLElement
  private speed: HTMLElement
  private surface: HTMLElement
  private coords: HTMLElement
  private stats?: HTMLElement
  private map: HTMLCanvasElement
  private mapImage: HTMLCanvasElement
  private last = 0
  constructor(parent: HTMLElement, world: World, stats: boolean) {
    this.root = document.createElement('div'); this.root.className = 'hud'
    this.root.innerHTML = `
      <header class="wordmark"><i class="peak"></i><div>Backcountry Run<small>Off-road, off the grid</small></div></header>
      <div class="location"><span class="live-dot"></span> WILLOW VALLEY</div>
      <div class="timing"><span>Pos <b></b> / 6</span><span>Lap <b></b></span><time></time></div>
      <div class="count"></div><div class="warning"></div>
      <div class="speed-card"><div class="surface">GRASS</div><div class="speed-reading"><b>0</b><span>MPH</span></div><div class="speed-line"><i></i></div><small class="coordinates">0° N · 0° E</small></div>
      <div class="minimap"><div class="map-label">WILLOW VALLEY <span>N${icons.north}</span></div><canvas width="320" height="320" aria-label="Map of the valley with your location"></canvas><div class="map-scale"><span>0</span><i></i><span>1 km</span></div></div>
      <div class="key-hint"><span>W A S D</span> DRIVE <em>·</em> <span>SPACE</span> HANDBRAKE <em>·</em> <span>R</span> RESET</div>
      <div class="air-label">AIRBORNE</div>
      ${stats ? '<pre class="stats" aria-label="Performance statistics"></pre>' : ''}`
    parent.append(this.root)
    this.speed = this.root.querySelector('.speed-reading b')!
    this.surface = this.root.querySelector('.surface')!; this.coords = this.root.querySelector('.coordinates')!
    this.stats = this.root.querySelector('.stats') ?? undefined
    this.map = this.root.querySelector('canvas')!
    this.mapImage = this.bakeMap(world)
  }
  private bakeMap(world: World) {
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 400
    const ctx = canvas.getContext('2d')!, image = ctx.createImageData(400, 400)
    for (let z = 0; z < 400; z++) for (let x = 0; x < 400; x++) {
      const wx = x * 10 - 2000, wz = 2000 - z * 10
      const s = world.surfaceAt(wx, wz), height = world.heightAt(wx, wz)
      const c = s === Surface.Water ? [44,149,191] : height > 45 ? [135,144,151] : [69,118,87]
      const light = 1 + Math.min(.21,height / 125) - world.normalAt(wx,wz).x * .45
      const i = (z * 400 + x) * 4
      image.data.set([c[0]! * light, c[1]! * light, c[2]! * light, 255], i)
    }
    ctx.putImageData(image, 0, 0)
    const px = (x: number) => (x + 2000) / 10, pz = (z: number) => (2000 - z) / 10
    for (const r of world.rivers) {
      ctx.strokeStyle = '#59c4ef'; ctx.lineWidth = 2.3; ctx.lineJoin = ctx.lineCap = 'round'; ctx.beginPath()
      r.points.forEach((p, i) => i ? ctx.lineTo(px(p.x), pz(p.z)) : ctx.moveTo(px(p.x), pz(p.z))); ctx.stroke()
    }
    for (const road of world.roads) {
      ctx.strokeStyle = road.surface === Surface.Tarmac ? '#fffae5' : '#fed084'; ctx.lineWidth = road.surface === Surface.Tarmac ? 3.8 : 2.6; ctx.beginPath()
      road.points.forEach((p, i) => i ? ctx.lineTo(px(p.x), pz(p.z)) : ctx.moveTo(px(p.x), pz(p.z))); ctx.stroke()
    }
    for (const f of world.features) {
      ctx.fillStyle = '#fff1c9'; ctx.fillRect(px(f.x) - 2, pz(f.z) - 2, 4, 4)
    }
    return canvas
  }
  update(v: Vehicle, engine: WebGLRenderer, streamer: Streamer, frameMs: number, race?: Race) {
    const time = performance.now()
    this.root.classList.toggle('airborne', v.airTime > 0.3)
    if (time - this.last < 90) return
    this.last = time
    this.speed.textContent = String(Math.round(v.speed * 2.23694))
    const deep = v.wheels.some(w => w.water > 1)
    this.surface.textContent = deep ? 'DEEP WATER · R TO RESET' : v.grounded ? SURFACE_NAMES[v.surface] : 'OFF THE GROUND'
    this.coords.textContent = `${Math.abs(Math.round(v.position.z))} m ${v.position.z >= 0 ? 'N' : 'S'}  ·  ${Math.abs(Math.round(v.position.x))} m ${v.position.x >= 0 ? 'E' : 'W'}`
    this.root.querySelector<HTMLElement>('.speed-line i')!.style.width = `${Math.min(100, v.speed / 65 * 100)}%`
    const ctx = this.map.getContext('2d')!, size = this.map.width
    if (this.stats) this.stats.textContent = `${Math.round(1000/frameMs)} FPS · ${frameMs.toFixed(1)} ms\n${engine.info.render.calls} draws\n${streamer.chunks.size} chunks · ${streamer.pending} queued\n${engine.info.render.triangles.toLocaleString()} triangles\n${v.grounded}/4 wheel contacts`
    if (race) {
      const [pos,lap] = this.root.querySelectorAll('.timing b')
      pos.textContent = String(race.position); lap.textContent = race.lap + ' / ' + race.options.laps
      this.root.querySelector('time')!.textContent = formatTime(race.time)
      this.root.querySelector('.count')!.textContent = race.countdown > 0 ? String(Math.ceil(race.countdown)) : race.time < .8 ? 'GO!' : ''
      const reset = document.body.classList.contains('touch') ? 'Tap reset' : 'Press R'
      this.root.querySelector('.warning')!.textContent = race.player.offTrack ? 'Off course · '+reset+' to rejoin' : race.player.wrongWay ? 'Wrong way' : ''
      drawCircuit(this.map,race.track,race)
      return
    }
    ctx.clearRect(0, 0, size, size); ctx.drawImage(this.mapImage, 0, 0, size, size)
    const x = (v.position.x + 2000) / 4000 * size, y = (2000 - v.position.z) / 4000 * size
    ctx.strokeStyle = '#f3eacb33'; ctx.lineWidth = 1
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(i * size / 4, 0); ctx.lineTo(i * size / 4, size); ctx.moveTo(0, i * size / 4); ctx.lineTo(size, i * size / 4); ctx.stroke() }
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(v.forward.x, v.forward.z))
    ctx.shadowColor = '#142a23'; ctx.shadowBlur = 5; ctx.fillStyle = '#ffae22'; ctx.strokeStyle = '#101b25'; ctx.lineWidth = 3
    ctx.beginPath(); ctx.moveTo(0, -18); ctx.lineTo(12, 12); ctx.lineTo(0, 7); ctx.lineTo(-12, 12); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore()
  }
}
