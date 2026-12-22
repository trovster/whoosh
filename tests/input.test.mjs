import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { modules } from './harness.mjs'

const { server, result: [{ lean, tipped }] } = await modules(['game/Input'])
after(() => server.close())
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} should be ${b}`)

test('leaning right is positive, whichever way up the device is held', () => {
  near(lean(0, 20), 20); near(lean(0, -20), -20)
  near(lean(20, 0, 90), 20); near(lean(-20, 0, 90), -20) // Turned to the left.
  near(lean(-20, 0, 270), 20); near(lean(20, 0, -90), -20) // Turned to the right.
  near(lean(0, -20, 180), 20)
})
test('a gentle lean is ignored, and a bigger one is a full turn', () => {
  assert.equal(tipped(1.5), 0); assert.equal(tipped(-40), -1); assert.equal(tipped(16), 1)
  assert.ok(tipped(9) > 0.4 && tipped(9) < 0.6)
})
