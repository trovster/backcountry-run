import type { Vehicle, VehicleEvents } from './Vehicle'
import { Surface } from '../world/Roads'

const MASTER = 0.8
const IDLE = 44 * 0.9 // engine note (Hz) at rest: the oscillators start here, not at the 440 Hz default, or the first update glides down audibly
export function readMuted() {
  try { return (localStorage.getItem('backcountry-run:muted') ?? localStorage.getItem('open-drive:muted')) === '1' } catch { return false }
}
export function saveMuted(muted: boolean) {
  try { localStorage.setItem('backcountry-run:muted', muted ? '1' : '0') } catch { /* Storage may be disabled. */ }
}

// One entry per one-shot effect: noise filter (Hz), length (s), loudness per m/s of impact, the lightest impact that sounds, cooldown (s).
const SHOTS = {
  landing: { hz: 170, len: 0.18, gain: 0.022, min: 1.2, wait: 0.2 },
  bottomOut: { hz: 700, len: 0.18, gain: 0.022, min: 1.2, wait: 0.2 },
  wall: { hz: 170, len: 0.18, gain: 0.022, min: 1.2, wait: 0.2 },
  splash: { hz: 1600, len: 0.3, gain: 0.008, min: 1.5, wait: 0.15 },
  obstacle: { hz: 520, len: 0.32, gain: 0.02, min: 1.5, wait: 0.12 },
} as const

/** Synthesised engine and filtered noise. Never changes simulation state; the engine idles before the first drive. */
export class Sound {
  readonly ctx: AudioContext
  private master: GainNode
  private drive: GainNode
  /** Engine voices: a main note, a slightly detuned copy (a little roughness) and a sub-octave. */
  private voices: { osc: OscillatorNode; scale: number }[]
  private lope: OscillatorNode
  private shiftGain: GainNode
  private engineGain: GainNode
  private engineFilter: BiquadFilterNode
  private intake: GainNode
  private wind: GainNode
  private windFilter: BiquadFilterNode
  private rumble: GainNode
  private tyreFilter: BiquadFilterNode
  private squeal: GainNode
  private squealFilter: BiquadFilterNode
  private screech: GainNode
  private screechOsc: OscillatorNode
  private wobble: OscillatorNode
  private noise: AudioBuffer
  private sources: AudioBufferSourceNode[]
  private gear = 0
  private active = false
  private cooldown = { landing: 0, bottomOut: 0, wall: 0, splash: 0, obstacle: 0 }

