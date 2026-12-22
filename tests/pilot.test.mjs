import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const { server, result: [D, W, H, P, N] } = await modules(['sim/Designs', 'sim/Flight', 'sim/Hall', 'sim/Play', 'sim/Noise'])
after(() => server.close())
const { DESIGNS, DESIGN_IDS } = D, { START } = H, { STEP } = W
const each = (name, run) => { for (const id of DESIGN_IDS) test(`${name}: ${id}`, () => run(DESIGNS[id], id)) }

/** Steers like a person: four times a second it looks at where left, straight on and right would lead, and acts on it a quarter of a second later. */
const careful = (hold = () => false) => {
  let now = 0, next = 0, tick = 0
  return (f, at) => {
    if (tick++ % 15 === 0) {
      now = next
      const clear = [0, -1, 1].map(steer => {
        const g = Object.assign(Object.create(W.Flight.prototype), f)
        let t = 0, hit
        for (; t < 110 && !(hit = H.touch(g, g.velocity)); t += 2) g.step(false, t < 15 ? now : steer, STEP * 2)
        // Staying on course is worth a little, or it would dither.
        return (hit?.on === 'solid' && !hit.graze ? t : 110) * 10 + Math.min(H.openness(g.x, g.z, g.heading), 14) * 3 + (steer === now ? 40 : 0)
      })
      next = [0, -1, 1][clear.indexOf(Math.max(...clear))]
    }
    return [hold(at), now]
  }
}
/** One throw from wherever the plane is, until it ends. */
const toss = (play, power, pilot) => {
  play.throw(power)
  for (let at = 0; play.phase === 'flying'; at += STEP) { assert.ok(at < 60, 'still flying after a minute'); play.step(...pilot(play.flight, at)) }
  return play.phase
}
const from = (play, spot) => { play.spot = { ...spot }; play.phase = 'ready'; return play }
each('there is room to turn, from the start and from the floor', ({ trim }) => {
  const random = N.mulberry32(3), play = new P.Play(trim), hold = at => at % 1.2 > 0.7
  let start = 0, floor = 0
  for (let i = 0; i < 100; i++) {
    if (toss(from(play, START), 0.6 + random() * 0.4, careful(i % 2 ? hold : undefined)) === 'falling') start++
    if (toss(from(play, H.standAt(random() * 34, random() * 20 - 10)), 0.3 + random() * 0.7, careful(i % 2 ? hold : undefined)) === 'falling') floor++
  }
  assert.ok(start <= 25 && floor <= 25, `of 100, ${start} crashed from the start and ${floor} from the floor`)
})
