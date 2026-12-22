import {
  AmbientLight, BackSide, BufferAttribute, BufferGeometry, DirectionalLight, FrontSide, Group, LineBasicMaterial, LineSegments, Mesh, MeshLambertMaterial, PerspectiveCamera, Scene, ShaderChunk,
} from 'three'
import type { Texture, WebGLRenderer } from 'three'
import { DESIGNS, DESIGN_IDS } from '../sim/Designs.ts'
import type { DesignId } from '../sim/Designs.ts'
import { Folding, LONG, WIDE } from '../sim/Fold.ts'
import type { Point, Vec } from '../sim/Fold.ts'
import { clamp, smooth } from '../sim/Noise.ts'
import { texture } from './Papers.ts'
import type { PaperId } from './Papers.ts'

/** How the paper is bending. */
export interface Bend {
  /** -1 pushed down to 1 lifting hard. */
  flex: number
  /** 0 still to 1 flapping about in a stall. */
  flutter: number
  /** 0 smooth to 1 with its nose crushed. */
  crumple: number
  time: number
}

/** Paper lets some light through, and the sun on it is worked out from the windows: a shadow map that covers the whole hall is far too coarse for it. */
function paper(sun: { value: number }, side: typeof FrontSide | typeof BackSide) {
  // Pushed back a little, so that the creases drawn on it show.
  const material = new MeshLambertMaterial({ side, flatShading: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  material.onBeforeCompile = shader => {
    shader.uniforms.uSun = sun
    const direct = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );'
    const lights = ShaderChunk.lights_fragment_begin, at = lights.lastIndexOf(direct)
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', 'uniform float uSun;\nvoid main() {').replace('#include <lights_fragment_begin>', `${lights.slice(0, at)}
      directLight.color *= uSun;
      reflectedLight.directDiffuse += max( 0.0, - dot( geometryNormal, directLight.direction ) ) * 0.42 * directLight.color * BRDF_Lambert( diffuseColor.rgb );
      ${lights.slice(at)}`)
  }
  return material
}

/** One plane: the sheet being folded, and then the finished thing, which can bend. */
export class PlaneView {
  readonly root = new Group()
  readonly folding: Folding
  readonly design: DesignId
  readonly sun = { value: 1 }
  /** Holds the paper, so that the plane turns about its middle. */
  private body = new Group()
  private geometry = new BufferGeometry()
  private edges = new BufferGeometry()
  private front = paper(this.sun, FrontSide)
  private back = paper(this.sun, BackSide)
  private meshes = [new Mesh(this.geometry, this.front), new Mesh(this.geometry, this.back)]
  private lines = new LineSegments(this.edges, new LineBasicMaterial({ color: '#3a3428', transparent: true, opacity: 0.32 }))
  private stage = -1
  /** The finished plane at rest: its corners and its creases. */
  private rest?: { triangles: Vec[]; lines: Vec[] }
  private depth: number
  /** How high the wing tips are, at rest and bent, in millimetres. */
  private tip = 0
  private lifted = 0

  constructor(design: DesignId, sheet: PaperId) {
    this.design = design
    this.folding = new Folding(DESIGNS[design].folds)
    this.depth = DESIGNS[design].folds.wing[1][0]
    this.setPaper(sheet)
    for (const mesh of this.meshes) mesh.frustumCulled = false
    this.lines.frustumCulled = false
    this.meshes[0]!.castShadow = true
    // The shadow is cast by both sides, or a folded sheet has holes in it.
    this.front.shadowSide = 2
    this.body.scale.setScalar(0.001)
    this.body.add(...this.meshes, this.lines)
    this.root.add(this.body)
  }
  setPaper(sheet: PaperId) {
    for (const [material, back] of [[this.front, false], [this.back, true]] as const) { material.map?.dispose(); material.map = texture(sheet, back) as Texture; material.needsUpdate = true }
  }

  private build(corners: number, points: Point[], edges: number) {
    this.geometry.dispose(); this.edges.dispose()
    const uv = new Float32Array(corners * 2)
    points.forEach(([x, y], i) => { uv[i * 2] = x / WIDE + 0.5; uv[i * 2 + 1] = y / LONG })
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array(corners * 3), 3))
    // The shading comes from the triangles, but the shader still wants these.
    this.geometry.setAttribute('normal', new BufferAttribute(new Float32Array(corners * 3).fill(0.577), 3))
    this.geometry.setAttribute('uv', new BufferAttribute(uv, 2))
    this.edges.setAttribute('position', new BufferAttribute(new Float32Array(edges * 3), 3))
  }
  private receive(on: boolean) { for (const mesh of this.meshes) mesh.receiveShadow = on }

  /** Shows the sheet part way through a fold. */
  fold(stage: number, t: number) {
    const { pieces } = this.folding.stages[stage]!
    if (stage !== this.stage) {
      const sheet: Point[] = []
      for (const { corners } of pieces) for (let i = 1; i + 1 < corners.length; i++) sheet.push(corners[0]!.sheet, corners[i]!.sheet, corners[i + 1]!.sheet)
      this.build(sheet.length, sheet, pieces.reduce((n, p) => n + p.corners.length * 2, 0))
      this.stage = stage; this.rest = undefined
      this.receive(true)
      this.body.position.set(0, 0, LONG / 2000)
    }
    const position = this.geometry.attributes.position as BufferAttribute, line = this.edges.attributes.position as BufferAttribute
    let n = 0, m = 0
    this.folding.points(stage, t).forEach(p => {
      for (let i = 1; i + 1 < p.length; i++) for (const v of [p[0]!, p[i]!, p[i + 1]!]) position.setXYZ(n++, ...v)
      p.forEach((v, i) => { line.setXYZ(m++, ...v); line.setXYZ(m++, ...p[(i + 1) % p.length]!) })
    })
    position.needsUpdate = line.needsUpdate = true
    // A fresh sheet has no creases yet.
    this.lines.visible = stage > 0 || t > 0
  }
  /** Where a point in the fold is, in this plane's own space. */
  local([x, y, z]: Vec): Vec { return [x / 1000 + this.body.position.x, y / 1000 + this.body.position.y, z / 1000 + this.body.position.z] }

  /** Swaps the folded sheet for one that can bend. */
  finish() {
    const { triangles, sheet, lines } = this.folding.finished()
    this.build(sheet.length, sheet, lines.length)
    this.rest = { triangles, lines }; this.stage = -1
    this.tip = Math.min(...triangles.filter(([x]) => Math.abs(x) > this.folding.reach * 0.96).map(v => v[1]))
    this.receive(false); this.lines.visible = true
    this.body.position.set(0, -this.depth * 0.0006, this.folding.length * 0.00048)
    this.bend({ flex: 0, flutter: 0, crumple: 0, time: 0 })
  }
  bend({ flex, flutter, crumple, time }: Bend) {
    if (!this.rest) return
    this.lifted = flex * 11
    const { length, reach } = this.folding, { depth } = this
    const move = (to: BufferAttribute, from: Vec[]) => {
      from.forEach(([x, y, z], i) => {
        const out = Math.abs(x) / reach, back = 1 + z / length // 1 at the tail to 0 at the nose.
        y += out * out * (flex * 11 + flutter * 9 * Math.sin(time * 31 + back * 4 + (x > 0 ? 0 : 1.9)))
        // The trailing edge curls up a little to hold the nose up.
        y += Math.max(0, flex) * 5 * out * smooth(0.8, 1, back)
        const nose = length + z, k = crumple * smooth(length * 0.42, 0, nose)
        if (k > 0) {
          // It depends only on where a point is, so every layer crumples together.
          const a = nose * 0.16 + y * 0.09, b = x * 0.13
          z += k * (length * 0.17 + 7 * Math.sin(a * 1.7 + b))
          y += k * (depth * 0.35 * Math.sin(a + b * 1.3) + 9)
          x += k * (8 * Math.sin(a * 1.3 + 1) + 5 * Math.cos(b * 2.1 + a))
        }
        to.setXYZ(i, x, y, z)
      })
      to.needsUpdate = true
    }
    move(this.geometry.attributes.position as BufferAttribute, this.rest.triangles)
    move(this.edges.attributes.position as BufferAttribute, this.rest.lines)
  }
  /** The two wing tips, in this plane's own space. */
  get tips(): Vec[] {
    const { reach } = this.folding, z = -this.folding.length * 0.08
    return [-1, 1].map(s => this.local([s * reach * 0.97, this.tip + this.lifted, z]))
  }
  /** How far its lowest edge is below its middle. */
  get keel() { return this.depth * 0.0006 + 0.001 }
  dispose() {
    this.root.removeFromParent()
    this.geometry.dispose(); this.edges.dispose(); this.lines.material.dispose()
    for (const m of [this.front, this.back]) { m.map?.dispose(); m.dispose() }
  }
}

/** Small pictures of every design in one paper, for the chooser. They are drawn in a corner of the game's own canvas, just before the next frame covers them. */
export function portraits(renderer: WebGLRenderer, sheet: PaperId, width = 132, height = 92) {
  const scene = new Scene(), camera = new PerspectiveCamera(24, width / height, 0.01, 5), sun = new DirectionalLight('#fff3da', 2.4), canvas = renderer.domElement
  sun.position.set(-0.6, 1.4, 0.5)
  scene.add(sun, new AmbientLight('#dfeaf5', 1.5))
  const ratio = renderer.getPixelRatio(), pictures = {} as Record<DesignId, string>, full = canvas.clientHeight
  const clear = renderer.getClearAlpha()
  renderer.setClearAlpha(0); renderer.setScissorTest(true)
  for (const id of DESIGN_IDS) {
    const view = new PlaneView(id, sheet), w = clamp(width, 1, canvas.clientWidth), h = clamp(height, 1, full)
    view.finish()
    view.root.rotation.set(0.05, 0.75, 0.12, 'YXZ')
    scene.add(view.root)
    camera.position.set(0, 0.46, 0.5).multiplyScalar(view.folding.length / 290 * 0.55 + 0.52); camera.lookAt(0, -0.004, 0)
    renderer.setViewport(0, 0, w, h); renderer.setScissor(0, 0, w, h)
    renderer.render(scene, camera)
    const copy = document.createElement('canvas')
    copy.width = w * ratio; copy.height = h * ratio
    copy.getContext('2d')!.drawImage(canvas, 0, canvas.height - copy.height, copy.width, copy.height, 0, 0, copy.width, copy.height)
    pictures[id] = copy.toDataURL()
    view.dispose()
  }
  renderer.setClearAlpha(clear); renderer.setScissorTest(false)
  renderer.setViewport(0, 0, canvas.clientWidth, full)
  return pictures
}
