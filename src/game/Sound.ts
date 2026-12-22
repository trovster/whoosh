import { clamp, lerp } from '../sim/Noise.ts'
import type { Happening } from '../sim/Play.ts'

const KEY = 'whoosh:muted'
const LOUD = 1.1
export function readMuted() { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
export function saveMuted(muted: boolean) { try { localStorage.setItem(KEY, muted ? '1' : '0') } catch { /* Storage may be disabled. */ } }

const between = (a: number, b: number) => a + Math.random() * (b - a)
/** A burst of filtered noise: how loud, how long, and the pitch it slides between. */
interface Burst { level: number; long: number; from: number; to?: number; q?: number; after?: number; attack?: number; type?: BiquadFilterType; dry?: boolean }

/** Paper, air and a big empty room, all synthesised. There are no recordings to download. */
export class Sound {
  readonly ctx: AudioContext
  private master: GainNode
  private dry: GainNode
  private room: ConvolverNode
  private noise: AudioBuffer
  private air: { filter: BiquadFilterNode; gain: GainNode }
  private flap: { filter: BiquadFilterNode; gain: GainNode }
  private next = 0

  /** Create this inside the first press: iOS only lets sound start from a touch. */
  constructor(muted = false) {
    const ctx = this.ctx = new AudioContext()
    this.master = ctx.createGain(); this.master.gain.value = muted ? 0 : LOUD
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -10; limit.ratio.value = 6
    this.master.connect(limit).connect(ctx.destination)
    this.dry = ctx.createGain(); this.dry.connect(this.master)
    this.noise = this.makeNoise()
    // The echo is what makes it a sports hall.
    this.room = ctx.createConvolver(); this.room.buffer = this.makeRoom()
    const wet = ctx.createGain(); wet.gain.value = 0.55
    this.room.connect(wet).connect(this.master)
    // The ventilation, far away.
    const hum = this.layer('lowpass', 130, 0.6, 0.6)
    hum.gain.gain.setTargetAtTime(0.1, ctx.currentTime, 2)
    this.air = this.layer('bandpass', 900, 0.5)
    this.flap = this.layer('bandpass', 1700, 1.4, 1.3)
    this.next = ctx.currentTime + 6
  }

  private layer(type: BiquadFilterType, frequency: number, q: number, rate = 1) {
    const { ctx } = this, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = this.noise; source.loop = true; source.playbackRate.value = rate
    filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; gain.gain.value = 0
    source.connect(filter).connect(gain).connect(this.dry)
    source.start(0, Math.random() * 3)
    return { filter, gain }
  }
  private makeNoise() {
    const { ctx } = this, buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), data = buffer.getChannelData(0)
    // Between white and pink: papery, without the hiss.
    let last = 0
    for (let i = 0; i < data.length; i++) { const w = Math.random() * 2 - 1; last = last * 0.86 + w * 0.32; data[i] = last * 0.75 + w * 0.12 }
    const fade = Math.floor(ctx.sampleRate / 4)
    for (let i = 0; i < fade; i++) data[data.length - fade + i] = lerp(data[data.length - fade + i]!, data[i]!, i / fade)
    return buffer
  }
  private makeRoom() {
    const { ctx } = this, rate = ctx.sampleRate, buffer = ctx.createBuffer(2, Math.floor(rate * 1.9), rate)
    for (let side = 0; side < 2; side++) {
      const data = buffer.getChannelData(side)
      let dull = 0
      for (let i = 0; i < data.length; i++) {
        const t = i / rate, soft = Math.exp(-t * 1.5)
        dull += ((Math.random() * 2 - 1) - dull) * (0.12 + 0.6 * soft) // The far end of an echo is duller.
        data[i] = dull * Math.exp(-t * 3.4) * Math.min(1, t / 0.012) * 0.5
      }
      for (const [at, level] of [[0.021, 0.5], [0.037, 0.4], [0.058, 0.35], [0.094, 0.25]] as const) data[Math.floor((at + side * 0.004) * rate)]! += level
    }
    return buffer
  }

  private burst({ level, long, from, to = from, q = 0.8, after = 0, attack = 0.008, type = 'bandpass', dry }: Burst) {
    const { ctx } = this, t = ctx.currentTime + after, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = this.noise; filter.type = type; filter.Q.value = q
    filter.frequency.setValueAtTime(from, t); filter.frequency.exponentialRampToValueAtTime(to, t + long)
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(level, t + attack); gain.gain.exponentialRampToValueAtTime(0.0008, t + long)
    source.connect(filter).connect(gain); gain.connect(this.dry)
    if (!dry) gain.connect(this.room)
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect() }
    source.start(t, Math.random() * 3); source.stop(t + long + 0.02)
  }
  private tone(from: number, to: number, long: number, level: number, after = 0, type: OscillatorType = 'sine') {
    const { ctx } = this, t = ctx.currentTime + after, osc = ctx.createOscillator(), gain = ctx.createGain()
    osc.type = type; osc.frequency.setValueAtTime(from, t); osc.frequency.exponentialRampToValueAtTime(to, t + long)
    gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(level, t + 0.006); gain.gain.exponentialRampToValueAtTime(0.0008, t + long)
    osc.connect(gain); gain.connect(this.dry); gain.connect(this.room)
    osc.onended = () => { osc.disconnect(); gain.disconnect() }
    osc.start(t); osc.stop(t + long + 0.02)
  }
  /** Lots of tiny crackles. */
  private rustle(count: number, over: number, level: number, dry = true) {
    for (let i = 0; i < count; i++) this.burst({ level: level * between(0.3, 1), long: between(0.015, 0.06), from: between(1800, 6500), q: 1.6, after: Math.random() * over, attack: 0.002, dry })
  }

  setMuted(muted: boolean) { this.master.gain.setTargetAtTime(muted ? 0 : LOUD, this.ctx.currentTime, 0.05) }
  /** Stops the clock too, so nothing piles up while the tab is hidden or the game is paused. */
  setActive(active: boolean) { void (active ? this.ctx.resume() : this.ctx.suspend()).catch(() => {}) }

  /** A choice, or a button. */
  tap() { this.rustle(3, 0.05, 0.16) }
  /** A fingertip running along a crease, faster or slower. */
  zip(speed: number) { this.burst({ level: 0.1 + 0.2 * speed, long: 0.07, from: 1500 + 2600 * speed, to: 1900 + 3200 * speed, q: 2.4, attack: 0.012, dry: true }) }
  /** A flap turning over and being pressed flat. */
  crease() { this.rustle(9, 0.16, 0.2); this.burst({ level: 0.32, long: 0.13, from: 900, to: 2600, q: 1.1, after: 0.12, dry: true }) }
  turnOver() { this.rustle(16, 0.45, 0.16); this.burst({ level: 0.16, long: 0.5, from: 500, to: 1300, q: 0.7, attack: 0.2, dry: true }) }

  happen(what: Happening, strength: number) {
    if (what === 'throw') {
      this.burst({ level: 0.35 + 0.5 * strength, long: 0.35 + 0.3 * strength, from: 380, to: 1500 + 900 * strength, q: 0.9, attack: 0.07 })
      this.rustle(4, 0.08, 0.14)
    } else if (what === 'stall') this.rustle(12, 0.5, 0.13, false)
    else if (what === 'graze') { this.burst({ level: 0.13, long: 0.09, from: 2400, to: 1500, q: 1.2 }) }
    else if (what === 'skid') { this.burst({ level: 0.28 * strength + 0.1, long: 0.35 + 0.7 * strength, from: 2100, to: 620, q: 0.8, attack: 0.02 }); this.rustle(6, 0.4, 0.14, false) }
    else if (what === 'crumple') {
      this.tone(150, 70, 0.16, 0.35 * strength)
      this.burst({ level: 0.6 * strength, long: 0.16, from: 2200, to: 800, q: 0.6 }); this.rustle(26, 0.42, 0.34, false)
    } else if (what === 'snag') {
      this.burst({ level: 0.55, long: 0.34, from: 3600, to: 900, q: 0.8, attack: 0.03 })
      this.tone(196, 188, 0.5, 0.07, 0.03, 'triangle'); this.tone(311, 300, 0.35, 0.035, 0.03, 'triangle')
    } else if (what === 'shake') { for (let i = 0; i < 4; i++) this.burst({ level: 0.3 - i * 0.06, long: 0.11, from: 2600, to: 1300, q: 1, after: i * 0.09 }); this.rustle(8, 0.35, 0.18) }
    else if (what === 'land') { this.burst({ level: 0.13 * strength + 0.05, long: 0.12, from: 1300, to: 600, q: 0.8 }); this.rustle(3, 0.08, 0.1) }
  }

  update({ speed, stalled }: { speed: number; stalled: boolean }) {
    const t = this.ctx.currentTime, rush = clamp((speed - 2) / 9, 0, 1)
    this.air.gain.gain.setTargetAtTime(speed ? 0.025 + 0.24 * rush * rush : 0, t, 0.09)
    this.air.filter.frequency.setTargetAtTime(480 + 1500 * rush, t, 0.12)
    // Wings flapping about.
    this.flap.gain.gain.setTargetAtTime(stalled ? 0.09 + 0.08 * Math.sin(t * 90) : 0, t, 0.02)
    if (t < this.next) return
    this.next = t + between(9, 26)
    if (Math.random() < 0.45) { this.tone(95, 60, 0.3, 0.09); this.burst({ level: 0.05, long: 0.25, from: 400, to: 200, q: 0.7 }) } // A door, somewhere.
    else { const f = between(2300, 3000), n = Math.floor(between(2, 5)); for (let i = 0; i < n; i++) this.tone(f * between(0.95, 1.15), f * between(0.8, 1.2), between(0.05, 0.13), 0.011, i * 0.16) } // A bird outside.
  }
  dispose() { void this.ctx.close() }
}
