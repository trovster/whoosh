import { clamp, lerp, smooth } from './Noise.ts'
import type { Trim } from './Designs.ts'
import { Flight, STEP } from './Flight.ts'
import type { Pose } from './Flight.ts'
import { HALL, HAND, HOOPS, SIZE, START, standAt, touch } from './Hall.ts'

/**
 * ready → flying, and then one of three endings:
 * the floor: sliding → resting → lifting → ready, from where it lies
 * a wall: falling → ready, from the start
 * a net: snagged → dropping → ready, from the start
 */
export type Phase = 'ready' | 'flying' | 'sliding' | 'resting' | 'lifting' | 'falling' | 'snagged' | 'dropping'
export type Happening = 'throw' | 'stall' | 'graze' | 'skid' | 'crumple' | 'snag' | 'shake' | 'land' | 'leave' | 'back'
/** Seconds from a crash, or from leaving the net, until you're back at the start. */
const BACK = 1.5
const LEAVE = 0.28
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const POSE = ['x', 'y', 'z', 'heading', 'pitch', 'bank'] as const
const copy = ({ x, y, z, heading, pitch, bank }: Pose): Pose => ({ x, y, z, heading, pitch, bank })

/** One plane, from the hand to wherever it ends up and back. */
export class Play {
  phase: Phase = 'ready'
  /** Seconds in this phase. */
  since = 0
  pose: Pose
  flight?: Flight
  trim: Trim
  spot = { ...START }
  /** 0 smooth to 1 with its nose crushed. */
  crumple = 0
  /** The net it's in, and how far that is swinging. */
  hoop = 0
  swing = 0
  private swinging = 0
  private previous: Pose
  private speed = 0
  private spin = 0
  private fall = { x: 0, y: 0, z: 0 }
  private from: Pose
  /** What has happened since the last look, for the sounds. */
  private news: { type: Happening; strength: number }[] = []

  constructor(trim: Trim) {
    this.trim = trim
    this.pose = this.held()
    this.previous = this.from = copy(this.pose)
  }
  private held(): Pose { return { x: this.spot.x, y: HAND, z: this.spot.z, heading: this.spot.heading, pitch: 0.12, bank: 0 } }
  private go(phase: Phase) { this.phase = phase; this.since = 0; this.from = copy(this.pose) }
  private tell(type: Happening, strength = 1) { this.news.push({ type, strength }) }
  /** Everything that has happened since this was last called. */
  read() { const news = this.news; this.news = []; return news }

  /** Back in the hand at the start. */
  restart() {
    this.spot = { ...START }
    this.flight = undefined
    this.pose = this.held(); this.previous = copy(this.pose)
    this.go('ready')
  }
  throw(power: number) {
    if (this.phase !== 'ready') return
    this.crumple = 0
    this.flight = new Flight(this.trim, { ...this.spot, y: HAND }, power)
    this.pose = copy(this.flight)
    this.go('flying')
    this.tell('throw', power)
  }
  /** Shakes the plane out of the net, or skips the wait. */
  tap() {
    if (this.phase === 'snagged' && this.since > 0.35) {
      this.swinging += 5
      this.fall = { x: HOOPS[this.hoop]!.face * 0.3, y: -0.4, z: 0.25 }; this.spin = 2.2
      this.go('dropping'); this.tell('shake')
    } else if (this.phase === 'falling' || this.phase === 'dropping') this.since = Math.max(this.since, BACK - LEAVE)
    else if (this.phase === 'resting') this.since = 1
  }

  step(hold: boolean, steer: number, dt = STEP) {
    this.previous = copy(this.pose)
    this.since += dt
    // The net swings like a pendulum, and never quite settles while something hangs in it.
    this.swinging += (-60 * this.swing - 1.5 * this.swinging) * dt
    this.swing += this.swinging * dt
    if (this.phase === 'ready' || this.phase === 'lifting') this.crumple = Math.max(0, this.crumple - dt * 1.6)
    this[this.phase](hold, steer, dt)
  }

