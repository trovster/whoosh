import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [D, W, H, P, N] } = await modules(['sim/Designs', 'sim/Flight', 'sim/Hall', 'sim/Play', 'sim/Noise'])
after(() => server.close())
const { DESIGNS, DESIGN_IDS } = D, { HALL, HOOPS, START, HAND } = H, { STEP } = W
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
const each = (name, run) => { for (const id of DESIGN_IDS) test(`${name}: ${id}`, () => run(DESIGNS[id], id)) }

/** One throw from wherever the plane is, until it ends. */
const toss = (play, power, pilot) => {
  play.throw(power)
  for (let at = 0; play.phase === 'flying'; at += STEP) { assert.ok(at < 60, 'still flying after a minute'); play.step(...pilot(play.flight, at)) }
  return play.phase
}
const from = (play, spot) => { play.spot = { ...spot }; play.phase = 'ready'; return play }
each('the far net can be reached', ({ trim }, id) => {
  const play = new P.Play(trim), hoop = HOOPS[1]
  const spots = [START, H.standAt(15, 4), H.standAt(19, -3)]
  const caught = spots.map(spot => {
    let n = 0, tries = 0
    for (let power = 0.4; power <= 1.01; power += 0.1) for (let on = 0; on < 4; on += 0.25) for (let long = 0; long <= 1; long += 0.25) {
      tries++
      const pilot = (f, at) => [at > on && at < on + long, N.clamp(wrap(Math.atan2(hoop.z - f.z, hoop.x - f.x) - f.heading) * 4, -1, 1)]
      if (toss(from(play, spot), power, pilot) === 'snagged' && play.hoop === 1) n++
    }
    return n / tries
  })
  assert.ok(Math.max(...caught) > 0.02, `${id}: ${caught.map(c => (c * 100).toFixed(0) + '%')}`)
})
test('from anywhere on the floor, there is a long way to throw', () => {
  for (let x = 0; x <= HALL.long; x += 0.5) for (let z = -10; z <= 10; z += 0.5) {
    const s = H.standAt(x, z)
    assert.ok(H.openness(s.x, s.z, s.heading) > 17)
    assert.equal(H.touch({ ...s, y: HAND }, { x: Math.cos(s.heading), y: 0, z: Math.sin(s.heading) }), undefined)
  }
})
test('the start is in the sun, and the shade is dark', () => {
  assert.ok(H.sunAt(START.x, 0, START.z) > 0.9)
  assert.equal(H.sunAt(START.x, 0, 8), 0)
  assert.equal(H.sunAt(17, 7.8, -5), 0)
})
test('a glancing touch slides along a wall, and a straight one does not', () => {
  const at = { x: 15, y: 5, z: 9.95 }
  assert.deepEqual(H.touch(at, { x: 5, y: 0, z: 0.8 }), { on: 'solid', normal: { x: 0, y: 0, z: -1 }, graze: true })
  assert.equal(H.touch(at, { x: 5, y: 0, z: 3 }).graze, false)
  assert.equal(H.touch(at, { x: 5, y: 0, z: -3 }), undefined)
})
