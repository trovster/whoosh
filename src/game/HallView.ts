import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, DirectionalLight, DoubleSide, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, Object3D, PlaneGeometry, Quaternion, SRGBColorSpace, Vector3,
} from 'three'
import type { Material } from 'three'
import { mulberry32 } from '../sim/Noise.ts'
import { HALL, HOOPS, LINTEL, RING, SILL, SOLIDS, START, SUN, WINDOWS } from '../sim/Hall.ts'
import type { Box } from '../sim/Hall.ts'

const SIDE = HALL.wide / 2
const C = {
  boards: ['#d9a15c', '#d49a54', '#dda765', '#cf944f'], mint: '#a9d8c4', mintDark: '#8fc5b0', brick: '#c96f55', brickDark: '#b9614a', cream: '#f3ead2', wood: '#b57b46', woodDark: '#94602f',
  roof: '#e6efe2', steel: '#6f9d93', white: '#fbf7ea', orange: '#ef7f3f', line: '#fdf6e3', blue: '#3f8fc4', red: '#d4553f', slate: '#33454d', yellow: '#f2c14b',
}
export const SKY = '#d6f1ea'

/** Collects flat-coloured shapes into one mesh. */
class Shapes {
  private at: number[] = []
  private paint: number[] = []
  private colour = new Color()
  /** A triangle or a four-sided face, anticlockwise from the front. */
  face(colour: string, ...p: [number, number, number][]) {
    this.colour.set(colour)
    for (let i = 1; i + 1 < p.length; i++) for (const v of [p[0]!, p[i]!, p[i + 1]!]) { this.at.push(...v); this.paint.push(this.colour.r, this.colour.g, this.colour.b) }
    return this
  }
  box([a, b, c, d, e, f]: Box, colour: string, top = colour) {
    return this.face(colour, [b, c, f], [b, c, e], [b, d, e], [b, d, f]).face(colour, [a, c, e], [a, c, f], [a, d, f], [a, d, e])
      .face(top, [a, d, f], [b, d, f], [b, d, e], [a, d, e]).face(colour, [a, c, e], [b, c, e], [b, c, f], [a, c, f])
      .face(colour, [a, c, f], [b, c, f], [b, d, f], [a, d, f]).face(colour, [b, c, e], [a, c, e], [a, d, e], [b, d, e])
  }
  /** A straight bar between two points. */
  bar(from: [number, number, number], to: [number, number, number], thick: number, colour: string) {
    const a = new Vector3(...from), b = new Vector3(...to), along = b.clone().sub(a), length = along.length()
    const box = new BoxGeometry(thick, thick, length).toNonIndexed()
    box.applyMatrix4(new Matrix4().lookAt(b, a, Math.abs(along.y) > length * 0.99 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0)).setPosition(a.add(b).multiplyScalar(0.5)))
    return this.add(box, colour)
  }
  add(shape: BufferGeometry, colour: string) {
    const geometry = shape.index ? shape.toNonIndexed() : shape
    const position = geometry.attributes.position!
    this.colour.set(colour)
    for (let i = 0; i < position.count; i++) { this.at.push(position.getX(i), position.getY(i), position.getZ(i)); this.paint.push(this.colour.r, this.colour.g, this.colour.b) }
    geometry.dispose()
    return this
  }
  mesh(material: Material) {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.at), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(this.paint), 3))
    g.computeVertexNormals()
    return new Mesh(g, material)
  }
}
const low = (options = {}) => new MeshLambertMaterial({ vertexColors: true, flatShading: true, ...options })

