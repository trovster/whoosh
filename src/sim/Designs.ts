import { both, down } from './Fold.ts'
import type { Folds, Point } from './Fold.ts'

/** How a plane flies. Speeds are in metres a second. */
export interface Trim {
  /** The speed where it glides furthest, and how many metres it covers there for each one it drops. */
  best: number
  glide: number
  /** The share of its best speed where it stalls. */
  stall: number
  /** Its steepest bank in degrees, and how quickly it rolls into it. */
  bank: number
  roll: number
  /** The hardest throw. */
  throw: number
}
export interface Design { name: string; about: string; folds: Folds; trim: Trim }

const corners = both({ a: [0, 297], b: [105, 192] })
const straight = (x: number): [Point, Point] => [[x, 297], [x, 0]]

export const DESIGNS = {
  dart: {
    name: 'Dart', about: 'Fast and straight',
    folds: { flaps: [...corners, ...both({ a: [0, 297], b: [105, 43.5] })], wing: [[6, 297], [24, 0]], dihedral: 8 },
    trim: { best: 5, glide: 11, stall: 0.74, bank: 52, roll: 4.2, throw: 13 },
  },
  classic: {
    name: 'Classic', about: 'Good at everything',
    folds: { flaps: corners, wing: straight(34), dihedral: 9 },
    trim: { best: 4.2, glide: 11.5, stall: 0.72, bank: 45, roll: 3.8, throw: 11.5 },
  },
  glider: {
    name: 'Glider', about: 'Slow, and stays up longest',
    folds: { flaps: [...corners, ...both({ a: [0, 297], b: [105, 120] })], wing: straight(28), dihedral: 10 },
    trim: { best: 3.5, glide: 13.5, stall: 0.72, bank: 38, roll: 2.8, throw: 10.5 },
  },
  swift: {
    name: 'Swift', about: 'Turns on the spot',
    folds: { flaps: [...corners, down(215), ...both({ a: [0, 215], b: [105, 110] })], wing: straight(18), tip: straight(82), dihedral: 6 },
    trim: { best: 4.2, glide: 11, stall: 0.72, bank: 48, roll: 4.8, throw: 12 },
  },
  hammer: {
    name: 'Hammer', about: 'Heavy nose, hard to stall',
    folds: { flaps: [...corners, ...both({ a: [0, 297], b: [105, 43.5] }), down(222)], wing: [[17, 297], [20, 0]], dihedral: 8 },
    trim: { best: 4.7, glide: 10, stall: 0.64, bank: 48, roll: 3.8, throw: 12.5 },
  },
  arrow: {
    name: 'Arrow', about: 'The furthest flyer',
    folds: {
      flaps: [
        ...corners,
        // Down, then most of the way back, so the point sticks out past the front edge.
        { ...down(136), mark: true } as Folds['flaps'][number],
        { kind: 'flap', creases: [{ a: [105, 82], b: [-105, 82], on: 'flap' }], mark: true },
        { kind: 'turn' },
        // The front edge and the point behind it fold in together.
        ...both({ a: [0, 136], b: [105, 37], on: 'base' }, { a: [0, 191], b: [64, 82], on: 'flap' }),
        { kind: 'turn' },
      ],
      wing: straight(17), tip: straight(89), dihedral: 7,
    },
    trim: { best: 4.6, glide: 13, stall: 0.74, bank: 49, roll: 4, throw: 13 },
  },
} satisfies Record<string, Design>
export type DesignId = keyof typeof DESIGNS
export const DESIGN_IDS = Object.keys(DESIGNS) as DesignId[]