  /** Construct synchronously inside the start-button gesture for iOS audio unlock. */
  constructor(muted = false) {
    const ctx = this.ctx = new AudioContext()
    this.master = ctx.createGain(); this.master.gain.value = muted ? 0 : MASTER; this.master.connect(ctx.destination)
    this.drive = ctx.createGain(); this.drive.gain.value = 0; this.drive.connect(this.master)

    // Engine: harmonic-rich note -> soft clip (growl) -> low-pass that opens with revs -> body resonance.
    const harmonics = 14, imag = new Float32Array(harmonics + 1)
    for (let n = 1; n <= harmonics; n++) imag[n] = (1 / n ** 0.85) * (n % 2 ? 1 : 1.25) // a touch of even harmonics: fuller, less buzzy
    const wave = ctx.createPeriodicWave(new Float32Array(harmonics + 1), imag), mix = ctx.createGain()
    const voice = (scale: number, level: number, type?: OscillatorType) => {
      const osc = ctx.createOscillator(), gain = ctx.createGain()
      if (type) osc.type = type; else osc.setPeriodicWave(wave)
      osc.frequency.value = IDLE * scale
      gain.gain.value = level; osc.connect(gain).connect(mix); osc.start()
      return { osc, scale }
    }
    this.voices = [voice(1, 0.6), voice(1.006, 0.4), voice(0.5, 0.5, 'triangle')]
    const clip = ctx.createWaveShaper(), curve = new Float32Array(1024)
    for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(((i / (curve.length - 1)) * 2 - 1) * 2.2)
    clip.curve = curve
    this.engineFilter = ctx.createBiquadFilter(); this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = IDLE * 5 + 250; this.engineFilter.Q.value = 0.7
    const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 220; body.gain.value = 5; body.Q.value = 0.9
    // Slow flutter on the volume (the "lope" of cylinders firing), faster as the revs rise.
    const flutter = ctx.createGain(); flutter.gain.value = 0.85
    this.lope = ctx.createOscillator(); this.lope.frequency.value = IDLE * 0.25
    const lopeDepth = ctx.createGain(); lopeDepth.gain.value = 0.13
    this.lope.connect(lopeDepth).connect(flutter.gain); this.lope.start()
    this.shiftGain = ctx.createGain() // dips briefly at each gear change
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0.06
    mix.connect(clip).connect(this.engineFilter).connect(body).connect(flutter).connect(this.shiftGain).connect(this.engineGain).connect(this.drive)

    // White noise for squeals and one-shots; pink noise (equal energy per octave) for wind, intake and rumble, since white sounds like hiss.
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const data = this.noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    const white = ctx.createBufferSource(), soft = ctx.createBufferSource()
    white.buffer = this.noise; soft.buffer = this.pinkNoise(); white.loop = soft.loop = true
    this.sources = [white, soft]
    const chain = (source: AudioBufferSourceNode, type: BiquadFilterType, frequency: number, q = 1) => {
      const filter = ctx.createBiquadFilter(); filter.type = type; filter.frequency.value = frequency; filter.Q.value = q
      const gain = ctx.createGain(); gain.gain.value = 0
      source.connect(filter).connect(gain).connect(this.drive)
      return { filter, gain }
    }
    // Wind: a low whoosh that darkens when slow and opens up with speed, never a bright hiss.
    const wind = chain(soft, 'lowpass', 500); this.wind = wind.gain; this.windFilter = wind.filter
    this.intake = chain(soft, 'bandpass', 380, 0.8).gain // a breathy growl under the engine that swells with the throttle
    const tyre = chain(soft, 'lowpass', 230); this.rumble = tyre.gain; this.tyreFilter = tyre.filter
    // Skidding: a broad scrub of noise on every surface, plus a warbling screech on tarmac (a sawtooth wobbling around 1.1 kHz).
    const squeal = chain(white, 'bandpass', 1400, 1.2); this.squeal = squeal.gain; this.squealFilter = squeal.filter
    this.screechOsc = ctx.createOscillator(); this.screechOsc.type = 'sawtooth'; this.screechOsc.frequency.value = 1100
    this.wobble = ctx.createOscillator(); this.wobble.frequency.value = 7
    const wobbleDepth = ctx.createGain(); wobbleDepth.gain.value = 45
    this.wobble.connect(wobbleDepth).connect(this.screechOsc.frequency)
    const screechFilter = ctx.createBiquadFilter(); screechFilter.type = 'bandpass'; screechFilter.frequency.value = 1900; screechFilter.Q.value = 1.5
    this.screech = ctx.createGain(); this.screech.gain.value = 0
    this.screechOsc.connect(screechFilter).connect(this.screech).connect(this.drive)
    this.screechOsc.start(); this.wobble.start()
    white.start(); soft.start(); void ctx.resume()
    // Browsers may still start suspended: resume on the first interaction.
    const resume = () => void ctx.resume()
    addEventListener('pointerdown', resume, { once: true }); addEventListener('keydown', resume, { once: true })
  }

  /** Paul Kellet's pink noise filter. */
  private pinkNoise() {
    const buffer = this.ctx.createBuffer(1, this.ctx.sampleRate * 4, this.ctx.sampleRate), data = buffer.getChannelData(0)
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0
    for (let i = 0; i < data.length; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11
      b6 = w * 0.115926
    }
    return buffer
  }

