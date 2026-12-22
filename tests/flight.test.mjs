import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [D, W] } = await modules(['sim/Designs', 'sim/Flight'])
after(() => server.close())
const { DESIGNS, DESIGN_IDS } = D, { STEP } = W, HAND = 1.6
const each = (name, run) => { for (const id of DESIGN_IDS) test(`${name}: ${id}`, () => run(DESIGNS[id], id)) }

const off = () => [false, 0], rhythm = f => [(f.at % 1.2) > 0.7, 0]
/** Flies in open space until it's on the floor. */
const fly = (trim, power, pilot, from = { x: 0, y: HAND, z: 0, heading: 0 }) => {
  const f = new W.Flight(trim, from, power)
  let top = f.y
  for (f.at = 0; f.y > 0.05 && f.at < 90; f.at += STEP) { f.step(...pilot(f)); top = Math.max(top, f.y) }
  return { f, time: f.at, top }
}
each('timing your holds makes a flight longer', ({ trim }) => {
  const alone = fly(trim, 1, off).time, timed = fly(trim, 1, rhythm).time, held = fly(trim, 1, () => [true, 0])
  assert.ok(alone > 6.5 && alone < 12, `${alone.toFixed(1)} s alone`)
  assert.ok(timed > alone * 1.35, `${timed.toFixed(1)} s timed, ${alone.toFixed(1)} s alone`)
  assert.ok(held.time < timed * 0.85, `${held.time.toFixed(1)} s held`)
})
each('holding on stalls it, and it recovers', ({ trim }) => {
  const f = new W.Flight(trim, { x: 0, y: 100, z: 0, heading: 0 }, 0.3)
  for (let i = 0; i < 900; i++) f.step(false, 0)
  assert.equal(f.stalls, 0)
  let t = 0
  while (!f.stalled && t < 5) { f.step(true, 0); t += STEP }
  assert.ok(t < 1.8, `stalled after ${t.toFixed(2)} s`)
  const y = f.y
  while (f.stalled) f.step(false, 0)
  while (f.climb < -0.2) f.step(false, 0)
  assert.ok(y - f.y < 4.5, `needed ${(y - f.y).toFixed(1)} m`)
})
each('nothing reaches the roof beams', ({ trim }) => {
  for (let on = 0; on < 3; on += 0.2) for (let long = 0; long < 3; long += 0.2) {
    const { top } = fly(trim, 1, f => [f.at > on && f.at < on + long, 0])
    assert.ok(top < 7.2, `${top.toFixed(2)} m`)
  }
})
each('it turns the way you steer, tightly enough for the hall', ({ trim }) => {
  const f = new W.Flight(trim, { x: 0, y: 100, z: 0, heading: 0 }, 0.4)
  for (let i = 0; i < 300; i++) f.step(false, 1)
  assert.ok(f.bank > 0.5)
  const h = f.heading
  f.step(false, 1)
  const radius = f.speed * Math.cos(f.climb) * STEP / (f.heading - h)
  assert.ok(radius > 1.5 && radius < 6.5, `${radius.toFixed(1)} m`)
})
