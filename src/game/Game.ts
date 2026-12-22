import { NoToneMapping, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import { DESIGNS, DESIGN_IDS } from '../sim/Designs.ts'
import type { DesignId } from '../sim/Designs.ts'
import { STEP } from '../sim/Flight.ts'
import type { Pose } from '../sim/Flight.ts'
import { HALL, HOOPS, START, sunAt } from '../sim/Hall.ts'
import { clamp, lerp, smooth } from '../sim/Noise.ts'
import { Play } from '../sim/Play.ts'
import { HallView, MAT, SKY } from './HallView.ts'
import { Input } from './Input.ts'
import { PAPERS, PAPER_IDS, sheet } from './Papers.ts'
import type { PaperId } from './Papers.ts'
import { PlaneView, portraits } from './PlaneView.ts'
import { Sound, readMuted, saveMuted } from './Sound.ts'
import { Trail } from './Trail.ts'

export interface Options { plane?: DesignId; paper?: PaperId; /** Where to start instead of at the paper. */ at?: 'fold' | 'hand' | 'air' | 'net'; stats: boolean }
type State = 'making' | 'folding' | 'playing' | 'paused'
/** Where the camera is, what it looks at, and where that sits on the screen. */
interface Shot { eye: Vector3; at: Vector3; fov: number; roll: number; /** The middle of the picture, in pixels from the middle of the screen. */ dx: number; dy: number }

const KEY = 'whoosh:plane'
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt)
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
/** Seconds for one fold when you watch, and the parts of a crease that have to be swiped. */
const FOLD = 0.62
const PARTS = 18
/** Seconds for the camera to move between scenes. */
const MOVE = 1.5
/** Seconds of holding the space bar for the hardest throw. */
const CHARGE = 0.9
/** Seconds before the buttons fade while you fly. */
const QUIET = 2.5
const SHEET: Pose = { x: START.x, y: MAT + 0.0008, z: START.z, heading: START.heading, pitch: 0, bank: 0 }
const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const mix = (a: Pose, b: Pose, t: number): Pose => ({
  x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), heading: a.heading + wrap(b.heading - a.heading) * t, pitch: lerp(a.pitch, b.pitch, t), bank: lerp(a.bank, b.bank, t),
})
const v = new Vector3(), w = new Vector3()

export class Game {
  readonly renderer: WebGLRenderer
  readonly play: Play
  state: State = 'making'
  sound?: Sound
  plane!: PlaneView
  private scene = new Scene()
  private camera = new PerspectiveCamera(40, 1, 0.03, 70)
  private hall: HallView
  private trails = [new Trail(), new Trail()]
  private input: Input
  private root: HTMLElement
  private design: DesignId
  private paper: PaperId
  private muted = readMuted()
  private calm = matchMedia('(prefers-reduced-motion: reduce)')
  private coarse = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch')

  /** The fold in progress: which stage, how far the paper has turned, and how far your finger says it should. */
  private stage = 0
  private turned = 0
  private want = 0
  private wait = 0
  private watching = false
  private parts = new Set<number>()
  private finger?: { x: number; y: number; moved: number; time: number }

  /** The throw in progress: where the finger went down, and how far back it is. */
  private grip?: { x: number; y: number }
  private charging = false
  private pull = 0
  /** How far back the plane looks, which follows the pull smoothly. */
  private drawn = 0
  /** The press that threw the plane is still down, so it doesn't lift the nose. */
  private spent = false
  private thrown = 0
  private flown = { hold: false, steer: false }

  /** Rises from the mat to your hand: 0 to 1. */
  private rise = 1
  private from?: Shot
  private moving = 1
  private shot?: Shot
  private view = { yaw: START.heading, y: 1.8, roll: 0, wide: 0 }
  private bend = { flex: 0, flutter: 0 }
  private free = { x: 0, y: 0, wide: 1, high: 1 }

  private pictured?: PaperId
  private shown = false
  private accumulator = 0
  private last = 0
  private clock = 0
  private quiet = 0
  private width = 1
  private height = 1
  private ratio: number
  private slow = { time: 0, frames: 0 }
  private stats?: HTMLElement
  private lock?: WakeLockSentinel
  private controller = new AbortController()

