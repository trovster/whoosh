import './style.css'
import { Game } from './game/Game.ts'
import type { Options } from './game/Game.ts'
import { PAPER_IDS } from './game/Papers.ts'
import { DESIGN_IDS } from './sim/Designs.ts'

declare global {
  interface Window {
    /** Lights the dots on the loading screen, 0 to 1. Both are in index.html. */
    loaded(part: number): void
    failed(text: string): void
  }
}

// iOS home-screen apps under the translucent status bar can lay out one status bar short of the screen, leaving a strip at the
// bottom, and report it inconsistently. A full-screen app is the size of the screen, so when the window is full width, size the
// game from the screen (--app-h) instead of the viewport.
if ((navigator as Navigator & { standalone?: boolean }).standalone) {
  const root = document.documentElement
  root.classList.add('standalone')
  const fit = () => {
    const short = Math.min(screen.width, screen.height), long = Math.max(screen.width, screen.height), w = root.clientWidth
    root.style.setProperty('--app-h', w === short ? `${long}px` : w === long ? `${short}px` : '100%')
  }
  new ResizeObserver(fit).observe(root)
  addEventListener('load', fit)
}

// ?plane=arrow and ?paper=graph choose for you, ?at=fold|hand|air|net skips ahead, ?touch shows the touch controls and ?stats the numbers.
const params = new URLSearchParams(location.search), app = document.getElementById('app')!
const pick = <T extends string>(key: string, from: readonly T[]) => from.find(id => id === params.get(key))
try {
  // The mat and the newspaper are drawn with this font, or one like it.
  await Promise.race([document.fonts.load('600 16px Outfit'), new Promise(done => setTimeout(done, 1500))])
  const game = new Game(app, {
    plane: pick('plane', DESIGN_IDS), paper: pick('paper', PAPER_IDS), at: pick<NonNullable<Options['at']>>('at', ['fold', 'hand', 'air', 'net']), stats: params.has('stats'),
  })
  if (import.meta.env.DEV) Object.assign(window, { game })
  if (import.meta.hot) import.meta.hot.dispose(() => game.dispose())
} catch (error) {
  app.dataset.state = 'failed'
  window.failed('Whoosh needs WebGL. Turn on graphics acceleration and reload to fold a plane.')
  console.error(error)
}

// Offline: sw.js (emitted by the build) precaches the whole game. Needs https or localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
