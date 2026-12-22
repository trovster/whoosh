import { lerp } from './Noise.ts'

/** A sheet of A4 in millimetres. x runs from the centre line and y from the tail to the nose. */
export const WIDE = 210
export const LONG = 297
/** The gap between layers. It only has to stop them flickering through each other. */
export const LAYER = 0.12
const HALF = WIDE / 2
const RAD = Math.PI / 180
/** How far each half stands up when the plane is folded shut, and when it flies. */
const SHUT = 87 * RAD
const OPEN = 80 * RAD
const TIP = 82 * RAD

export type Point = [number, number]
export type Vec = [number, number, number]
/** A corner of a facet: where it is on the flat sheet, which the print follows, and where folding has put it. */
interface Corner { sheet: Point; at: Point }
export interface Facet { corners: Corner[]; layer: number; /** Part of the piece picked out by the last step with `mark`. */ flap: boolean }

/** Everything to the left of a → b turns over onto the top. `on` limits it to the marked flap, or to everything else. */
export interface Crease { a: Point; b: Point; on?: 'flap' | 'base' }
export type Step =
  | { kind: 'flap'; creases: Crease[]; mark?: boolean; /** The line to swipe, if it isn't the first crease. */ guide?: [Point, Point] }
  | { kind: 'turn' | 'half' | 'wings' | 'tips' }
export interface Folds {
  /** The flat folds. Every plane then folds in half, and its wings and any winglets follow. */
  flaps: Step[]
  /** The right wing's crease, from the nose end to the tail end. The left one mirrors it. */
  wing: [Point, Point]
  /** The right winglet's crease. */
  tip?: [Point, Point]
  /** How far the wings tilt up in flight, in degrees. */
  dihedral: number
}

const mirrored = ({ a, b, on }: Crease): Crease => ({ a: [-b[0], b[1]], b: [-a[0], a[1]], on })
/** The same fold on the right and then the left, as two swipes. */
export const both = (...creases: Crease[]): Step[] => [creases, creases.map(mirrored)].map(creases => ({ kind: 'flap', creases }))
/** Folds everything above a line down over the rest. */
export const down = (y: number): Step => ({ kind: 'flap', creases: [{ a: [-HALF, y], b: [HALF, y] }] })

const side = (p: Point, a: Point, b: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
const area = (corners: Corner[], key: 'sheet' | 'at') => corners.reduce((sum, c, i) => {
  const p = c[key], q = corners[(i + 1) % corners.length]![key]
  return sum + p[0] * q[1] - p[1] * q[0]
}, 0) / 2
export const facetArea = (f: Facet) => Math.abs(area(f.corners, 'sheet'))

/** Cuts a facet along a line. Facets are convex, so each side is one piece or nothing. */
function cut(corners: Corner[], a: Point, b: Point): [left?: Corner[], right?: Corner[]] {
  const left: Corner[] = [], right: Corner[] = [], scale = Math.hypot(b[0] - a[0], b[1] - a[1])
  corners.forEach((p, i) => {
    const q = corners[(i + 1) % corners.length]!, sp = side(p.at, a, b) / scale, sq = side(q.at, a, b) / scale
    if (sp >= -1e-6) left.push(p)
    if (sp <= 1e-6) right.push(p)
    if ((sp > 1e-6 && sq < -1e-6) || (sp < -1e-6 && sq > 1e-6)) {
      const t = sp / (sp - sq), mid = (key: 'sheet' | 'at'): Point => [lerp(p[key][0], q[key][0], t), lerp(p[key][1], q[key][1], t)]
      const c = { sheet: mid('sheet'), at: mid('at') }
      left.push(c); right.push(c)
    }
  })
  const real = (c: Corner[]) => c.length > 2 && Math.abs(area(c, 'sheet')) > 1e-3 ? c : undefined
  return [real(left), real(right)]
}
function reflect(p: Point, a: Point, b: Point): Point {
  const dx = b[0] - a[0], dy = b[1] - a[1], t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)
  return [2 * (a[0] + t * dx) - p[0], 2 * (a[1] + t * dy) - p[1]]
}

/** Which way a facet goes when the plane takes shape. */
interface Panel { side: -1 | 1; wing: boolean; tip: boolean }
interface Piece extends Facet { /** The crease it turns about, and the layer it ends on. */ about?: Crease; to: number; panel?: Panel }
export interface Stage { kind: Step['kind']; pieces: Piece[]; /** The ends of the line to swipe. Turning over needs none. */ guide?: [Point, Point] }

