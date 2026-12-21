import { Input } from './Input'
import type { Control } from './Input'
import type { Race, Options, Difficulty } from '../race/Race'
import type { Track } from '../race/Track'
import { drawCircuit, formatTime } from '../race/Map'
import { icons } from './icons'

/** Fades out the inline loading screen (#splash in index.html): fill its bar, then fade. */
function dismissSplash() {
  const splash = document.getElementById('splash')
  if (!splash) return
  const fill = document.getElementById('splash-fill')
  if (fill) Object.assign(fill.style, { transition: 'width .2s ease-out', width: '100%' })
  setTimeout(() => { splash.classList.add('done'); setTimeout(() => splash.remove(), 500) }, 250)
}

export interface Actions {
  start(options?: Options): void
  generate(): Track
  menu(): void
  restart(): void
  pause(): void
  reset(): void
  mute(): void
}

export class TouchControls {
  private overlay: HTMLElement
  private setup: HTMLElement
  private raceButton: HTMLButtonElement
  private status: HTMLElement
  private pauseButton: HTMLButtonElement
  private muteButton: HTMLButtonElement
  private tiltStatus: HTMLElement
  private tiltButtons: NodeListOf<HTMLButtonElement>
  private input: Input
  private wantTilt = false
  readonly root: HTMLElement
  constructor(parent: HTMLElement, input: Input, actions: Actions) {
    this.input = input
    this.root = document.createElement('div'); this.root.className = 'controls'
    this.root.innerHTML = `
      <nav class="toolbar" aria-label="Game controls"><button class="tilt-toggle" aria-pressed="false" title="Tilt steering">${icons.tilt}<span>TILT OFF</span></button><button class="mute-toggle" aria-label="Mute sound" aria-pressed="false">${icons.sound}</button><button class="pause-toggle" aria-label="Pause game">${icons.pause}</button></nav>
      <div class="touch-controls"><div class="steer-pad"><button class="pad" data-control="left" aria-label="Steer left">${icons.left}</button><button class="pad" data-control="right" aria-label="Steer right">${icons.right}</button></div><div class="pedals"><button class="pad handbrake" data-control="handbrake" aria-label="Handbrake">${icons.handbrake}<span>SLIDE</span></button><button class="pad brake" data-control="brake" aria-label="Brake and reverse">${icons.down}<span>BRAKE</span></button><button class="pad throttle" data-control="throttle" aria-label="Accelerate">${icons.up}<span>DRIVE</span></button></div><button class="pad reset" data-control="reset" aria-label="Reset buggy">${icons.reset}</button></div>
      <section class="start-overlay" aria-label="Start game">
        <div class="intro">
          <div class="lockup">
            <div class="eyebrow"><i class="peak"></i>Willow Valley<span></span></div>
            <h1>Backcountry <em>Run<i></i></em></h1>
            <p>Off-road, off the grid.</p>
          </div>
          <div class="intro-actions">
            <button class="start-button mode" disabled>${icons.compass}<span>Free roam</span>${icons.chevrons}</button>
            <button class="race-button mode secondary" disabled>${icons.flag}<span>Race</span>${icons.chevrons}</button>
          </div>
        </div>
        <div class="setup" hidden>
          <button class="back">${icons.left} Back</button>
          <h2>Race setup</h2>
          <section class="circuit">
            <canvas width="320" height="230" aria-label="Generated track preview"></canvas>
            <div><strong class="distance"></strong><small>5 opponents</small><button class="shuffle">${icons.reset} New track</button></div>
          </section>
          <fieldset><legend>Laps</legend><div>${[2,3,5].map(n=>`<label><input type="radio" name="laps" value="${n}" ${n===3?'checked':''}><span>${n}</span></label>`).join('')}</div></fieldset>
          <fieldset><legend>Opponent difficulty</legend><div>${['Easy','Medium','Hard'].map(d=>`<label><input type="radio" name="difficulty" value="${d}" ${d==='Medium'?'checked':''}><span>${d}</span></label>`).join('')}</div></fieldset>
          <button class="go mode">${icons.flag}<span>Start race</span>${icons.chevrons}</button>
        </div>
        <div class="loading-status" role="status">Building Willow Valley…</div>
      </section>
      <div class="pause-overlay" hidden><div>
        <span class="eyebrow">Willow Valley</span><h2>Paused</h2>
        <button class="resume-button mode">${icons.play}<span>Resume</span>${icons.chevrons}</button>
        <button class="restart mode secondary">${icons.reset}<span>Restart race</span>${icons.chevrons}</button>
        <button class="menu">Main menu</button>
      </div></div>
      <div class="results pause-overlay" hidden><div>
        <span class="eyebrow">Race complete</span><h2></h2><p></p>
        <button class="restart mode">${icons.reset}<span>Race again</span>${icons.chevrons}</button>
        <button class="menu">Main menu</button>
      </div></div>
      <div class="tilt-status" role="status" aria-live="polite"></div>`
    parent.append(this.root)
    this.overlay = this.root.querySelector('.start-overlay')!
    this.setup = this.root.querySelector('.setup')!
    this.raceButton = this.root.querySelector('.race-button')!
    this.status = this.root.querySelector('.loading-status')!
    this.pauseButton = this.root.querySelector('.pause-toggle')!
    this.muteButton = this.root.querySelector('.mute-toggle')!
    this.tiltStatus = this.root.querySelector('.tilt-status')!
    this.tiltButtons = this.root.querySelectorAll('.tilt-toggle')
    this.root.querySelectorAll<HTMLElement>('[data-control]').forEach(el => input.bind(el, el.dataset.control as Control))
    const generate = () => {
      const track = actions.generate()
      drawCircuit(this.setup.querySelector('canvas')!,track)
      this.setup.querySelector('.distance')!.textContent = (track.length/1000).toFixed(2)+' km'
    }
    this.root.querySelector('.start-button')!.addEventListener('click',()=>actions.start())
    this.raceButton.addEventListener('click',()=>{ generate(); this.showSetup(true) })
    this.setup.querySelector('.back')!.addEventListener('click',()=>this.showSetup(false))
    this.setup.querySelector('.shuffle')!.addEventListener('click',generate)
    this.setup.querySelector('.go')!.addEventListener('click',()=>{
      const selected = (name:string)=>this.setup.querySelector<HTMLInputElement>(`[name="${name}"]:checked`)!.value
      actions.start({laps: Number(selected('laps')) as Options['laps'],difficulty:selected('difficulty') as Difficulty})
    })
    this.root.querySelectorAll('.menu').forEach(el=>el.addEventListener('click',actions.menu))
    this.root.querySelectorAll('.restart').forEach(el=>el.addEventListener('click',actions.restart))
    this.tiltButtons.forEach(el => el.addEventListener('click', () => {
      this.wantTilt = !this.wantTilt
      void this.enableTilt(this.wantTilt)
    }))
    this.pauseButton.addEventListener('click', () => actions.pause())
    this.muteButton.addEventListener('click', () => actions.mute())
    this.root.querySelector('.resume-button')!.addEventListener('click', () => actions.pause())
    const touch = () => document.body.classList.add('touch')
    if (matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).get('touch') === '1') touch()
    addEventListener('touchstart', touch, { once: true, passive: true })
    this.root.addEventListener('contextmenu', event => event.preventDefault())
  }
  private async enableTilt(on: boolean) {
    this.tiltStatus.textContent = on ? 'Looking for a motion sensor…' : ''
    this.tiltButtons.forEach(b => { b.disabled = true })
    const enabled = await this.input.setTilt(on)
    this.tiltButtons.forEach(b => { b.disabled = false })
    if (enabled === null) return
    this.wantTilt = enabled
    document.body.classList.toggle('tilt', enabled)
    this.tiltButtons.forEach(b => {
      b.setAttribute('aria-pressed', String(enabled))
      b.querySelector('span')!.textContent = enabled ? 'TILT ON' : 'TILT OFF'
    })
    this.tiltStatus.textContent = on && !enabled ? 'No motion sensor found. Steering buttons are ready.' : enabled ? 'Tilt steering on. Hold your device like a steering wheel.' : ''
    setTimeout(() => { this.tiltStatus.textContent = '' }, 4000)
  }
  private showSetup(open:boolean) {
    this.setup.hidden = !open
    this.overlay.querySelector<HTMLElement>('.intro')!.hidden = open
    this.status.hidden = open
    if (open) this.setup.querySelector('button')!.focus({preventScroll:true})
    else this.raceButton.focus({preventScroll:true})
  }
  back() { if (!this.setup.hidden) this.showSetup(false) }
  menu() {
    this.setPaused(false)
    this.root.querySelector<HTMLElement>('.results')!.hidden = true
    document.body.classList.remove('starting','playing','racing','finished')
    this.overlay.inert = false
    this.showSetup(false)
    this.raceButton.blur()
  }
  start(racing:boolean) {
    this.setPaused(false)
    this.root.querySelector<HTMLElement>('.results')!.hidden = true
    document.body.classList.remove('finished')
    document.body.classList.toggle('racing',racing)
    document.body.classList.add('starting')
    this.overlay.inert = true
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
  finish(race: Race) {
    const results = this.root.querySelector<HTMLElement>('.results')!
    document.body.classList.add('finished')
    results.hidden = false
    results.querySelector('h2')!.textContent = race.position + ['','st','nd','rd','th','th','th'][race.position] + ' place'
    results.querySelector('p')!.textContent = 'Time  ' + formatTime(race.time) + '   ·   Best lap  ' + formatTime(Math.min(...race.player.times))
  }
  ready() {
    this.overlay.querySelectorAll<HTMLButtonElement>('.mode').forEach(el=>el.disabled=false)
    if (document.body.classList.contains('touch')) this.status.textContent = 'Hold DRIVE to accelerate. Brake to slow down or reverse.'
    else this.status.innerHTML = '<span><kbd>WASD</kbd> Drive</span><span><kbd>Space</kbd> Handbrake</span><span><kbd>R</kbd> Reset</span><span><kbd>Esc</kbd> Pause</span>'
    void document.fonts.ready.then(dismissSplash)
  }
  /** The intro sweep has landed: fade in the HUD and controls. */
  play() { document.body.classList.add('playing') }
  setPaused(paused: boolean) {
    this.root.querySelector<HTMLElement>('.pause-overlay')!.hidden = !paused
    this.pauseButton.innerHTML = paused ? icons.play : icons.pause
    this.pauseButton.setAttribute('aria-label', paused ? 'Resume game' : 'Pause game')
    document.body.classList.toggle('paused', paused)
  }
  setMuted(muted: boolean) {
    this.muteButton.innerHTML = muted ? icons.muted : icons.sound
    this.muteButton.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound'); this.muteButton.setAttribute('aria-pressed', String(muted))
  }
  error(message: string) { this.status.textContent = message; dismissSplash() }
}