  constructor(root: HTMLElement, options: Options) {
    this.root = root
    const canvas = root.querySelector('canvas')!
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.toneMapping = NoToneMapping
    this.renderer.setClearColor(SKY, 1)
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = PCFShadowMap
    this.ratio = Math.min(devicePixelRatio, 2)
    if (this.coarse) root.classList.add('touched')

    const kept = readPlane()
    this.design = options.plane ?? kept.plane ?? 'dart'; this.paper = options.paper ?? kept.paper ?? 'lined'
    this.play = new Play(DESIGNS[this.design].trim)
    this.hall = new HallView(this.coarse)
    this.scene.add(this.hall.root, ...this.trails.map(t => t.mesh))
    this.choices()
    this.remake()

    const { signal } = this.controller, on = (id: string, act: () => void) => byId(id).addEventListener('click', () => { this.wake(); act() }, { signal })
    byId('choose').addEventListener('submit', e => { e.preventDefault(); this.wake(); this.start(false) }, { signal })
    on('watch', () => this.start(true)); on('finish', () => { this.watching = true; this.focusStage() })
    on('pause', () => this.pause()); on('resume', () => this.pause()); on('remake', () => this.make()); on('again', () => this.make())
    on('mute', () => this.mute()); on('photo', () => this.photo())
    on('tilt', () => { if (this.input.tilting) this.input.tiltOff(); else void this.input.tiltOn() })
    this.input = new Input(canvas, byId('left'), byId('right'), {
      press: at => this.press(at), move: at => this.move(at), release: () => this.release(), cancel: () => { this.finger = this.grip = undefined; this.charging = this.spent = false; this.pull = 0 },
      pause: () => this.pause(), mute: () => this.mute(), photo: () => { if (this.state === 'playing' || this.state === 'paused') this.photo() },
      again: () => { if (this.state === 'playing' || this.state === 'paused') this.make() },
      tilt: up => { byId('tilt').setAttribute('aria-pressed', String(up)); root.classList.toggle('needs-steer', this.coarse && !up); this.hint() },
    })
    root.classList.toggle('needs-steer', this.coarse)
    for (const type of ['pointermove', 'pointerdown', 'keydown'] as const) addEventListener(type, e => {
      this.quiet = 0
      if (e instanceof PointerEvent && e.pointerType === 'touch' && !this.coarse) { this.coarse = true; root.classList.add('touched'); root.classList.toggle('needs-steer', !this.input.tilting) }
    }, { signal, passive: true })
    document.addEventListener('visibilitychange', () => {
      this.sound?.setActive(!document.hidden && this.state !== 'paused')
      if (document.hidden && this.state === 'playing' && this.play.phase === 'flying') this.pause()
      if (!document.hidden) this.stayAwake()
    }, { signal })
    if (options.stats) { this.stats = document.createElement('output'); this.stats.className = 'stats'; root.append(this.stats) }
    byId('mute').setAttribute('aria-pressed', String(this.muted))

    const sizer = new ResizeObserver(() => { this.resize(); if (this.state === 'paused') this.draw(0) })
    sizer.observe(canvas); signal.addEventListener('abort', () => sizer.disconnect())
    this.resize()
    this.hint()
    if (options.at) this.jump(options.at)
    this.last = performance.now()
    this.renderer.setAnimationLoop(now => this.frame(now))
  }

  // Making