function structure() {
  const s = new Shapes(), { long, high } = HALL, out = 0.4
  // The window wall: brick below, mint above, and holes for the sun.
  s.box([0, long, 0, 1.5, -SIDE - out, -SIDE], C.brick).box([0, long, 1.5, 1.62, -SIDE - out, -SIDE + 0.03], C.cream).box([0, long, 1.62, SILL, -SIDE - out, -SIDE], C.mint)
    .box([0, long, LINTEL, high, -SIDE - out, -SIDE], C.mint)
  const edges = [0, ...WINDOWS.flatMap(w => [w.from, w.to]), long]
  for (let i = 0; i < edges.length; i += 2) s.box([edges[i]!, edges[i + 1]!, SILL, LINTEL, -SIDE - out, -SIDE], C.mint)
  for (const { from, to } of WINDOWS) {
    s.box([from - 0.08, to + 0.08, SILL - 0.1, SILL, -SIDE - 0.1, -SIDE + 0.14], C.cream)
    const middle = (from + to) / 2
    s.box([middle - 0.04, middle + 0.04, SILL, LINTEL, -SIDE - 0.24, -SIDE - 0.16], C.cream).box([from, to, 5.96, 6.04, -SIDE - 0.24, -SIDE - 0.16], C.cream)
  }
  // The other three walls.
  s.box([0, long, 0, 1.5, SIDE, SIDE + out], C.brick).box([0, long, 1.5, 1.62, SIDE - 0.03, SIDE + out], C.cream).box([0, long, 1.62, high, SIDE, SIDE + out], C.mint)
  for (const [a, b, inner] of [[-out, 0, 0.03], [long, long + out, -0.03]] as const) {
    s.box([a, b, 0, 1.5, -SIDE - out, SIDE + out], C.brickDark).box([Math.min(a, a + inner), Math.max(b, b + inner), 1.5, 1.62, -SIDE, SIDE], C.cream).box([a, b, 1.62, high, -SIDE - out, SIDE + out], C.mintDark)
  }
  // A few bricks in another shade, so the walls aren't blank.
  const random = mulberry32(8)
  for (let i = 0; i < 150; i++) {
    const y = Math.floor(random() * 10) * 0.15 + 0.012, x = Math.floor(random() * 84) * 0.4 + 0.1, colour = random() < 0.5 ? '#d4806a' : '#bd644c', z = random() < 0.5 ? SIDE - 0.006 : -SIDE - 0.02
    s.box([x, x + 0.37, y, y + 0.126, z, z + 0.026], colour)
  }
  for (let i = 0; i < 80; i++) {
    const y = Math.floor(random() * 10) * 0.15 + 0.012, z = Math.floor(random() * 48) * 0.4 - 9.6, colour = random() < 0.5 ? '#c67059' : '#ab5640', x = random() < 0.5 ? -0.02 : long - 0.006
    s.box([x, x + 0.026, y, y + 0.126, z, z + 0.37], colour)
  }
  // The roof, and the steel that holds it up.
  s.box([-out, long + out, high, high + 0.3, -SIDE - out, SIDE + out], C.roof)
  for (let x = 0.65 + 4.1; x < long - 2; x += 4.1) {
    s.box([x - 0.07, x + 0.07, 7.5, 7.62, -SIDE, SIDE], C.steel).box([x - 0.07, x + 0.07, 7.88, 8, -SIDE, SIDE], C.steel)
    for (let i = 0; i < 16; i++) s.bar([x, i % 2 ? 7.9 : 7.6, -SIDE + i * 1.25], [x, i % 2 ? 7.6 : 7.9, -SIDE + (i + 1) * 1.25], 0.05, C.steel)
    s.box([x - 0.14, x + 0.14, 0, high, SIDE - 0.05, SIDE], C.mintDark)
  }
  for (let x = 6.8; x < long; x += 8.2) for (const z of [-5, 0, 5]) s.box([x - 0.9, x + 0.9, 7.42, 7.5, z - 0.14, z + 0.14], C.white)
  return s
}
function props() {
  const s = new Shapes(), { long } = HALL
  for (const { prop, box: [a, b, c, d, e, f] } of SOLIDS) {
    if (prop === 'board') {
      const face = a < 17 ? b : a, n = a < 17 ? 1 : -1, z = 0.295
      s.box([a, b, c, d, e, f], C.white)
      const mark = (y0: number, y1: number, z0: number, z1: number, colour: string) => s.box([Math.min(face, face + n * 0.006), Math.max(face, face + n * 0.006), y0, y1, z0, z1], colour)
      mark(3.05, 3.1, -z, z, C.red); mark(3.45, 3.5, -z, z, C.red); mark(3.1, 3.45, -z, -z + 0.05, C.red); mark(3.1, 3.45, z - 0.05, z, C.red)
      mark(c, c + 0.05, e, f, C.slate); mark(d - 0.05, d, e, f, C.slate); mark(c, d, e, e + 0.05, C.slate); mark(c, d, f - 0.05, f, C.slate)
    } else if (prop === 'arm') {
      const wall = a < 17 ? a : b, back = a < 17 ? b : a
      for (const z of [e, f]) s.bar([wall, c + 0.08, z * 2.4], [back, c + 0.08, z], 0.09, C.steel).bar([wall, 5.2, z * 2.4], [back, d + 0.1, z], 0.05, C.steel)
      s.bar([back, c + 0.08, e], [back, c + 0.08, f], 0.09, C.steel)
    } else if (prop === 'bench') {
      s.box([a, b, d - 0.05, d, e, f], C.wood, '#c98d54')
      for (const x of [a + 0.3, (a + b) / 2, b - 0.3]) s.box([x - 0.04, x + 0.04, c, d - 0.05, e + 0.03, f - 0.03], C.woodDark)
      s.box([a + 0.3, b - 0.3, 0.1, 0.18, (e + f) / 2 - 0.02, (e + f) / 2 + 0.02], C.woodDark)
    } else if (prop === 'bars') {
      for (const x of [a, (a + b) / 2 - 0.03, b - 0.06]) s.box([x, x + 0.06, c, d, e, f], C.woodDark)
      for (let y = c + 0.12; y < d; y += 0.2) s.box([a, b, y, y + 0.035, e, e + 0.04], '#d29a5f')
    } else if (prop === 'seats') {
      for (let i = 0; i < 6; i++) s.box([a + i * 0.06, b, i * 0.38, i * 0.38 + 0.3, e, f], i % 2 ? C.blue : '#4b9bd0', C.wood).box([a + i * 0.06 + 0.02, b, i * 0.38 + 0.3, i * 0.38 + 0.38, e + 0.05, f - 0.05], C.slate)
    } else if (prop === 'mats') {
      [C.blue, C.red, C.blue, C.yellow, C.blue].forEach((colour, i) => s.box([a + 0.02 * (i % 2), b - 0.03 * (i % 2), i * 0.16 + 0.005, i * 0.16 + 0.15, e + 0.04 * (i % 3), f - 0.03 * (i % 2)], colour))
    } else {
      for (const y of [0.12, 0.62]) for (const z of [e, f - 0.04]) s.box([a, b, y, y + 0.04, z, z + 0.04], C.steel)
      for (const x of [a, b - 0.05]) for (const z of [e, f - 0.05]) s.box([x, x + 0.05, 0, d, z, z + 0.05], C.steel)
    }
  }
  // Doors, a clock and a scoreboard that's switched off, at the far end.
  s.box([long - 0.06, long, 0, 2.3, 4.2, 6.2], C.slate).box([long - 0.09, long, 0.05, 2.22, 4.28, 5.17], '#4a9c8c').box([long - 0.09, long, 0.05, 2.22, 5.23, 6.12], '#4a9c8c')
  for (const z of [4.72, 5.68]) s.box([long - 0.1, long, 1.35, 1.95, z - 0.14, z + 0.14], C.cream)
  s.box([long - 0.12, long, 4.6, 5.9, 3.4, 6.6], C.slate)
  for (const z of [4.1, 5.9]) s.box([long - 0.13, long, 4.85, 5.5, z - 0.4, z + 0.4], '#24333a')
  s.add(new CircleGeometry(0.42, 20).rotateY(-Math.PI / 2).translate(long - 0.05, 5.6, -5.8), C.slate).add(new CircleGeometry(0.37, 20).rotateY(-Math.PI / 2).translate(long - 0.06, 5.6, -5.8), C.white)
  s.bar([long - 0.07, 5.6, -5.8], [long - 0.07, 5.8, -5.68], 0.035, C.slate).bar([long - 0.07, 5.6, -5.8], [long - 0.07, 5.62, -6.1], 0.025, C.slate)
  // Climbing ropes, tied back out of the way.
  for (let i = 0; i < 4; i++) s.bar([26 + i * 0.5, 8, SIDE - 0.5], [26.6 + i * 0.16, 1.6, SIDE - 0.12], 0.045, C.cream).bar([26.6 + i * 0.16, 1.6, SIDE - 0.12], [26.6 + i * 0.16, 0.35, SIDE - 0.14], 0.05, C.cream)
  return s
}
function balls() {
  const s = new Shapes(), ball = (x: number, y: number, z: number, r = 0.12, colour = C.orange) => s.add(new BoxGeometry(1, 1, 1, 3, 3, 3).toNonIndexed(), colour) && round(s, x, y, z, r)
  for (let i = 0; i < 6; i++) { ball(28.62 + i * 0.27, 0.28, SIDE - 0.32); if (i !== 4) ball(28.62 + i * 0.27, 0.78, SIDE - 0.32, 0.12, i % 3 ? C.orange : C.yellow) }
  ball(27.4, 0.12, SIDE - 0.7); ball(1.6, 0.12, 8.4)
  return s
}
/** Rounds off the last box that was added into a ball. */
function round(s: Shapes, x: number, y: number, z: number, r: number) {
  const at = s['at'], v = new Vector3()
  for (let i = at.length - 6 * 9 * 2 * 9; i < at.length; i += 3) { v.set(at[i]!, at[i + 1]!, at[i + 2]!).normalize().multiplyScalar(r); at[i] = v.x + x; at[i + 1] = v.y + y; at[i + 2] = v.z + z }
  return s
}

