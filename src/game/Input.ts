import { clamp } from '../sim/Noise.ts'

const LEFT = ['ArrowLeft', 'KeyA'], RIGHT = ['ArrowRight', 'KeyD'], HOLD = ['Space', 'ArrowUp', 'KeyW']
/** Degrees of tilt ignored around level, and degrees for a full turn. It only takes a gentle lean. */
const LEVEL = 2
const TIPPED = 16
/** The share of the window's width the mouse moves for a full turn. */
const SWING = 0.22

/** How far a device leans to the right, in degrees, as seen on a screen rotated by `angle`. */
export function lean(beta: number, gamma: number, angle = 0) {
  const r = Math.PI / 180, a = angle * r
  // Gravity in the device's axes, then turned to match the screen.
  const x = Math.cos(beta * r) * Math.sin(gamma * r), y = -Math.sin(beta * r)
  return Math.asin(clamp(x * Math.cos(a) - y * Math.sin(a), -1, 1)) / r
}
/** Degrees away from level to -1 to 1. */
export const tipped = (degrees: number) => Math.sign(degrees) * clamp((Math.abs(degrees) - LEVEL) / (TIPPED - LEVEL), 0, 1)

export interface Actions {
  /** A finger, the mouse or the space bar goes down, moves or comes up. Keys have no position. */
  press(at?: { x: number; y: number }): void
  move(at: { x: number; y: number }): void
  release(): void
  /** The press was taken away, by a phone call or by switching window. */
  cancel(): void
  pause(): void
  mute(): void
  photo(): void
  again(): void
  tilt(on: boolean): void
}

/** Hold to lift the nose. Steer with the keys, the mouse, two buttons or by leaning the device. */
export class Input {
  private keys = new Set<string>()
  private pointer?: number
  private buttons = new Map<number, number>()
  private mouse?: { from: number; now: number }
  private leaning?: number
  /** The lean that counts as level: however the device is being held. */
  private rest?: number
  private act: Actions
  private controller = new AbortController()

  constructor(surface: HTMLElement, left: HTMLElement, right: HTMLElement, act: Actions) {
    this.act = act
    const options = { signal: this.controller.signal }
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement
      if (e.code === 'KeyP' || e.code === 'Escape') { if (!e.repeat) act.pause() }
      else if (e.code === 'KeyM') { if (!e.repeat) act.mute() }
      else if (e.code === 'KeyC') { if (!e.repeat) act.photo() }
      else if (e.code === 'KeyN') { if (!e.repeat) act.again() }
      // The arrows and the space bar already work the choices and whichever button has the focus.
      else if (!typing && [...LEFT, ...RIGHT, ...HOLD].includes(e.code)) {
        e.preventDefault()
        if (this.keys.has(e.code)) return
        this.keys.add(e.code)
        if (HOLD.includes(e.code)) act.press()
      }
    }, options)
    addEventListener('keyup', e => { if (this.keys.delete(e.code) && HOLD.includes(e.code)) act.release() }, options)
    addEventListener('blur', () => this.drop(), options)
    document.addEventListener('visibilitychange', () => document.hidden && this.drop(), options)

    surface.addEventListener('pointerdown', e => {
      if (this.pointer !== undefined || e.button) return
      try { surface.setPointerCapture(e.pointerId) } catch { /* It has already gone. */ }
      this.pointer = e.pointerId
      act.press({ x: e.clientX, y: e.clientY })
    }, options)
    surface.addEventListener('pointermove', e => { if (this.pointer === e.pointerId) act.move({ x: e.clientX, y: e.clientY }) }, options)
    surface.addEventListener('pointerup', e => { if (this.pointer === e.pointerId) { this.pointer = undefined; act.release() } }, options)
    for (const type of ['pointercancel', 'lostpointercapture'] as const) surface.addEventListener(type, e => { if (this.pointer === e.pointerId) { this.pointer = undefined; act.cancel() } }, options)
    surface.addEventListener('contextmenu', e => e.preventDefault(), options)
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') this.mouse = { from: this.mouse?.from ?? e.clientX, now: e.clientX } }, options)

    for (const [button, way] of [[left, -1], [right, 1]] as const) {
      button.addEventListener('pointerdown', e => { e.preventDefault(); try { button.setPointerCapture(e.pointerId) } catch { /* It has already gone. */ } this.buttons.set(e.pointerId, way) }, options)
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) button.addEventListener(type, e => this.buttons.delete(e.pointerId), options)
      button.addEventListener('contextmenu', e => e.preventDefault(), options)
    }
    // iPad Safari ignores user-scalable=no.
    for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, e => e.preventDefault(), { ...options, passive: false })
  }

  private read = (e: DeviceOrientationEvent) => {
    if (e.beta === null || e.gamma === null) return
    const now = lean(e.beta, e.gamma, screen.orientation?.angle ?? Number((window as { orientation?: number }).orientation ?? 0)), first = this.leaning === undefined
    this.rest ??= now
    this.leaning = tipped(now - this.rest)
    if (first) this.act.tilt(true)
  }
  get tilting() { return this.leaning !== undefined }
  /** Call this from a tap, because that's when iOS asks for permission. The first reading turns tilt on, so without a sensor it stays off. */
  async tiltOn() {
    if (this.tilting) return
    const D = window.DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> } | undefined
    if (D?.requestPermission && await D.requestPermission().catch(() => 'denied') !== 'granted') return
    this.rest = undefined
    addEventListener('deviceorientation', this.read, { signal: this.controller.signal })
  }
  tiltOff() {
    removeEventListener('deviceorientation', this.read)
    this.leaning = undefined
    this.act.tilt(false)
  }
  /** Takes however the device is held next, and wherever the mouse is now, as straight on. */
  level() { this.rest = undefined; if (this.leaning) this.leaning = 0; if (this.mouse) this.mouse.from = this.mouse.now }

  get hold() { return this.pointer !== undefined || HOLD.some(k => this.keys.has(k)) }
  get steer() {
    const down = (keys: string[]) => Number(keys.some(k => this.keys.has(k)))
    const pressed = down(RIGHT) - down(LEFT) + [...this.buttons.values()].reduce((a, b) => a + b, 0)
    if (pressed) return clamp(pressed, -1, 1)
    if (this.leaning !== undefined) return this.leaning
    if (!this.mouse) return 0
    const off = (this.mouse.now - this.mouse.from) / (innerWidth * SWING)
    return Math.sign(off) * clamp((Math.abs(off) - 0.08) / 0.92, 0, 1)
  }
  /** Lets go of everything. */
  drop() {
    const held = this.hold
    this.keys.clear(); this.buttons.clear(); this.pointer = undefined
    if (held) this.act.cancel()
  }
  dispose() { this.controller.abort() }
}
