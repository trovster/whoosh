import { clamp, lerp } from './Noise.ts'
import type { Trim } from './Designs.ts'

export const STEP = 1 / 60
const G = 9.81
const RAD = Math.PI / 180
/** How hard the wing lifts with the nose left alone, held up, and stalled. */
const REST = 0.5
const HELD = 2.3
const STALLED = 0.15
/** The most the wing can lift, and the steepest it climbs. */
const MOST = 1.6
const STEEPEST = 42 * RAD
/** The gentlest throw, and how far up its nose points. */
export const TOSS = 3
const LOFT = 12 * RAD

/** Units are metres and radians. Heading 0 faces +x, and a right turn increases it towards +z. */
export interface Pose { x: number; y: number; z: number; heading: number; pitch: number; bank: number }
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)

/** A paper plane in still air. Drag is lowest at one best speed. Left alone it glides faster than that; held, it slows down towards a stall. */
export class Flight implements Pose {
  x: number
  y: number
  z: number
  heading: number
  bank = 0
  speed: number
  /** The angle of its path. The nose points a little above it. */
  climb = LOFT
  /** Seconds in the current stall, or 0. */
  stalled = 0
  stalls = 0
  lift = REST
  readonly trim: Trim

  constructor(trim: Trim, from: { x: number; y: number; z: number; heading: number }, power: number) {
    this.trim = trim
    this.x = from.x; this.y = from.y; this.z = from.z; this.heading = from.heading
    this.speed = lerp(TOSS, trim.throw, clamp(power, 0, 1))
  }
  get pitch() { return this.climb + (this.stalled ? 0.1 : 0.06 + 0.07 * (this.lift - REST)) }
  get velocity() {
    const flat = Math.cos(this.climb) * this.speed
    return { x: Math.cos(this.heading) * flat, y: Math.sin(this.climb) * this.speed, z: Math.sin(this.heading) * flat }
  }

  step(hold: boolean, steer: number, dt = STEP) {
    const { trim } = this
    this.bank += (clamp(steer, -1, 1) * trim.bank * RAD - this.bank) * ease(trim.roll, dt)
    const pace = this.speed / trim.best, wind = pace * pace
    if (!this.stalled && pace < trim.stall) { this.stalled = dt; this.stalls++ }
    else if (this.stalled) this.stalled = this.stalled > 0.3 && pace > 1.08 ? 0 : this.stalled + dt

    const want = this.stalled ? STALLED : hold ? HELD : REST
    this.lift += (want - this.lift) * ease(want > this.lift ? 2.4 : 5, dt)
    // Lift, in multiples of the plane's own weight.
    let load = Math.min(wind * this.lift, MOST)
    if (!this.stalled) {
      // The tail settles it back onto its glide, and stops it from looping.
      if (!hold) load -= 1.5 * (this.climb + Math.atan(1.25 / trim.glide)) * Math.min(1, wind)
      const steep = this.climb / STEEPEST - 0.5
      if (steep > 0) load = Math.min(load, Math.cos(this.climb) * (1 - steep * 2))
    }
    this.climb = Math.max(-60 * RAD, this.climb + G * (load - Math.cos(this.climb)) / Math.max(this.speed, 1.5) * dt)
    const drag = G / (2 * trim.glide) * (wind + Math.max(0, load) ** 2 / Math.max(wind, 0.3))
    this.speed = Math.max(1, this.speed + (-G * Math.sin(this.climb) - drag) * dt)
    // A real plane turns wider the faster it goes. This one stops widening at a fast glide, because the hall is only so big.
    this.heading += G * Math.tan(this.bank) / clamp(this.speed, 2, trim.best * 1.4) * dt
    const v = this.velocity
    this.x += v.x * dt; this.y += v.y * dt; this.z += v.z * dt
  }

  /** Slides along a wall instead of hitting it. (nx, nz) points away from the wall. */
  graze(nx: number, nz: number) {
    const v = this.velocity, into = v.x * nx + v.z * nz
    if (into >= 0) return
    this.heading = Math.atan2(v.z - into * nz + nz * 0.25, v.x - into * nx + nx * 0.25)
    this.bank *= 0.5
    this.speed *= 0.97
  }
}
