import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [D, W, H, P, N] } = await modules(['sim/Designs', 'sim/Flight', 'sim/Hall', 'sim/Play', 'sim/Noise'])
after(() => server.close())
const { DESIGNS, DESIGN_IDS } = D, { HOOPS, START } = H, { STEP } = W

const off = () => [false, 0]
/** One throw from wherever the plane is, until it ends. */
const toss = (play, power, pilot) => {
  play.throw(power)
  for (let at = 0; play.phase === 'flying'; at += STEP) { assert.ok(at < 60, 'still flying after a minute'); play.step(...pilot(play.flight, at)) }
  return play.phase
}

const run = (play, seconds) => { const said = []; for (let t = 0; t < seconds; t += STEP) { play.step(false, 0); said.push(...play.read().map(n => n.type)) } return said }
test('landing on the floor carries on from there', () => {
  const play = new P.Play(DESIGNS.dart.trim)
  toss(play, 0.3, off)
  assert.equal(play.phase, 'sliding')
  const { x } = play.pose
  run(play, 3.5)
  assert.equal(play.phase, 'ready')
  assert.ok(play.spot.x > x - 0.2 && play.spot.x > START.x + 3)
  assert.equal(play.crumple, 0)
})
test('hitting a wall crumples the nose and goes back to the start', () => {
  const play = new P.Play(DESIGNS.dart.trim)
  toss(play, 1, off)
  assert.equal(play.phase, 'falling')
  assert.ok(play.crumple > 0.4)
  const said = run(play, 1.6)
  assert.ok(said.includes('leave') && said.includes('back'))
  assert.equal(play.phase, 'ready')
  assert.equal(play.spot.x, START.x)
  run(play, 1)
  assert.equal(play.crumple, 0)
})
test('the net holds on until you tap', () => {
  const play = new P.Play(DESIGNS.dart.trim)
  play.throw(0.5)
  Object.assign(play.flight, { x: HOOPS[0].x + 0.6, y: 3, z: 0, heading: Math.PI, climb: 0 })
  run(play, 0.3)
  assert.equal(play.phase, 'snagged')
  run(play, 30)
  assert.equal(play.phase, 'snagged')
  assert.ok(Math.hypot(play.pose.x - HOOPS[0].x, play.pose.z) < 0.3 && play.pose.y > 2.5)
  play.tap()
  assert.equal(play.phase, 'dropping')
  run(play, 2)
  assert.equal(play.phase, 'ready')
  assert.equal(play.spot.x, START.x)
})
test('a thousand random throws all end, inside the hall', () => {
  const random = N.mulberry32(11)
  for (let i = 0; i < 1000; i++) {
    const play = new P.Play(DESIGNS[DESIGN_IDS[i % DESIGN_IDS.length]].trim), a = random() * 9, b = random() * 9
    play.spot = H.standAt(random() * 34, random() * 20 - 10)
    toss(play, random(), (_, at) => [Math.sin(at * a) > 0.2, Math.sin(at * b + a)])
    for (let t = 0; t < 40 * 60 && play.phase !== 'ready'; t++) {
      play.step(false, 0)
      if (play.phase === 'snagged') play.tap()
      const p = play.pose
      assert.ok(Object.values(p).every(Number.isFinite))
      assert.ok(p.x > -0.1 && p.x < 34.1 && Math.abs(p.z) < 10.1 && p.y > -0.01 && p.y < 8, JSON.stringify(p))
    }
    assert.equal(play.phase, 'ready')
  }
})