function floor() {
  const s = new Shapes(), random = mulberry32(2)
  for (let z = -SIDE; z < SIDE; z += 0.5) for (let x = -random() * 3.4; x < HALL.long;) {
    const end = x + 2.4 + random() * 1.8, a = Math.max(0, x), b = Math.min(HALL.long, end)
    if (b > a) s.face(C.boards[Math.floor(random() * 4)]!, [a, 0, z + 0.5], [b, 0, z + 0.5], [b, 0, z], [a, 0, z])
    x = end
  }
  return s
}
function court() {
  const s = new Shapes(), y = 0.004
  const box = (a: number, b: number, c: number, d: number, colour: string) => s.face(colour, [a, y, d], [b, y, d], [b, y, c], [a, y, c])
  const outline = (a: number, b: number, c: number, d: number, w: number, colour: string) => { box(a, b, c, c + w, colour); box(a, b, d - w, d, colour); box(a, a + w, c, d, colour); box(b - w, b, c, d, colour) }
  const arc = (x: number, z: number, r: number, from: number, to: number, w: number, colour: string) => {
    const n = Math.ceil((to - from) / 0.13)
    for (let i = 0; i < n; i++) {
      const p = (k: number, q: number): [number, number, number] => { const a = from + (to - from) * k / n; return [x + Math.cos(a) * q, y, z + Math.sin(a) * q] }
      s.face(colour, p(i, r), p(i, r - w), p(i + 1, r - w), p(i + 1, r))
    }
  }
  // Badminton in blue and volleyball in red, under the basketball court.
  for (const x of [6.6, 17, 27.4]) { outline(x - 3.05, x + 3.05, -6.7, 6.7, 0.04, C.blue); box(x - 3.05, x + 3.05, -1.98, -1.94, C.blue); box(x - 3.05, x + 3.05, 1.94, 1.98, C.blue) }
  outline(8, 26, -4.5, 4.5, 0.05, C.red); box(13.97, 14.02, -4.5, 4.5, C.red); box(19.98, 20.03, -4.5, 4.5, C.red)
  outline(3, 31, -7.5, 7.5, 0.06, C.line); box(16.97, 17.03, -7.5, 7.5, C.line); arc(17, 0, 1.8, 0, Math.PI * 2, 0.06, C.line)
  for (const { x, face } of HOOPS) {
    const end = face > 0 ? 3 : 31, free = end + face * 5.8, turn = face > 0 ? 0 : Math.PI
    outline(Math.min(end, free), Math.max(end, free), -2.45, 2.45, 0.06, C.line)
    arc(free, 0, 1.8, turn - Math.PI / 2, turn + Math.PI / 2, 0.06, C.line); arc(x, 0, 6.75, turn - 1.36, turn + 1.36, 0.06, C.line)
    for (const z of [-6.63, 6.57]) box(Math.min(end, x + face * 1.42), Math.max(end, x + face * 1.42), z, z + 0.06, C.line)
  }
  return s
}

