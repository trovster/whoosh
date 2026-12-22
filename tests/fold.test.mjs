import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [F, D] } = await modules(['sim/Fold', 'sim/Designs'])
after(() => server.close())
const { DESIGNS, DESIGN_IDS } = D
const each = (name, run) => { for (const id of DESIGN_IDS) test(`${name}: ${id}`, () => run(DESIGNS[id], id)) }

const sum = list => list.reduce((a, b) => a + b, 0)
each('folding keeps every bit of the paper', ({ folds }) => {
  for (const { pieces } of new F.Folding(folds).stages) assert.ok(Math.abs(sum(pieces.map(F.facetArea)) - 210 * 297) < 0.5)
})
each('each fold starts where the last one ended', ({ folds }) => {
  const f = new F.Folding(folds), extent = (stage, t) => {
    const p = f.points(stage, t).flat()
    return [0, 1, 2].flatMap(k => [Math.min(...p.map(v => v[k])), Math.max(...p.map(v => v[k]))])
  }
  for (let i = 1; i < f.stages.length; i++) extent(i, 0).forEach((v, k) => assert.ok(Math.abs(v - extent(i - 1, 1)[k]) < 0.01, `stage ${i}: ${v} and ${extent(i - 1, 1)[k]}`))
})
each('flat folds lie flat, and the finished plane is the same on both sides', ({ folds }) => {
  const f = new F.Folding(folds)
  f.stages.forEach(({ kind, pieces }, i) => {
    if (kind !== 'flap') return
    const layers = Math.max(...pieces.map(p => p.to)) + 1
    for (const v of f.points(i, 1).flat()) assert.ok(v[1] >= 0 && v[1] <= layers * F.LAYER + 1e-6)
    assert.ok(Math.max(...f.points(i, 0.5).flat().map(v => v[1])) > 8, 'the flap should lift')
  })
  const p = f.points(f.stages.length - 1, 1).flat(), left = Math.min(...p.map(v => v[0])), right = Math.max(...p.map(v => v[0]))
  assert.ok(Math.abs(left + right) < 1, `${left} and ${right}`)
  assert.ok(right > 50 && f.length > 150)
})
each('every fold has a line to swipe, on the paper', ({ folds }) => {
  const f = new F.Folding(folds)
  f.stages.forEach(({ kind }, i) => {
    if (kind === 'turn') return assert.equal(f.guide(i, 0), undefined)
    const [a, b] = f.guide(i, 0), length = Math.hypot(...a.map((v, k) => v - b[k]))
    assert.ok(length > 50 && length < 300, `${kind} is ${length} mm`)
  })
})
each('the finished plane is cut small enough to bend', ({ folds }) => {
  const { triangles, sheet } = new F.Folding(folds).finished()
  assert.equal(triangles.length, sheet.length)
  assert.ok(triangles.length / 3 < 5000, `${triangles.length / 3} triangles`)
  for (const [x, y] of sheet) assert.ok(Math.abs(x) < 105.01 && y > -0.01 && y < 297.01)
  assert.ok(triangles.flat().every(Number.isFinite))
})
