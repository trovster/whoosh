// Draws public/assets/ui/logo.svg and brand/icon.svg from the same plane: node brand/make.mjs
import { writeFileSync } from 'node:fs'
const CREAM = '#fff8e8', BLUE = '#1f5f9f'
const line = (...p) => 'M' + p.map(([x, y]) => `${+x.toFixed(1)} ${+y.toFixed(1)}`).join('L')
// The plane: a nose, two wings and the fold between them, seen from behind and above.
const plane = (x, y, k) => {
  const at = p => p.map(([a, b]) => [x + a * k, y + b * k])
  const nose = [200, 0], left = [0, 62], right = [92, 150], dip = [70, 82], keel = [64, 124], inner = [100, 96]
  return [line(...at([nose, left, dip, nose])), line(...at([nose, inner, right, nose])), line(...at([dip, keel, inner])), line(...at([keel, [83, 109]]))].join('')
}
// Letters folded out of one long strip.
const H = 118
const letters = [
  [152, (x, y) => line([x, y], [x + 34, y + H], [x + 67, y + 34], [x + 100, y + H], [x + 134, y])],
  [92, (x, y) => line([x, y], [x, y + H]) + line([x + 72, y], [x + 72, y + H]) + line([x, y + 74], [x + 72, y + 44])],
  [116, (x, y) => line([x + 26, y], [x + 72, y], [x + 98, y + H / 2], [x + 72, y + H], [x + 26, y + H], [x, y + H / 2], [x + 26, y]) + line([x, y + H / 2], [x + 72, y])],
  [116, (x, y) => line([x + 26, y], [x + 72, y], [x + 98, y + H / 2], [x + 72, y + H], [x + 26, y + H], [x, y + H / 2], [x + 26, y]) + line([x + 98, y + H / 2], [x + 26, y + H])],
  [98, (x, y) => line([x + 76, y], [x + 18, y], [x, y + 32], [x + 76, y + 82], [x + 58, y + H], [x, y + H])],
  [72, (x, y) => line([x, y], [x, y + H]) + line([x + 72, y], [x + 72, y + H]) + line([x, y + 44], [x + 72, y + 74])],
]
let x = 24, word = ''
for (const [wide, draw] of letters) { word += draw(x, 178); x += wide + 10 }
const wide = x - 10 + 24
// The way it flew: up from under the word.
const trail = `M40 128C170 60 250 150 340 122S${wide - 268} 96 ${wide - 232} 92`
const style = `fill="none" stroke="${CREAM}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"`
writeFileSync(new URL('../public/assets/ui/logo.svg', import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wide} 320" width="${wide}" height="320"><g ${style}><path d="${word}"/><path d="${plane(wide - 216, 14, 0.92)}"/><path d="${trail}" stroke-dasharray="1 24"/></g></svg>\n`)
const grid = Array.from({ length: 9 }, (_, i) => `M${(i + 1) * 51.2} 0V512M0 ${(i + 1) * 51.2}H512`).join('')
writeFileSync(new URL('icon.svg', import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><path fill="${BLUE}" d="M0 0h512v512H0z"/><path d="${grid}" stroke="#d6e8f6" stroke-opacity=".16" stroke-width="3"/><path d="${plane(56, 112, 2)}" fill="none" stroke="${CREAM}" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/></svg>\n`)
