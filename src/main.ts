import './style.css'
import { Game } from './game/Game'

// iOS home-screen apps under the translucent status bar can lay out one status bar short of the screen, leaving a strip at the
// bottom, and report it inconsistently. A full-screen app is the size of the screen, so when the window is full width, size the
// game from the screen (--app-h) instead of the viewport, as page content: iOS doesn't paint position: fixed in that strip.
// The portrait edge fades are only for Safari tabs' own bars.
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

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = '<canvas id="drive" aria-label="Backcountry Run game world"></canvas>'
const canvas = app.querySelector<HTMLCanvasElement>('canvas')!
const params = new URLSearchParams(location.search)
const seedParam = Number(params.get('seed') ?? 1847)
const seed = Number.isFinite(seedParam) ? seedParam >>> 0 : 1847
try {
  const game = new Game(canvas, app, seed, params.has('stats'))
  if (import.meta.env.DEV) Object.assign(window, { game })
  if (import.meta.hot) import.meta.hot.dispose(() => game.dispose())
} catch (error) {
  document.getElementById('splash')?.remove()
  app.innerHTML = '<div class="boot">The valley needs WebGL.<span>Enable graphics acceleration and reload to drive.</span></div>'
  console.error(error)
}

// Offline: sw.js (emitted by the build) precaches the whole game. Needs https or localhost.
if (import.meta.env.PROD && 'serviceWorker' in navigator) navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