  private choices() {
    const papers = this.root.querySelector('.papers div')!, designs = this.root.querySelector('.designs div')!
    const option = (group: string, id: string, name: string, checked: boolean, body: HTMLElement) => {
      const label = document.createElement('label'), input = Object.assign(document.createElement('input'), { type: 'radio', name: group, value: id, checked })
      label.append(input, body)
      if (group === 'paper') { input.setAttribute('aria-label', name); label.title = name } else label.append(name)
      input.addEventListener('change', () => { if (group === 'paper') this.paper = id as PaperId; else this.design = id as DesignId; this.wake(); this.sound?.tap(); this.remake() }, { signal: this.controller.signal })
      return label
    }
    for (const id of PAPER_IDS) {
      const swatch = document.createElement('span'), paper = PAPERS[id]
      if ('ink' in paper) swatch.style.background = paper.ink
      else {
        // A corner of the real thing.
        const crop = document.createElement('canvas'), size = id === 'news' ? 420 : 190
        crop.width = 96; crop.height = 96
        crop.getContext('2d')!.drawImage(sheet(id), id === 'news' ? 60 : id === 'lined' ? 70 : 10, id === 'news' ? 190 : 110, size, size, 0, 0, 96, 96)
        swatch.style.backgroundImage = `url(${crop.toDataURL()})`
      }
      papers.append(option('paper', id, paper.name, id === this.paper, swatch))
    }
    for (const id of DESIGN_IDS) designs.append(option('design', id, DESIGNS[id].name, id === this.design, Object.assign(new Image(), { alt: '', width: 132, height: 92 })))
  }
  /** Lays out a fresh sheet of the chosen paper. */
  private remake() {
    if (this.plane?.design === this.design && this.stage === 0 && !this.turned) this.plane.setPaper(this.paper)
    else {
      this.plane?.dispose()
      this.plane = new PlaneView(this.design, this.paper)
      this.scene.add(this.plane.root)
    }
    this.play.trim = DESIGNS[this.design].trim
    this.stage = this.turned = this.want = this.wait = 0
    this.plane.fold(0, 0)
    this.set(SHEET)
    byId('about').textContent = `${DESIGNS[this.design].about}.`
    try { localStorage.setItem(KEY, `${this.design},${this.paper}`) } catch { /* Storage may be disabled. */ }
  }
  private make() {
    if (this.state === 'making') return
    this.sound?.setActive(true); this.sound?.turnOver()
    this.go('making', true)
    this.trails.forEach(t => t.clear())
    this.turned = 1 // So that it lays out a new sheet.
    this.remake()
    this.play.restart(); this.play.crumple = 0
    this.hall.focus(this.plane.root)
  }
  /** Folds the plane, by hand or by itself. */
  private start(watching: boolean) {
    // Ask now: iOS only allows it during a tap, and the throw is a drag.
    if (this.coarse) void this.input.tiltOn()
    this.watching = watching
    this.go('folding')
    ;(document.activeElement as HTMLElement | null)?.blur()
    this.focusStage()
  }
  private focusStage() { this.want = this.watching || this.kind === 'turn' ? 1 : 0; this.parts.clear(); this.finger = undefined; byId('finish').hidden = this.watching; this.hint() }
  private get kind() { return this.plane.folding.stages[this.stage]!.kind }

  private folds(dt: number) {
    const { folding } = this.plane
    if (this.wait > 0) { this.wait -= dt; return }
    if (this.want > this.turned) {
      if (this.kind === 'turn' && !this.turned) this.sound?.turnOver()
      // A finger is followed closely. Anything else turns at a steady pace.
      const auto = this.watching || this.kind === 'turn' || this.want === 1
      this.turned = auto ? Math.min(this.want, this.turned + dt / FOLD) : this.turned + (this.want - this.turned) * ease(16, dt)
    }
    const t = this.kind === 'flap' || this.kind === 'turn' ? smooth(0, 1, this.turned) : smooth(-0.1, 1, this.turned)
    this.plane.fold(this.stage, this.turned >= 1 ? 1 : t)
    if (this.turned < 1) return
    if (this.kind !== 'turn') this.sound?.crease()
    this.turned = 0; this.wait = 0.14
    if (++this.stage < folding.stages.length) return this.focusStage()
    this.stage--
    this.finished()
  }
  private finished() {
    this.plane.finish()
    this.play.restart()
    this.rise = 0
    this.view.yaw = START.heading; this.view.y = 1.85; this.view.roll = 0
    this.hall.focus()
    this.go('playing', true)
  }

  // Pressing, dragging and holding

