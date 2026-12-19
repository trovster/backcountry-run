import './style.css'
import { Game } from './game/Game'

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
