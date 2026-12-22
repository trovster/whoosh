import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { smooth } from '../sim/Noise.ts'

const LONG = 44
const WIDE = 0.0032
const along = new Vector3(), side = new Vector3(), here = new Vector3()

/** A thin white streak behind a wing tip. */
export class Trail {
  readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>
  private points: { at: Vector3; strength: number }[] = []
  constructor() {
    const g = new BufferGeometry(), index: number[] = []
    g.setAttribute('position', new BufferAttribute(new Float32Array(LONG * 6), 3)); g.setAttribute('color', new BufferAttribute(new Float32Array(LONG * 8).fill(1), 4))
    for (let i = 0; i + 1 < LONG; i++) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2)
    g.setIndex(index)
    this.mesh = new Mesh(g, new MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide }))
    this.mesh.frustumCulled = false; this.mesh.visible = false
  }
  clear() { this.points.length = 0; this.mesh.visible = false }
  /** Adds where the tip is now. Call it once for each step of the flight. */
  add(at: Vector3, strength: number) { this.points.unshift({ at: at.clone(), strength }); this.points.length = Math.min(this.points.length, LONG) }
  draw(eye: Vector3) {
    const { points } = this, position = this.mesh.geometry.attributes.position as BufferAttribute, colour = this.mesh.geometry.attributes.color as BufferAttribute
    this.mesh.visible = points.length > 2
    if (!this.mesh.visible) return
    for (let i = 0; i < LONG; i++) {
      const p = points[Math.min(i, points.length - 1)]!, q = points[Math.min(i + 1, points.length - 1)]!, o = points[Math.max(0, Math.min(i, points.length - 1) - 1)]!, fade = 1 - i / (LONG - 1)
      along.copy(o.at).sub(q.at); side.copy(eye).sub(p.at).cross(along).normalize().multiplyScalar(WIDE * (0.35 + fade * 0.65))
      position.setXYZ(i * 2, ...here.copy(p.at).add(side).toArray()); position.setXYZ(i * 2 + 1, ...here.copy(p.at).sub(side).toArray())
      const a = i < points.length ? p.strength * fade * fade * 0.7 * smooth(0.15, 0.75, eye.distanceTo(p.at)) : 0
      colour.setW(i * 2, a); colour.setW(i * 2 + 1, a)
    }
    position.needsUpdate = colour.needsUpdate = true
  }
}