  private press(at?: { x: number; y: number }) {
    this.wake()
    if (this.state === 'folding') {
      if (at) { this.finger = { ...at, moved: 0, time: 0 }; this.swipe(at) } else if (!this.watching && this.kind !== 'turn' && this.wait <= 0) this.want = 1
    } else if (this.state === 'playing') {
      const { phase } = this.play
      if (phase === 'ready' && this.rise >= 1) { if (at) this.grip = at; else this.charging = true; this.pull = 0 } else this.play.tap()
    }
  }
  private move(at: { x: number; y: number }) {
    if (this.state === 'folding' && this.finger) this.swipe(at)
    // The length of the drag is all that counts, not its direction.
    if (this.grip && this.pull < 1) this.pull = clamp((Math.hypot(at.x - this.grip.x, at.y - this.grip.y) - 12) / clamp(Math.min(this.width, this.height) * 0.38, 110, 230), 0, 1)
  }
  private release() {
    this.finger = undefined; this.spent = false
    const ready = this.state === 'playing' && this.play.phase === 'ready' && (this.grip || this.charging), pull = this.pull
    this.grip = undefined; this.charging = false; this.pull = 0
    if (ready && pull >= 0.06) this.launch(pull)
  }
  private launch(power: number) {
    this.grip = undefined; this.charging = false; this.pull = 0
    this.spent = this.input.hold
    this.input.level()
    this.play.throw(power)
    this.thrown++
    this.trails.forEach(t => t.clear())
    this.hint()
  }
  /** Marks the parts of the crease that the finger has been along. */
  private swipe(at: { x: number; y: number }) {
    const last = this.finger!, line = this.crease()
    this.finger = { ...at, moved: last.moved + Math.hypot(at.x - last.x, at.y - last.y), time: last.time }
    if (!line || this.watching || this.wait > 0 || this.want >= 1) return
    const [a, b] = line, dx = b.x - a.x, dy = b.y - a.y, long = Math.hypot(dx, dy), near = Math.max(46, long * 0.2), steps = Math.ceil(Math.hypot(at.x - last.x, at.y - last.y) / 6) || 1
    for (let i = 0; i <= steps; i++) {
      const x = lerp(last.x, at.x, i / steps) - a.x, y = lerp(last.y, at.y, i / steps) - a.y, along = (x * dx + y * dy) / long / long, off = Math.abs(x * dy - y * dx) / long
      if (off < near && along > -0.12 && along < 1.12) this.parts.add(clamp(Math.floor(along * PARTS), 0, PARTS - 1))
    }
    const done = this.parts.size / PARTS
    this.want = done > 0.84 ? 1 : Math.max(this.want, done * 0.8)
  }
  /** The ends of the crease on the screen, in CSS pixels. */
  private crease() {
    if (this.state !== 'folding') return
    const ends = this.plane.folding.guide(this.stage, this.turned && this.kind !== 'flap' ? smooth(-0.1, 1, this.turned) : 0)
    return ends?.map(p => {
      v.set(...this.plane.local(p)).applyMatrix4(this.plane.root.matrixWorld).project(this.camera)
      return { x: (v.x + 1) / 2 * this.width, y: (1 - v.y) / 2 * this.height }
    }) as [{ x: number; y: number }, { x: number; y: number }] | undefined
  }

  // Everything around the game

  private go(state: State, travel = false) {
    this.state = state; this.root.dataset.state = state
    if (travel && this.shot) { this.from = { ...this.shot, eye: this.shot.eye.clone(), at: this.shot.at.clone() }; this.moving = 0 }
    this.quiet = 0
    this.space()
    this.hint()
    this.stayAwake()
  }
  /** Starts the sound. iOS only allows it during a press. */
  private wake() {
    try { this.sound ??= new Sound(this.muted); if (this.state !== 'paused') this.sound.setActive(true) } catch { /* Sound is optional. */ }
  }
  private pause() {
    if (this.state === 'paused') { this.go('playing'); this.input.level(); this.sound?.setActive(true); return }
    if (this.state !== 'playing') return
    this.input.drop(); this.grip = undefined; this.charging = false; this.pull = 0
    this.go('paused')
    this.root.classList.remove('quiet')
    this.sound?.setActive(false)
    void this.lock?.release()
    byId('resume').focus({ preventScroll: true })
  }
  private mute() {
    this.muted = !this.muted
    saveMuted(this.muted); this.sound?.setMuted(this.muted); byId('mute').setAttribute('aria-pressed', String(this.muted))
  }
  /** Saves the view. The lettering and buttons aren't on the canvas, so they stay out of the picture. */
  private photo() {
    // Draw the same frame again, because the browser empties the canvas once it has been shown.
    this.renderer.render(this.scene, this.camera)
    this.renderer.domElement.toBlob(blob => { if (blob) void save(blob) })
    const flash = this.root.querySelector('.flash')!
    flash.classList.add('on'); setTimeout(() => flash.classList.remove('on'), 60)
  }
  private stayAwake() {
    if (this.state !== 'playing' || (this.lock && !this.lock.released)) return
    navigator.wakeLock?.request('screen').then(lock => { this.lock = lock }, () => {})
  }
  private hint() {
    const { phase } = this.play, { coarse } = this
    let text = ''
    if (this.state === 'folding') {
      text = this.watching ? '' : this.kind === 'turn' ? 'Turn it over' : this.stage === 0 ? 'Swipe along the crease' : { flap: '', half: 'Fold it in half', wings: 'Now the wings', tips: 'Turn up the tips' }[this.kind]
    } else if (this.state === 'playing') {
      if (phase === 'ready' && this.rise >= 1 && this.drawn < 0.1 && this.thrown < 3) text = coarse ? 'Drag back and let go' : 'Drag back and let go, or hold Space'
      else if (phase === 'flying' && !(this.flown.hold && this.flown.steer) && this.thrown < 4) text = !this.flown.hold ? 'Hold to lift the nose' : this.input?.tilting ? 'Tilt to steer' : coarse ? 'Steer with the arrows' : 'Steer with the mouse or ← →'
      else if (phase === 'snagged' && this.play.since > 0.8) text = coarse ? 'Tap to shake it loose' : 'Click to shake it loose'
    }
    const hint = byId('hint')
    if (text && hint.textContent !== text) hint.textContent = text
    hint.classList.toggle('off', !text)
  }