  setMuted(muted: boolean) { this.master.gain.setTargetAtTime(muted ? 0 : MASTER, this.ctx.currentTime, 0.03) }
  setActive(active: boolean) {
    this.active = active
    this.drive.gain.setTargetAtTime(active ? 1 : 0, this.ctx.currentTime, 0.12)
    if (active) void this.ctx.resume()
  }
  update(v: Vehicle, throttle: number) {
    const t = this.ctx.currentTime, speed01 = Math.min(1, v.speed / 65)
    // Fake gearbox: revs climb through each of five gears, then drop; the power cuts for a beat at each change.
    const g = Math.min(0.999, speed01) * 5, gear = Math.floor(g), inGear = g - gear
    if (gear !== this.gear) {
      this.gear = gear
      this.shiftGain.gain.cancelScheduledValues(t); this.shiftGain.gain.setValueAtTime(1, t)
      this.shiftGain.gain.linearRampToValueAtTime(0.4, t + 0.03); this.shiftGain.gain.linearRampToValueAtTime(1, t + 0.18)
    }
    // Lifting off the throttle lets the revs sag a little; in the air the engine races.
    const base = (44 + gear * 9 + inGear * 72) * (0.9 + 0.1 * throttle) + (!v.grounded ? throttle * 60 : 0)
    for (const voice of this.voices) voice.osc.frequency.setTargetAtTime(base * voice.scale, t, 0.07)
    this.lope.frequency.setTargetAtTime(base * 0.25, t, 0.1)
    this.engineFilter.frequency.setTargetAtTime(base * 5 + 250 + throttle * 600, t, 0.1)
    this.engineGain.gain.setTargetAtTime(0.08 + throttle * 0.05, t, 0.1)
    this.intake.gain.setTargetAtTime(throttle * (0.03 + speed01 * 0.05), t, 0.15)
    this.windFilter.frequency.setTargetAtTime(350 + speed01 * 900, t, 0.2)
    this.wind.gain.setTargetAtTime(speed01 ** 2 * 0.1, t, 0.2)
    const s = v.surface, tarmac = s === Surface.Tarmac, skid = v.grounded && s !== Surface.Water ? v.skid : 0
    const frequency = tarmac ? 1900 : s === Surface.Water ? 800 : s === Surface.Mud ? 110 : s === Surface.Rock ? 360 : 200
    this.tyreFilter.frequency.setTargetAtTime(frequency, t, 0.12)
    this.rumble.gain.setTargetAtTime(v.grounded ? speed01 * (tarmac ? 0.07 : s === Surface.Water ? 0.45 : 0.27) + skid * (tarmac ? 0 : 0.12) : 0, t, 0.1)
    // Skidding follows the tyre marks: a screech over scrub on tarmac, a lower, louder scrabble on loose ground.
    const slide = skid * (0.55 + speed01 * 0.45)
    this.squealFilter.frequency.setTargetAtTime(tarmac ? 2000 : 800, t, 0.1)
    this.squeal.gain.setTargetAtTime(slide * (tarmac ? 0.3 : 0.55), t, 0.05)
    this.screechOsc.frequency.setTargetAtTime(1000 + speed01 * 350, t, 0.1)
    this.screech.gain.setTargetAtTime(tarmac ? slide * 0.12 : 0, t, 0.04)
  }
  events(events: VehicleEvents) {
    if (!this.active) return
    const t = this.ctx.currentTime
    for (const key of Object.keys(SHOTS) as (keyof typeof SHOTS)[]) {
      const value = events[key], shot = SHOTS[key]
      if (value < shot.min || t < this.cooldown[key]) continue
      this.cooldown[key] = t + shot.wait
      const loudness = Math.min(0.32, value * shot.gain)
      const source = this.ctx.createBufferSource(); source.buffer = this.noise
      const filter = this.ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = shot.hz
      const gain = this.ctx.createGain(); gain.gain.setValueAtTime(loudness, t); gain.gain.exponentialRampToValueAtTime(0.001, t + shot.len)
      source.connect(filter).connect(gain).connect(this.drive)
      source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() }
      source.start(t, t % 1); source.stop(t + shot.len)
      if (key === 'obstacle') this.thud(t, loudness)
    }
  }
  /** A dull body thump under the crunch of an impact. */
  private thud(t: number, loudness: number) {
    const osc = this.ctx.createOscillator(), gain = this.ctx.createGain()
    osc.frequency.setValueAtTime(140, t); osc.frequency.exponentialRampToValueAtTime(45, t + 0.25)
    gain.gain.setValueAtTime(Math.min(0.5, 0.1 + loudness * 1.4), t); gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3)
    osc.connect(gain).connect(this.drive)
    osc.onended = () => { osc.disconnect(); gain.disconnect() }
    osc.start(t); osc.stop(t + 0.32)
  }
  dispose() {
    for (const { osc } of this.voices) osc.stop()
    this.lope.stop(); this.screechOsc.stop(); this.wobble.stop(); for (const source of this.sources) source.stop()
    void this.ctx.close()
  }
}
