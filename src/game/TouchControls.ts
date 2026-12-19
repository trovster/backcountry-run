import { Input } from './Input'
import type { Control } from './Input'
import { icons } from './icons'

/** Fades out the inline loading screen (#splash in index.html): fill its bar, then fade. */
function dismissSplash() {
  const splash = document.getElementById('splash')
  if (!splash) return
  const fill = document.getElementById('splash-fill')
  if (fill) Object.assign(fill.style, { transition: 'width .2s ease-out', width: '100%' })
  setTimeout(() => { splash.classList.add('done'); setTimeout(() => splash.remove(), 500) }, 250)
}

export interface Actions { start(): void; pause(): void; reset(): void; mute(): void }
export class TouchControls {
  private overlay: HTMLElement
  private startButton: HTMLButtonElement
  private status: HTMLElement
  private pauseButton: HTMLButtonElement
  private muteButton: HTMLButtonElement
  private tiltStatus: HTMLElement
  private tiltButtons: NodeListOf<HTMLButtonElement>
  private input: Input
  private started = false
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
            <div class="eyebrow"><i class="peak"></i>Willow Valley <span></span> Free roam</div>
            <h1>Backcountry <em>Run<i></i></em></h1>
            <p>Off-road, off the grid</p>
          </div>
          <div class="intro-actions">
            <button class="start-button" disabled><span class="label">Loading</span><span class="chev">···</span></button>
            <button class="tilt-toggle intro-tilt" aria-pressed="false">${icons.tilt}<span>USE TILT STEERING</span></button>
          </div>
        </div>
        <div class="loading-status" role="status">Building Willow Valley…</div>
      </section>
      <div class="pause-overlay" hidden><div><span class="eyebrow">TAKE YOUR TIME</span><h2>Just a pit stop.</h2><p>The valley will wait.</p><button class="resume-button"><span class="label">Back to the drive</span><span class="chev">${icons.chevrons}</span></button></div></div>
      <div class="tilt-status" role="status" aria-live="polite"></div>`
    parent.append(this.root)
    this.overlay = this.root.querySelector('.start-overlay')!
    this.startButton = this.root.querySelector('.start-button')!
    this.status = this.root.querySelector('.loading-status')!
    this.pauseButton = this.root.querySelector('.pause-toggle')!
    this.muteButton = this.root.querySelector('.mute-toggle')!
    this.tiltStatus = this.root.querySelector('.tilt-status')!
    this.tiltButtons = this.root.querySelectorAll('.tilt-toggle')
    this.root.querySelectorAll<HTMLElement>('[data-control]').forEach(el => input.bind(el, el.dataset.control as Control))
    this.startButton.addEventListener('click', () => {
      if (this.startButton.disabled) return
      // Both APIs are entered before any await, preserving the originating user gesture.
      actions.start()
      if (this.wantTilt && !input.tilt) void this.enableTilt(true)
      // The intro text fades while the camera sweeps round (Game.start); Game calls play() when it lands.
      this.started = true; document.body.classList.add('starting'); setTimeout(() => { this.overlay.hidden = true }, 800)
      input.clear(); this.startButton.blur()
    })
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
      b.querySelector('span')!.textContent = enabled ? 'TILT ON' : this.started ? 'TILT OFF' : 'USE TILT STEERING'
    })
    this.tiltStatus.textContent = on && !enabled ? 'No motion sensor found. Steering buttons are ready.' : enabled ? 'Tilt steering on. Hold your device like a steering wheel.' : ''
    setTimeout(() => { this.tiltStatus.textContent = '' }, 4000)
  }
  ready() {
    this.startButton.disabled = false; this.startButton.innerHTML = `<span class="label">Start your engine</span><span class="chev">${icons.chevrons}</span>`
    if (document.body.classList.contains('touch')) this.status.textContent = 'Hold DRIVE to explore. Brake slows you down, then reverses.'
    else this.status.innerHTML = '<b>WASD / Arrows</b> Drive<i>·</i><b>Space</b> Handbrake<i>·</i><b>R</b> Reset'
    void document.fonts.ready.then(dismissSplash)
  }
  /** The intro sweep has landed: fade in the HUD and controls. */
  play() { document.body.classList.add('playing') }
  loading(text: string) { this.status.textContent = text }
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
  error(message: string) { this.status.textContent = message; this.startButton.textContent = 'PLEASE RELOAD TO TRY AGAIN'; dismissSplash() }
}