  /** The part of the screen that's free for the paper. */
  private space() {
    const box = this.renderer.domElement.getBoundingClientRect(), panel = this.root.querySelector('.make .panel')!.getBoundingClientRect(), title = this.root.querySelector('.make header')!.getBoundingClientRect()
    const short = this.height < 520
    if (this.state !== 'making') this.free = { x: 0, y: short ? 8 : 64, wide: this.width, high: this.height - (short ? 74 : 190) }
    // On a short screen the title is beside the sheet instead of above the panel.
    else if (this.width > this.height) { const x = short ? title.right - box.left : 0; this.free = { x, y: 0, wide: panel.left - box.left - x, high: this.height } }
    else this.free = { x: 0, y: title.bottom - box.top, wide: this.width, high: panel.top - title.bottom }
  }
  private resize() {
    const { clientWidth, clientHeight } = this.renderer.domElement
    if (!clientWidth || !clientHeight) return
    this.width = clientWidth; this.height = clientHeight
    this.renderer.setPixelRatio(Math.min(this.ratio, 2560 / this.width))
    this.renderer.setSize(this.width, this.height, false)
    this.camera.aspect = this.width / this.height
    byId('guide').setAttribute('viewBox', `0 0 ${this.width} ${this.height}`)
    this.space()
  }
  /** Draws fewer pixels if the device can't keep up. */
  private pace(ms: number) {
    const s = this.slow
    if (ms > 250) { s.time = s.frames = 0; return }
    s.time += ms; s.frames++
    if (s.time < 3000) return
    if (s.time / s.frames > 21 && this.ratio > 1) { this.ratio = Math.max(1, this.ratio - 0.25); this.resize() }
    s.time = s.frames = 0
  }

  // Every frame