/** The blue cutting mat you fold on. */
function mat() {
  const wide = 1.2, deep = 0.9, dots = 1700, canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!
  canvas.width = wide * dots; canvas.height = deep * dots
  const m = (v: number) => v * dots, w = canvas.width, h = canvas.height
  pen.fillStyle = '#1f5f9f'; pen.fillRect(0, 0, w, h)
  const line = (a: number, b: number, c: number, d: number, width: number, alpha: number) => { pen.strokeStyle = `rgb(214 232 246 / ${alpha})`; pen.lineWidth = width; pen.beginPath(); pen.moveTo(a, b); pen.lineTo(c, d); pen.stroke() }
  const edge = m(0.03)
  for (let i = 0; i * 0.01 <= wide - 0.06 + 1e-6; i++) line(edge + m(i * 0.01), edge, edge + m(i * 0.01), h - edge, i % 5 ? 1.2 : 2.6, i % 5 ? 0.2 : 0.42)
  for (let i = 0; i * 0.01 <= deep - 0.06 + 1e-6; i++) line(edge, edge + m(i * 0.01), w - edge, edge + m(i * 0.01), i % 5 ? 1.2 : 2.6, i % 5 ? 0.2 : 0.42)
  for (const a of [30, 45, 60]) { const t = Math.tan(a * Math.PI / 180), x = Math.min(w - edge * 2, (h - edge * 2) / t); line(edge, h - edge, edge + x, h - edge - x * t, 2.4, 0.3) }
  pen.fillStyle = 'rgb(226 240 250 / 0.75)'; pen.font = `600 ${m(0.0095)}px Outfit, sans-serif`; pen.textAlign = 'center'; pen.textBaseline = 'middle'
  for (let i = 0; i <= 11; i++) for (const y of [edge / 2, h - edge / 2]) pen.fillText(String(i * 10), edge + m(i * 0.1), y)
  for (let i = 0; i <= 8; i++) for (const x of [edge / 2, w - edge / 2]) pen.fillText(String(i * 10), x, h - edge - m(i * 0.1))
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace; map.anisotropy = 8
  const top = new Mesh(new PlaneGeometry(wide, deep).rotateX(-Math.PI / 2), new MeshLambertMaterial({ map }))
  const base = new Mesh(new BoxGeometry(wide + 0.004, 0.003, deep + 0.004), new MeshLambertMaterial({ color: '#174a7d' })), group = new Group()
  top.position.y = 0.0036; base.position.y = 0.0018
  top.receiveShadow = base.receiveShadow = true
  group.add(base, top)
  group.position.set(START.x, 0, START.z); group.rotation.y = -START.heading - Math.PI / 2
  return group
}
/** The height of the top of the mat. */
export const MAT = 0.0038