function turn(v: Vec, o: Vec, axis: Vec, angle: number): Vec {
  const c = Math.cos(angle), s = Math.sin(angle), l = Math.hypot(...axis), [ax, ay, az] = [axis[0] / l, axis[1] / l, axis[2] / l]
  const x = v[0] - o[0], y = v[1] - o[1], z = v[2] - o[2], d = (ax * x + ay * y + az * z) * (1 - c)
  return [x * c + (ay * z - az * y) * s + ax * d + o[0], y * c + (az * x - ax * z) * s + ay * d + o[1], z * c + (ax * y - ay * x) * s + az * d + o[2]]
}
const middle = (corners: Corner[]): Point => [0, 1].map(k => corners.reduce((sum, c) => sum + c.at[k]!, 0) / corners.length) as Point

/** A sheet and its creases. Each step is a stage that runs from 0, unfolded, to 1. */
export class Folding {
  readonly stages: Stage[] = []
  readonly folds: Folds
  /** The nose's distance from the tail when finished, and half the finished wingspan. */
  readonly length: number
  readonly reach: number

  constructor(folds: Folds) {
    this.folds = folds
    let facets: Facet[] = [{ corners: ([[-HALF, 0], [HALF, 0], [HALF, LONG], [-HALF, LONG]] as Point[]).map(p => ({ sheet: p, at: p })), layer: 0, flap: false }]
    for (const step of folds.flaps) {
      const stage = step.kind === 'flap' ? this.flap(facets, step) : this.over(facets)
      this.stages.push(stage)
      facets = stage.pieces.map(({ corners, about, to, flap }) => ({
        corners: corners.map(c => ({ sheet: c.sheet, at: step.kind === 'turn' ? [-c.at[0], c.at[1]] as Point : about ? reflect(c.at, about.a, about.b) : c.at })),
        layer: to, flap: step.kind === 'flap' && step.mark ? !!about : flap,
      }))
    }
    const pieces = this.panels(facets), nose = Math.max(...facets.flatMap(f => f.corners.map(c => c.at[1])))
    const line = ([a, b]: [Point, Point]) => this.clip(pieces.filter(p => p.panel!.side > 0), { a, b })
    this.stages.push({ kind: 'half', pieces, guide: [[0, nose], [0, 0]] }, { kind: 'wings', pieces, guide: line(folds.wing) })
    if (folds.tip) this.stages.push({ kind: 'tips', pieces, guide: line(folds.tip) })
    this.length = nose
    this.reach = Math.max(...this.points(this.stages.length - 1, 1).flat().map(v => Math.abs(v[0])))
  }