  private frame(now: number) {
    const ms = now - this.last, dt = Math.min(0.1, ms / 1000)
    this.last = now
    if (this.state === 'paused') return
    this.pace(ms)
    if (this.state === 'folding') this.folds(dt)
    if (this.state === 'playing') this.playing(dt)
    else this.sound?.update({ speed: 0, stalled: false })
    this.draw(dt)
    if (this.stats) {
      const { triangles, calls } = this.renderer.info.render, f = this.play.flight, p = this.play.pose
      this.stats.textContent = `${(1000 / ms).toFixed(0)} fps  ${this.renderer.domElement.width}×${this.renderer.domElement.height}  ${(triangles / 1000).toFixed(0)}k tris  ${calls} calls\n`
        + `${this.play.phase}  ${f ? f.speed.toFixed(1) : 0} m/s  ${p.y.toFixed(1)} m up  ${f?.stalled ? 'stalled' : ''}`
    }
  }
  private playing(dt: number) {
    const { play, input } = this
    this.rise = Math.min(1, this.rise + dt / MOVE)
    if (this.charging) this.pull = Math.min(1, this.pull + dt / CHARGE)
    this.drawn += (this.pull - this.drawn) * ease(play.phase === 'ready' ? 18 : 30, dt)
    // All the way back, and it goes.
    if (this.pull >= 1 && this.drawn > 0.96) this.launch(1)
    const hold = input.hold && !this.spent
    this.accumulator += dt
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP
      play.step(hold, input.steer)
      if (play.phase !== 'flying') continue
      if (hold && play.since > 0.3) this.flown.hold = true
      if (Math.abs(input.steer) > 0.3) this.flown.steer = true
      const f = play.flight!, strength = smooth(2.5, 8, f.speed) * (f.stalled ? 0.3 : 1)
      this.set(play.pose)
      this.plane.tips.forEach((tip, i) => this.trails[i]!.add(v.set(...tip).applyMatrix4(this.plane.root.matrixWorld), strength))
    }
    for (const { type, strength } of play.read()) {
      this.sound?.happen(type, strength)
      const blink = this.root.querySelector('.blink')!
      if (type === 'leave') blink.classList.add('on')
      if (type === 'back') { blink.classList.remove('on'); this.cut() }
    }
    if (play.phase !== 'flying') this.trails.forEach(t => t.add(t.mesh.visible ? v.copy(this.plane.root.position) : v, 0))
    const flying = play.phase === 'flying'
    this.sound?.update({ speed: flying ? play.flight!.speed : 0, stalled: flying && play.flight!.stalled > 0 })
    this.quiet += dt
    this.root.classList.toggle('quiet', flying && this.quiet > QUIET)
    this.hint()
    const power = byId('power')
    power.classList.toggle('on', play.phase === 'ready' && this.drawn > 0.02)
    ;(power.firstElementChild as HTMLElement).style.transform = `scaleX(${this.drawn.toFixed(3)})`
  }
  /** Back at the start without travelling there. */
  private cut() {
    this.trails.forEach(t => t.clear())
    this.view.yaw = START.heading; this.view.y = 1.85; this.view.roll = 0
    this.moving = 1; this.shot = undefined
  }

  /** Puts the plane somewhere. */
  private set(p: Pose) {
    const { root } = this.plane
    root.position.set(p.x, p.y, p.z)
    root.rotation.set(p.pitch, -p.heading - Math.PI / 2, -p.bank, 'YXZ')
    root.updateMatrixWorld()
  }

  private draw(dt: number) {
    const { play, plane, camera } = this
    this.clock += dt
    if (this.pictured !== this.paper) {
      this.pictured = this.paper
      const pictures = portraits(this.renderer, this.paper), images = this.root.querySelectorAll<HTMLImageElement>('.designs img')
      DESIGN_IDS.forEach((id, i) => { images[i]!.src = pictures[id] })
    }
    let pose = SHEET, aim = SHEET
    if (this.state === 'playing' || this.state === 'paused') {
      pose = play.between(this.accumulator / STEP)
      // The camera goes by where the plane will be, both while you pick it up and while you draw it back.
      aim = { ...pose }
      if (play.phase === 'ready' || play.phase === 'flying') {
        pose.x -= Math.cos(pose.heading) * this.drawn * 0.14; pose.z -= Math.sin(pose.heading) * this.drawn * 0.14
        pose.y += this.drawn * 0.03; pose.pitch += this.drawn * 0.13
      }
      // It lies on its keel.
      pose.y = Math.max(pose.y, plane.keel)
      if (this.rise < 1) pose = mix({ ...SHEET, y: 0.03 }, pose, smooth(0.05, 0.85, this.rise))
      const f = play.phase === 'flying' ? play.flight! : undefined
      this.bend.flex += ((f ? clamp((f.lift - 0.5) * 0.75 + Math.abs(f.bank) * 0.25, -0.3, 1.2) : 0.05) - this.bend.flex) * ease(9, dt)
      this.bend.flutter += ((f?.stalled ? 1 : play.phase === 'falling' || play.phase === 'dropping' ? 0.5 : f ? smooth(8, 13, f.speed) * 0.3 : 0) - this.bend.flutter) * ease(10, dt)
      plane.bend({ ...this.bend, crumple: play.crumple, time: this.clock })
      plane.sun.value = sunAt(pose.x, pose.y, pose.z)
      this.hall.below(pose.x, pose.y, pose.z, plane.folding.reach / 1000 * 2.6)
    } else { plane.sun.value = 1; this.hall.below(0, -1, 0, 1) }
    this.set(pose)
    this.hall.nets.forEach((net, i) => net.sway(i === play.hoop ? play.swing : 0, i === play.hoop && play.phase === 'snagged' ? smooth(0, 0.3, play.since) : 0))

    // The camera.
    const target = this.state === 'making' || this.state === 'folding' ? this.above() : this.behind(aim, dt)
    this.moving = Math.min(1, this.moving + dt / MOVE)
    if (this.from && this.moving < 1) {
      const t = smooth(0, 1, this.moving), { from } = this
      const up = lerp(from.eye.y, target.eye.y, smooth(0, 0.7, this.moving))
      target.eye.lerpVectors(from.eye, target.eye, t).y = up
      // Keep the plane in sight while you pick it up.
      if (this.rise < 1) from.at.lerp(plane.root.position, ease(8, dt))
      target.at.lerpVectors(from.at, target.at, this.rise < 1 ? smooth(0.55, 1, this.moving) : t)
      for (const k of ['fov', 'roll', 'dx', 'dy'] as const) target[k] = lerp(from[k], target[k], t)
    } else if (this.shot && (this.state === 'making' || this.state === 'folding')) {
      // Drift between one fold and the next.
      const k = ease(4.5, dt), { shot } = this
      target.eye.lerpVectors(shot.eye, target.eye, k); target.at.lerpVectors(shot.at, target.at, k)
      for (const key of ['fov', 'roll', 'dx', 'dy'] as const) target[key] = lerp(shot[key], target[key], k)
    }
    this.shot = target
    const forward = w.copy(target.at).sub(target.eye).normalize()
    camera.position.copy(target.eye)
    camera.up.set(0, 1, 0).applyAxisAngle(forward, target.roll)
    camera.lookAt(target.at)
    camera.fov = target.fov
    camera.setViewOffset(this.width, this.height, -target.dx, -target.dy, this.width, this.height)
    camera.updateMatrixWorld()
    this.trails.forEach(t => t.draw(camera.position))
    this.line()
    this.renderer.render(this.scene, camera)
    if (!this.shown) { this.shown = true; window.loaded(1); byId('splash').classList.add('gone') }
  }

  /** Over the paper, turning to the side once it stands up. */
  private above(): Shot {
    const { free } = this, { folding } = this.plane, stage = folding.stages[this.stage]!, fov = 34, up = ['half', 'wings', 'tips'].indexOf(stage.kind)
    const points = this.state === 'folding' ? folding.points(this.stage, this.turned).flat() : folding.points(0, 0).flat()
    let near = Infinity, far = -Infinity, wide = 0, high = 0
    for (const [x, y, z] of points) { near = Math.min(near, z); far = Math.max(far, z); wide = Math.max(wide, Math.abs(x)); high = Math.max(high, y) }
    const long = (far - near) / 1000, [, , z] = this.plane.local([0, 0, (near + far) / 2]), room = this.state === 'making' ? 1.16 : 1.32
    // The whole sheet has to fit in the free space, with a little to spare.
    const each = Math.max(long * room / free.high, Math.max(wide / 500, up >= 0 ? 0.16 : 0.18) * room / free.wide)
    const back = each * this.height / (2 * Math.tan(fov * Math.PI / 360))
    const at = new Vector3(0, up >= 0 ? high / 2600 : 0, z).applyMatrix4(this.plane.root.matrixWorld)
    // To the right, up and back, in the plane's own space.
    const way = up === 0 ? v.set(0.42, 1, 0.34) : up === 1 ? v.set(0.95, 0.78, 0.42) : up === 2 ? v.set(0.35, 1, 0.5) : v.set(0, 1, 0.1)
    const eye = way.normalize().multiplyScalar(back * (up >= 0 ? 1.12 : 1)).applyQuaternion(this.plane.root.quaternion).add(at).clone()
    return { eye, at, fov, roll: 0, dx: free.x + free.wide / 2 - this.width / 2, dy: free.y + free.high / 2 - this.height / 2 }
  }
  /** Behind the plane, easing after it so that it moves around the picture. */
  private behind(pose: Pose, dt: number): Shot {
    const { play, view } = this, { phase } = play, first = !this.shot, calm = this.calm.matches, narrow = smooth(1.1, 0.5, this.camera.aspect), f = play.flight
    if (phase === 'snagged' || phase === 'dropping' || phase === 'falling') return this.watch(pose, dt)
    const rush = phase === 'flying' ? smooth(5, 12, f!.speed) : 0, low = phase === 'sliding' || phase === 'resting' ? 1 : 0
    view.yaw += wrap(pose.heading - view.yaw) * (first ? 1 : ease(low ? 0.6 : phase === 'lifting' ? 6 : 2.7, dt))
    view.wide += (rush - view.wide) * ease(2.5, dt)
    view.roll += ((calm || phase !== 'flying' ? 0 : pose.bank * 0.2) - view.roll) * ease(3, dt)
    const back = 0.6 + narrow * 0.2 + (calm ? 0 : view.wide * 0.16) + low * 0.12, dx = Math.cos(view.yaw), dz = Math.sin(view.yaw)
    const height = pose.y + 0.16 + narrow * 0.05 + low * 0.22 - (phase === 'flying' ? Math.sin(f!.climb) * 0.34 : 0)
    view.y += (height - view.y) * (first ? 1 : ease(phase === 'flying' ? 7 : phase === 'lifting' ? 18 : 4, dt))
    const eye = this.inside(new Vector3(pose.x - dx * back, Math.max(view.y, 0.16), pose.z - dz * back))
    const ahead = low ? 0.1 : 1.7, at = new Vector3(pose.x + dx * ahead, pose.y + (low ? 0 : 0.06 + (phase === 'flying' ? Math.sin(f!.climb) * 0.7 : 0)), pose.z + dz * ahead)
    return { eye, at, fov: 52 + narrow * 14 + (calm ? 0 : view.wide * 9), roll: view.roll, dx: 0, dy: 0 }
  }
  /** Stays where it is and watches the plane fall, or moves in on the net. */
  private watch(pose: Pose, dt: number): Shot {
    const last = this.shot ?? this.behind({ ...pose }, 0), eye = last.eye.clone(), at = v.set(pose.x, pose.y, pose.z).clone()
    if (this.play.phase !== 'falling') {
      const hoop = HOOPS[this.play.hoop]!
      eye.lerp(w.set(hoop.x + hoop.face * 0.95, hoop.y + 0.34, hoop.z + 0.62), ease(2.4, dt))
      at.lerp(w.set(hoop.x, hoop.y - 0.06, hoop.z), this.play.phase === 'snagged' ? 0.8 : 0)
    } else {
      // Keep far enough away to see it.
      const away = w.copy(eye).sub(at), near = away.length()
      eye.addScaledVector(away.normalize(), (0.8 - near) * ease(near < 0.8 ? 5 : 1.8, dt))
    }
    return { eye: this.inside(eye), at: last.at.clone().lerp(at, ease(6, dt)), fov: lerp(last.fov, 54, ease(3, dt)), roll: last.roll * (1 - ease(3, dt)), dx: 0, dy: 0 }
  }
  private inside(p: Vector3) {
    const side = HALL.wide / 2 - 0.25
    return p.set(clamp(p.x, 0.25, HALL.long - 0.25), clamp(p.y, 0.12, 7.2), clamp(p.z, -side, side))
  }
  /** The dashed line over the crease that comes next. */
  private line() {
    const guide = byId('guide'), ends = !this.watching && this.want < 1 && this.wait <= 0 ? this.crease() : undefined
    guide.classList.toggle('on', !!ends)
    if (!ends) return
    const [a, b] = ends, dot = guide.querySelector('circle')!
    for (const l of guide.querySelectorAll('line')) { l.setAttribute('x1', a.x.toFixed(1)); l.setAttribute('y1', a.y.toFixed(1)); l.setAttribute('x2', b.x.toFixed(1)); l.setAttribute('y2', b.y.toFixed(1)) }
    // It shows the way until you start.
    const t = this.parts.size ? this.want / 0.8 : this.calm.matches ? 0 : smooth(0.1, 0.8, this.clock * 0.55 % 1)
    dot.setAttribute('cx', lerp(a.x, b.x, t).toFixed(1)); dot.setAttribute('cy', lerp(a.y, b.y, t).toFixed(1))
    dot.style.opacity = this.finger && this.parts.size ? '0' : '1'
    if (this.finger) {
      const { finger } = this
      finger.time += 1 / 60
      if (finger.moved > 26) { if (this.parts.size) this.sound?.zip(clamp(finger.moved / finger.time / 1800, 0, 1)); finger.moved = 0; finger.time = 0 }
    }
  }

  /** Skips ahead, for development. */
  private jump(to: NonNullable<Options['at']>) {
    if (to === 'fold') return this.start(false)
    this.stage = this.plane.folding.stages.length - 1
    this.finished(); this.rise = this.moving = 1; this.shot = undefined
    if (to === 'hand') return
    this.play.throw(0.8); this.thrown = 9
    if (to === 'net') Object.assign(this.play.flight!, { x: HOOPS[1].x - 0.6, y: 3, z: 0.05, heading: 0, climb: 0 })
    else Object.assign(this.play.flight!, { x: 9, y: 3.2, z: -4.2, heading: 0.25, climb: 0 })
  }

  dispose() {
    this.controller.abort(); this.renderer.setAnimationLoop(null)
    this.input.dispose(); this.sound?.dispose(); void this.lock?.release(); this.stats?.remove(); this.plane.dispose(); this.renderer.dispose()
    for (const group of this.root.querySelectorAll('fieldset div')) group.replaceChildren()
  }
}

function readPlane(): { plane?: DesignId; paper?: PaperId } {
  try {
    const [plane, paper] = (localStorage.getItem(KEY) ?? '').split(',')
    return { plane: DESIGN_IDS.find(id => id === plane), paper: PAPER_IDS.find(id => id === paper) }
  } catch { return {} }
}
async function save(blob: Blob) {
  const file = new File([blob], 'whoosh.png', { type: blob.type })
  // On an iPhone or iPad only the share sheet can save to Photos.
  if ('standalone' in navigator && navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }) } catch (error) { if ((error as Error).name === 'AbortError') return }
  }
  const url = URL.createObjectURL(file)
  Object.assign(document.createElement('a'), { href: url, download: file.name }).click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
