// Remakes the icons, brand/splash.webp and the social card: npm run artwork. See docs/artwork.md.
// It starts its own dev server, and needs Playwright's headless Chromium, or Chrome (or set CHROME_BIN).
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'

const ROOT = resolve(import.meta.dirname, '..')
const cache = join(homedir(), 'Library/Caches/ms-playwright')
const BIN = [process.env.CHROME_BIN, ...(existsSync(cache) ? readdirSync(cache).filter(d => d.startsWith('chromium_headless_shell-')).map(d => join(cache, d, 'chrome-headless-shell-mac-arm64/chrome-headless-shell')) : []), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!BIN) throw new Error('No Chrome found: set CHROME_BIN')
const work = mkdtempSync(join(tmpdir(), 'artwork-')), portFile = join(work, 'chrome/DevToolsActivePort')
const sleep = ms => new Promise(r => setTimeout(r, ms))
const read = file => readFileSync(join(ROOT, file), 'utf8')
const dataUrl = (type, text) => `data:${type};base64,${Buffer.from(text).toString('base64')}`

// No reloading: the page must hold still even if someone is editing the game.
const server = await createServer({ root: ROOT, cacheDir: join(work, 'vite'), logLevel: 'error', server: { host: '127.0.0.1', port: 5390, hmr: false, watch: null } })
let chrome
try {
  await server.listen()
  const URL_ = server.resolvedUrls.local[0]
  chrome = spawn(BIN, ['--headless', '--remote-debugging-port=0', `--user-data-dir=${join(work, 'chrome')}`, '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore' })
  for (let t = 0; !existsSync(portFile) || !readFileSync(portFile, 'utf8').includes('\n'); t++) {
    if (t > 100) throw new Error('Chrome did not start')
    await sleep(100)
  }
  const target = (await (await fetch(`http://127.0.0.1:${readFileSync(portFile, 'utf8').split('\n')[0]}/json/list`)).json()).find(t => t.type === 'page')
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(data), call = pending.get(msg.id)
    if (!call) return
    pending.delete(msg.id); msg.error ? call.rej(new Error(msg.error.message)) : call.res(msg.result)
  }
  const send = (method, params = {}) => new Promise((res, rej) => { const n = ++id; pending.set(n, { res, rej }); ws.send(JSON.stringify({ id: n, method, params })) })
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  const open = async (url, width, height) => {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await send('Page.navigate', { url })
    await sleep(500)
  }
  const save = (file, base64) => {
    const bytes = Buffer.from(base64, 'base64')
    mkdirSync(join(ROOT, file, '..'), { recursive: true }); writeFileSync(join(ROOT, file), bytes)
    console.log(`${file}  ${Math.round(bytes.length / 1024)} KB`)
  }
  const shot = async (options = {}) => (await send('Page.captureScreenshot', { format: 'png', ...options })).data
  if (process.argv.includes('--newspaper')) {
    // Use the game's flat canvas without loading its scene.
    await open(`${URL_}src/game/Papers.ts`, 1050, 1485)
    const webp = await run(`(async () => {
      const { sheet } = await import('/src/game/Papers.ts')
      const canvas = sheet('news')
      if (canvas.width !== 1050 || canvas.height !== 1485) throw new Error('Expected a 1050 × 1485 portrait newspaper')
      return canvas.toDataURL('image/webp', 0.94).split(',')[1]
    })()`)
    save('brand/newspaper.webp', webp)
  } else {
    await send('Page.enable')

    // 1. Icons, square and full-bleed: iOS and Android cut their own corners.
    const icon = dataUrl('image/svg+xml', read('brand/icon.svg')), logo = dataUrl('image/svg+xml', read('public/assets/ui/logo.svg'))
    for (const [name, size] of [['favicon-32', 32], ['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512]]) {
      await open(dataUrl('text/html', `<body style="margin:0"><img src="${icon}" style="display:block;width:100vw">`), size, size)
      save(`public/assets/ui/${name}.png`, await shot())
    }

    // 2. The loading screen's logo as pixels, for the launch images: as wide as an iPhone needs it (420 px at 3x).
    save('brand/splash.webp', (await run(`(async () => {
      const image = new Image(); image.src = '${dataUrl('image/svg+xml', read('brand/splash.svg'))}'; await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), { width: 1260, height: 664 })
      canvas.getContext('2d').drawImage(image, 0, 0, 1260, 664)
      return canvas.toDataURL('image/webp', 0.92)
    })()`)).split(',')[1])

    // 3. The social card: a plane crossing the sunbeams. Time only passes when the script says so, so it comes out the same every time.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.requestAnimationFrame = () => 0' })
    await open(`${URL_}?at=air&plane=dart&paper=red`, 1200, 630)
    for (let t = 0; !(await run('!!window.game')); t++) {
      if (t > 300) throw new Error('The game did not load')
      await sleep(100)
    }
    await run(`(async () => {
      document.querySelectorAll('#app > :not(canvas), #splash').forEach(e => e.style.display = 'none')
      game.ratio = 2; game.resize() // Twice the pixels, for smooth edges.
      const V = game.camera.position.constructor, f = game.play.flight
      Object.assign(f, { x: 10.6, y: 2.6, z: -0.6, heading: 0.1, climb: 0.02, bank: -0.12 })
      const step = game.input.constructor.prototype
      Object.defineProperty(step, 'steer', { get: () => -0.35 })
      for (let i = 0; i < 46; i++) game.frame(game.last + 1000 / 60)
      const { x, y, z } = game.plane.root.position
      game.behind = () => ({ eye: new V(x - 0.33, y + 0.2, z + 0.36), at: new V(x + 0.03, y, z), fov: 46, roll: 0.06, dx: 285, dy: 40 })
      Object.defineProperty(game.plane.sun, 'value', { get: () => 1, set() {} }) // It has just flown into the light.
      game.draw(0)
      const image = new Image(); image.src = '${logo}'
      image.style.cssText = 'position:absolute;left:48px;top:128px;width:560px;filter:drop-shadow(0 3px 18px rgb(20 50 40 / 0.55))'
      const line = Object.assign(document.createElement('p'), { textContent: 'Fold, throw, fly.' })
      line.style.cssText = 'position:absolute;left:48px;top:386px;width:560px;text-align:center;font-size:42px;font-weight:600;text-shadow:0 2px 16px rgb(20 50 40 / 0.7)'
      game.root.append(image, line)
      await image.decode()
    })()`)
    await sleep(300)
    save('public/assets/img/og-image.jpg', await shot({ format: 'jpeg', quality: 88 }))
  }
  ws.close()
} finally {
  chrome?.kill('SIGKILL')
  await server.close()
  rmSync(work, { recursive: true, force: true, maxRetries: 4 })
}
