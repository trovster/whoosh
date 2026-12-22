import { smooth } from './Noise.ts'

/** The sports hall, in metres. x runs along it from the end where you start, z across it from the windows, and y up. */
export const HALL = { long: 34, wide: 20, high: 8 }
const SIDE = HALL.wide / 2
/** Where you throw from: beside the near hoop, facing the far one. */
export const START = { x: 2.5, z: -3.6, heading: Math.atan2(3.6, 26.9) }
/** The height you throw from. */
export const HAND = 1.6
/** How far the middle of the plane keeps from anything solid. */
export const SIZE = 0.13

/** [x from, x to, y from, y to, z from, z to] */
export type Box = [number, number, number, number, number, number]
/** The middle of each ring, and which way its board faces. */
export const HOOPS = [{ x: 4.575, y: 3.05, z: 0, face: 1 }, { x: HALL.long - 4.575, y: 3.05, z: 0, face: -1 }] as const
export const RING = 0.23
/** Anything this close to the middle of the net is caught. */
const CATCH = 0.42

export type Prop = 'board' | 'arm' | 'bench' | 'bars' | 'seats' | 'mats' | 'balls'
export const SOLIDS: { prop: Prop; box: Box }[] = [
  ...HOOPS.flatMap(({ x, face }) => {
    const back = x - face * 0.375, wall = face > 0 ? 0 : HALL.long, span = (a: number, b: number) => [Math.min(a, b), Math.max(a, b)] as const
    return [
      { prop: 'board' as const, box: [...span(back - face * 0.05, back), 2.9, 3.95, -0.9, 0.9] as Box },
      { prop: 'arm' as const, box: [...span(wall, back - face * 0.05), 3.3, 3.55, -0.3, 0.3] as Box },
    ]
  }),
  ...[7, 14.5, 22].map(x => ({ prop: 'bench' as const, box: [x, x + 3.2, 0, 0.42, -SIDE + 0.12, -SIDE + 0.45] as Box })),
  ...[7.5, 11, 14.5, 18, 21.5].map(x => ({ prop: 'bars' as const, box: [x, x + 3, 0.15, 2.9, SIDE - 0.2, SIDE] as Box })),
  { prop: 'seats', box: [HALL.long - 0.95, HALL.long, 0, 2.3, -8.6, -3] },
  { prop: 'mats', box: [0, 0.95, 0, 0.8, 4.4, 7.4] },
  { prop: 'balls', box: [28.4, 30.2, 0, 1.15, SIDE - 0.6, SIDE - 0.05] },
]

/** The windows are all in the wall at z = -10. */
export const WINDOWS = Array.from({ length: 8 }, (_, i) => ({ from: 0.95 + i * 4.1, to: 4.35 + i * 4.1 }))
export const SILL = 4
export const LINTEL = 7
/** How far the sunlight moves along the hall and falls for every metre it crosses. */
export const SUN = { along: -0.22, fall: 0.74 }
/** How much sun reaches a point: 0 in the shade to 1 in a beam. */
export function sunAt(x: number, y: number, z: number, soft = 0.12) {
  const across = z + SIDE, wx = x - SUN.along * across, wy = y + SUN.fall * across
  const between = (v: number, a: number, b: number) => smooth(a - soft, a + soft, v) * smooth(b + soft, b - soft, v)
  let light = 0
  for (const w of WINDOWS) light = Math.max(light, between(wx, w.from, w.to))
  return light * between(wy, SILL, LINTEL)
}

type Spot = { x: number; y: number; z: number }
export type Touch =
  | { on: 'floor' }
  | { on: 'net'; hoop: number }
  | { on: 'solid'; /** Pointing away from it. */ normal: Spot; /** A glancing touch, which only slides along. */ graze: boolean }
/** Touching a wall at less than this angle is a graze. */
const GLANCE = Math.sin(15 * Math.PI / 180)

/** What the plane has flown into, if anything. The net comes first, because it's the best thing to hit. */
export function touch(p: Spot, v: Spot): Touch | undefined {
  const hoop = HOOPS.findIndex(h => Math.hypot(p.x - h.x, p.z - h.z) < CATCH && p.y > h.y - 0.55 && p.y < h.y + 0.15)
  if (hoop >= 0) return { on: 'net', hoop }
  if (p.y < 0.05) return { on: 'floor' }
  const solid = (x: number, y: number, z: number): Touch | undefined => {
    const into = v.x * x + v.y * y + v.z * z
    return into < 0 ? { on: 'solid', normal: { x, y, z }, graze: !y && -into < GLANCE * Math.hypot(v.x, v.y, v.z) } : undefined
  }
  const wall = p.x < SIZE ? solid(1, 0, 0) : p.x > HALL.long - SIZE ? solid(-1, 0, 0) : p.z < SIZE - SIDE ? solid(0, 0, 1) : p.z > SIDE - SIZE ? solid(0, 0, -1) : p.y > HALL.high - SIZE ? solid(0, -1, 0) : undefined
  if (wall) return wall
  for (const { box: [x0, x1, y0, y1, z0, z1] } of SOLIDS) {
    // How deep it is behind each face. The shallowest one is the face it came through.
    const deep = [p.x - x0 + SIZE, x1 + SIZE - p.x, p.y - y0 + SIZE / 2, y1 + SIZE / 2 - p.y, p.z - z0 + SIZE, z1 + SIZE - p.z]
    if (deep.some(d => d <= 0)) continue
    const face = deep.indexOf(Math.min(...deep)), s = face % 2 ? 1 : -1
    return solid(face < 2 ? s : 0, face === 2 || face === 3 ? s : 0, face > 3 ? s : 0)
  }
}

/** The distance to the walls from a point on the floor. */
export function openness(x: number, z: number, heading: number) {
  const c = Math.cos(heading), s = Math.sin(heading)
  const along = (v: number, low: number, high: number, d: number) => d > 1e-9 ? (high - v) / d : d < -1e-9 ? (low - v) / d : Infinity
  return Math.min(along(x, 0, HALL.long, c), along(z, -SIDE, SIDE, s))
}
/** Where to throw from after landing at a point: a step away from the walls, facing the most open way. That has to be open to either side too, or it would always face a corner. */
export function standAt(x: number, z: number) {
  const spot = { x: Math.min(HALL.long - 1.3, Math.max(1.3, x)), z: Math.min(SIDE - 1.3, Math.max(1.3 - SIDE, z)), heading: 0 }
  // Not right under a board, or the throw would go straight into it.
  for (const h of HOOPS) if (Math.abs(spot.z) < 1.2 && Math.abs(spot.x - h.x) < 1.6) spot.z = spot.z < 0 ? -1.2 : 1.2
  let most = 0
  for (let i = 0; i < 64; i++) {
    const heading = i * Math.PI / 32, open = Math.min(...[-0.4, 0, 0.4].map(a => openness(spot.x, spot.z, heading + a)))
    if (open > most) { most = open; spot.heading = heading }
  }
  return spot
}