  private ready() {
    const p = this.held(), t = this.since
    this.pose = { ...p, y: p.y + 0.008 * Math.sin(t * 1.7), bank: 0.03 * Math.sin(t * 1.1), pitch: p.pitch + 0.015 * Math.sin(t * 1.4) }
  }
  private flying(hold: boolean, steer: number, dt: number) {
    const f = this.flight!, before = f.stalls
    f.step(hold, steer, dt)
    this.pose = copy(f)
    if (f.stalls > before) this.tell('stall')
    const v = f.velocity, hit = touch(f, v)
    if (!hit) return
    if (hit.on === 'floor') {
      this.pose.y = Math.max(0.012, f.y)
      this.speed = f.speed; this.spin = f.bank * 1.2 + 0.25 * Math.sin(f.x * 7)
      this.go('sliding'); this.tell('skid', clamp(f.speed / 8, 0.2, 1))
    } else if (hit.on === 'net') {
      this.hoop = hit.hoop; this.swinging = clamp(f.speed / 3, 1, 3.5)
      this.go('snagged'); this.tell('snag', clamp(f.speed / 8, 0.3, 1))
    } else if (hit.graze) {
      f.graze(hit.normal.x, hit.normal.z)
      this.tell('graze')
    } else {
      const { x, y, z } = hit.normal, into = v.x * x + v.y * y + v.z * z
      this.fall = { x: (v.x - into * x) * 0.3 + x * 0.7, y: Math.min(0.6, v.y * 0.2 + 0.4), z: (v.z - into * z) * 0.3 + z * 0.7 }
      this.spin = f.bank > 0 ? 3 : -3
      this.crumple = clamp(-into / 7, 0.45, 1)
      this.go('falling'); this.tell('crumple', this.crumple)
    }
  }
  private inside() {
    const p = this.pose, side = HALL.wide / 2 - SIZE
    p.x = clamp(p.x, SIZE, HALL.long - SIZE); p.z = clamp(p.z, -side, side)
  }
  private sliding(_: boolean, __: boolean | number, dt: number) {
    const p = this.pose
    p.x += Math.cos(this.from.heading) * this.speed * dt; p.z += Math.sin(this.from.heading) * this.speed * dt
    p.heading += this.spin * this.speed * 0.25 * dt
    p.y += (0.012 - p.y) * ease(12, dt); p.pitch += (0 - p.pitch) * ease(9, dt); p.bank += (0.14 * Math.sign(this.spin) - p.bank) * ease(8, dt)
    this.inside()
    this.speed -= (2.2 + this.speed * 1.1) * dt
    if (this.speed <= 0) { this.go('resting'); this.tell('land', 0.4) }
  }
  private resting() {
    if (this.since < 0.55) return
    this.spot = standAt(this.pose.x, this.pose.z)
    this.go('lifting')
  }
  private lifting() {
    const to = this.held(), t = smooth(0, 0.9, this.since), { from } = this
    for (const k of POSE) this.pose[k] = lerp(from[k], to[k], t)
    this.pose.heading = from.heading + wrap(to.heading - from.heading) * t
    if (this.since < 0.9) return
    this.pose = to; this.go('ready')
  }
  /** Flutters down like a dropped sheet. */
  private falling(_: boolean, __: number, dt: number) {
    const p = this.pose, v = this.fall, t = this.since
    if (p.y > 0.03) {
      v.y += (-1.9 - v.y) * ease(2.6, dt); v.x *= 1 - 1.2 * dt; v.z *= 1 - 1.2 * dt
      p.x += (v.x + Math.sin(t * 6) * 0.35) * dt; p.y = Math.max(0.03, p.y + v.y * dt); p.z += (v.z + Math.cos(t * 5) * 0.35) * dt
      p.heading += this.spin * dt; p.bank += (0.7 * Math.sin(t * 7) - p.bank) * ease(6, dt); p.pitch += (-0.35 + 0.4 * Math.sin(t * 5) - p.pitch) * ease(5, dt)
      this.inside()
      if (p.y === 0.03) this.tell('land', 0.6)
    } else { p.bank += (0.12 - p.bank) * ease(12, dt); p.pitch += (0 - p.pitch) * ease(12, dt) }
    if (t - dt < BACK - LEAVE && t >= BACK - LEAVE) this.tell('leave')
    if (t >= BACK) { this.restart(); this.tell('back') }
  }
  private dropping(hold: boolean, steer: number, dt: number) { this.falling(hold, steer, dt) }
  private snagged(_: boolean, __: number, dt: number) {
    const h = HOOPS[this.hoop]!, p = this.pose, k = ease(11, dt)
    // Hanging by the nose, with the tail sticking out.
    p.x += (h.x + this.swing * 0.35 - p.x) * k; p.y += (h.y - 0.03 - p.y) * k; p.z += (h.z + this.swing * 0.2 - p.z) * k
    p.pitch += (-1.05 + this.swing * 0.6 - p.pitch) * k; p.bank += (0.35 + this.swing * 1.4 - p.bank) * k
    if (Math.abs(this.swinging) + Math.abs(this.swing) * 7.7 < 0.5) this.swinging += (this.swinging < 0 ? -1 : 1) * 0.9 * dt
  }

  /** The pose between the last two steps, for screens that don't refresh at 60 Hz. */
  between(alpha: number): Pose {
    const pose = copy(this.pose)
    for (const k of POSE) pose[k] = lerp(this.previous[k], this.pose[k], alpha)
    return pose
  }
}