const AROUND = 12
const ROWS = 5
const DEEP = 0.42
class Net {
  readonly root = new Group()
  private strands = new InstancedMesh(new BoxGeometry(1, 1, 1), low({ vertexColors: false, color: C.white }), AROUND * ROWS * 2)
  private last = Infinity
  constructor({ x, y, z }: (typeof HOOPS)[number]) {
    const ring = new Shapes()
    for (let i = 0; i < 20; i++) {
      const p = (k: number): [number, number, number] => [Math.cos(k * Math.PI / 10) * RING, 0, Math.sin(k * Math.PI / 10) * RING]
      ring.bar(p(i), p(i + 1), 0.024, C.orange)
    }
    const hoop = ring.mesh(low())
    hoop.castShadow = this.strands.castShadow = true
    this.strands.frustumCulled = false
    this.root.add(hoop, this.strands); this.root.position.set(x, y, z)
    this.sway(0, 0)
  }
  /** Swings the net, and lets it bulge around whatever is in it. */
  sway(swing: number, full: number) {
    const key = swing + full * 10
    if (Math.abs(key - this.last) < 1e-4) return
    this.last = key
    const node = (row: number, i: number) => {
      const d = row / ROWS, a = (i + row / 2) / AROUND * Math.PI * 2, r = RING * (1 - 0.46 * d ** 0.8) * (1 + full * 0.3 * Math.sin(d * Math.PI))
      return new Vector3(Math.cos(a) * r + swing * 0.5 * d * d, -DEEP * d * (1 + full * 0.06), Math.sin(a) * r + swing * 0.28 * d * d)
    }
    const m = new Matrix4(), q = new Quaternion(), up = new Vector3(0, 1, 0)
    let n = 0
    for (let row = 0; row < ROWS; row++) for (let i = 0; i < AROUND; i++) for (const next of [i, i - 1]) {
      const a = node(row, i), b = node(row + 1, next), along = b.clone().sub(a), length = along.length()
      this.strands.setMatrixAt(n++, m.compose(a.add(b).multiplyScalar(0.5), q.setFromUnitVectors(up, along.divideScalar(length)), new Vector3(0.007, length, 0.007)))
    }
    this.strands.instanceMatrix.needsUpdate = true
  }
}