  private flap(facets: Facet[], step: Step & { kind: 'flap' }): Stage {
    const still: Piece[] = [], moving: Piece[] = []
    for (const f of facets) {
      const about = step.creases.find(c => !c.on || (c.on === 'flap') === f.flap)
      const [left, right] = about ? cut(f.corners, about.a, about.b) : [undefined, f.corners]
      if (right) still.push({ ...f, corners: right, to: f.layer })
      if (left) moving.push({ ...f, corners: left, about, to: 0 })
    }
    // The moving layers land upside down on top of everything.
    const top = Math.max(...facets.map(f => f.layer)), most = Math.max(...moving.map(f => f.layer))
    for (const f of moving) f.to = top + 1 + most - f.layer
    const pieces = [...still, ...moving], first = step.creases[0]!
    return { kind: 'flap', pieces, guide: step.guide ?? this.clip(moving, first) }
  }
  private over(facets: Facet[]): Stage {
    const top = Math.max(...facets.map(f => f.layer))
    return { kind: 'turn', pieces: facets.map(f => ({ ...f, to: top - f.layer })) }
  }
  /** Cuts the flat plane into its body, wings and winglets. */
  private panels(facets: Facet[]): Piece[] {
    const { wing, tip } = this.folds, flip = ([a, b]: [Point, Point], s: number): [Point, Point] => [[a[0] * s, a[1]], [b[0] * s, b[1]]]
    const cuts: [Point, Point][] = [[[0, 0], [0, 1]], wing, flip(wing, -1), ...(tip ? [tip, flip(tip, -1)] : [])]
    let pieces = facets.map(f => ({ ...f, to: f.layer }) as Piece)
    for (const [a, b] of cuts) pieces = pieces.flatMap(f => cut(f.corners, a, b).flatMap(corners => corners ? [{ ...f, corners }] : []))
    const outside = ([x, y]: Point, [a, b]: [Point, Point]) => Math.abs(x) > a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])
    for (const f of pieces) {
      const m = middle(f.corners), out = outside(m, wing)
      f.panel = { side: m[0] < 0 ? -1 : 1, wing: out, tip: out && !!tip && outside(m, tip) }
    }
    return pieces
  }
  /** The part of a crease that is on the paper. */
  private clip(pieces: Piece[], { a, b }: Crease): [Point, Point] {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy)
    const along = pieces.flatMap(f => f.corners).filter(c => Math.abs(side(c.at, a, b)) / l < 1e-3).map(({ at }) => ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / (l * l))
    const point = (t: number): Point => [a[0] + dx * t, a[1] + dy * t]
    return along.length ? [point(Math.min(...along)), point(Math.max(...along))] : [a, b]
  }

  /** Where a point is once the plane takes shape: x to the right, y up and z back from the tail, in millimetres. */
  private shape([x, y]: Point, layer: number, { side: s, wing, tip }: Panel, half: number, wings: number, tips: number): Vec {
    const body = half * lerp(SHUT, OPEN, wings), { folds } = this
    let v: Vec = [x, layer * LAYER, -y]
    const about = ([a, b]: [Point, Point], angle: number) => { v = turn(v, [a[0] * s, 0, -a[1]], [(b[0] - a[0]) * s, 0, a[1] - b[1]], angle) }
    if (tip) about(folds.tip!, s * tips * TIP)
    if (wing) about(folds.wing, -s * wings * (body - folds.dihedral * RAD))
    return turn(v, [0, 0, 0], [0, 0, 1], s * body)
  }
  private place(stage: number, piece: Piece, p: Point, t: number): Vec {
    const { kind } = this.stages[stage]!, layer = lerp(piece.layer, piece.to, t) * LAYER, turned = Math.PI * t
    if (kind === 'flap') {
      if (!piece.about) return [p[0], layer, -p[1]]
      const { a, b } = piece.about, dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), away = side(p, a, b) / l, k = away * (Math.cos(turned) - 1)
      // Left of the crease is (-dy, dx).
      return [p[0] - dy / l * k, layer + Math.abs(away) * Math.sin(turned), -(p[1] + dx / l * k)]
    }
    if (kind === 'turn') {
      const height = piece.layer * LAYER, top = Math.max(...this.stages[stage]!.pieces.map(q => q.layer)) * LAYER
      return [p[0] * Math.cos(turned) + height * Math.sin(turned), lerp(height, top - height, t) + HALF * Math.sin(turned) - p[0] * Math.sin(turned), -p[1]]
    }
    const order = ['half', 'wings', 'tips'].indexOf(kind), at = (n: number) => order > n ? 1 : order === n ? t : 0
    return this.shape(p, piece.layer, piece.panel!, at(0), at(1), at(2))
  }
  /** Every facet's corners, part way through a stage. */
  points(stage: number, t: number): Vec[][] { return this.stages[stage]!.pieces.map(f => f.corners.map(c => this.place(stage, f, c.at, t))) }
  /** The ends of the line to swipe, part way through a stage. They sit on the top layer. */
  guide(stage: number, t: number): [Vec, Vec] | undefined {
    const { kind, guide, pieces } = this.stages[stage]!
    if (!guide) return
    const top = Math.max(...pieces.map(f => f.layer)) + 1
    if (kind === 'flap') return guide.map(p => [p[0], top * LAYER, -p[1]]) as [Vec, Vec]
    const panel: Panel = { side: 1, wing: false, tip: false }
    if (kind === 'tips') panel.wing = true
    return guide.map(p => this.place(stage, { panel, layer: kind === 'wings' ? 0 : top, to: 0, corners: [], flap: false }, p, t)) as [Vec, Vec]
  }

  /** The finished plane, cut into cells small enough to bend: triangles, where each corner is on the sheet, and its creases as lines. */
  finished(cell = 11) {
    const last = this.stages.length - 1, triangles: Vec[] = [], sheet: Point[] = [], lines: Vec[] = []
    const { pieces } = this.stages[last]!
    this.points(last, 1).forEach(corners => corners.forEach((v, i) => lines.push(v, corners[(i + 1) % corners.length]!)))
    for (const piece of pieces) {
      let cells = [piece.corners]
      const xs = piece.corners.map(c => c.at[0]), ys = piece.corners.map(c => c.at[1])
      for (let x = Math.ceil(Math.min(...xs) / cell) * cell; x < Math.max(...xs); x += cell) cells = cells.flatMap(c => cut(c, [x, 0], [x, 1]).filter(Boolean) as Corner[][])
      for (let y = Math.ceil(Math.min(...ys) / cell) * cell; y < Math.max(...ys); y += cell) cells = cells.flatMap(c => cut(c, [0, y], [1, y]).filter(Boolean) as Corner[][])
      for (const c of cells) {
        const at = c.map(k => this.place(last, piece, k.at, 1))
        for (let i = 1; i + 1 < c.length; i++) for (const k of [0, i, i + 1]) { triangles.push(at[k]!); sheet.push(c[k]!.sheet) }
      }
    }
    return { triangles, sheet, lines }
  }
}