/** The hall: flat colours and few shapes, so the plane is what you look at. It's built from the same table as the walls you fly into. */
export class HallView {
  readonly root = new Group()
  readonly nets = HOOPS.map(h => new Net(h))
  private sun = new DirectionalLight('#ffe2a8', 2.7)
  private shadow: Mesh<PlaneGeometry, MeshBasicMaterial>

  constructor(coarse: boolean) {
    const solid = structure().mesh(low()), things = props().mesh(low()), sport = balls().mesh(low({ flatShading: true })), boards = floor().mesh(low())
    // Painted on after the boards, one colour over the other.
    const lines = court().mesh(low({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false }))
    lines.renderOrder = 1
    for (const m of [solid, things, sport]) m.castShadow = m.receiveShadow = true
    boards.receiveShadow = lines.receiveShadow = true
    this.root.add(solid, things, sport, boards, lines, mat(), ...this.nets.map(n => n.root), this.beams(), new HemisphereLight('#eef9f4', '#d8a878', 2.05))

    // From the sun, through the windows. The light falls as it crosses the hall.
    const away = new Vector3(-SUN.along, SUN.fall, -1).normalize()
    this.sun.castShadow = true
    this.sun.shadow.mapSize.setScalar(coarse ? 2048 : 3072)
    this.sun.shadow.camera.near = 1; this.sun.shadow.camera.far = 60
    this.sun.userData.away = away
    this.root.add(this.sun, this.sun.target)
    this.focus()

    // A soft spot on the floor straight below the plane, so you can judge its height.
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!
    canvas.width = canvas.height = 64
    const fade = pen.createRadialGradient(32, 32, 2, 32, 32, 32)
    fade.addColorStop(0, 'rgb(44 34 34 / 1)'); fade.addColorStop(0.5, 'rgb(44 34 34 / 0.45)'); fade.addColorStop(1, 'rgb(44 34 34 / 0)')
    pen.fillStyle = fade; pen.fillRect(0, 0, 64, 64)
    this.shadow = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))
    this.root.add(this.shadow)
  }

  /** Faint shafts of light from each window down to the floor. */
  private beams() {
    const s = new Shapes(), z = -SIDE
    const land = (x: number, y: number): [number, number, number] => { const far = y / SUN.fall; return [x + SUN.along * far, 0.02, z + far] }
    for (const { from, to } of WINDOWS) {
      const [a, b, c, d] = [[from, SILL, z], [to, SILL, z], [to, LINTEL, z], [from, LINTEL, z]] as [number, number, number][]
      const [e, f, g, h] = [land(from, SILL), land(to, SILL), land(to, LINTEL), land(from, LINTEL)]
      s.face('#fff', a!, b!, f, e).face('#fff', b!, c!, g, f).face('#fff', c!, d!, h, g).face('#fff', d!, a!, e, h)
    }
    const mesh = s.mesh(new MeshBasicMaterial({ color: '#ffdf9e', transparent: true, opacity: 0.045, blending: AdditiveBlending, depthWrite: false, side: DoubleSide }))
    mesh.renderOrder = 2
    return mesh
  }
  /** Spreads the shadow map over the whole hall, or squeezes it onto the sheet you're folding, where every flap needs a crisp one. */
  focus(on?: Object3D) {
    const { sun } = this, { camera } = sun.shadow, at = on ? on.position : new Vector3(17, 2.2, 0), size = on ? 0.7 : 19
    sun.target.position.copy(at); sun.position.copy(at).addScaledVector(sun.userData.away as Vector3, 30)
    camera.left = -size; camera.right = size; camera.top = on ? size : 11; camera.bottom = on ? -size : -11
    camera.updateProjectionMatrix()
    sun.shadow.bias = on ? -0.0001 : -0.0006
    sun.shadow.normalBias = on ? 0 : 0.03
    sun.shadow.radius = on ? 3 : 1.6
  }
  below(x: number, y: number, z: number, size: number) {
    const { shadow } = this
    shadow.position.set(x, 0.006, z); shadow.scale.setScalar(size * (1 + y * 0.22))
    shadow.material.opacity = Math.max(0.1, 0.5 - y * 0.09)
    shadow.visible = y > 0.02
  }
}
