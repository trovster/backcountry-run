import type { Track } from './Track'
import { colours, type Race } from './Race'

export function formatTime(seconds: number) {
  const ticks = Math.round(seconds*100)
  return Math.floor(ticks/6000) + ':' + ((ticks%6000)/100).toFixed(2).padStart(5,'0')
}

export function drawCircuit(canvas: HTMLCanvasElement, track: Track, race?: Race) {
  const ctx = canvas.getContext('2d')!, w = canvas.width, h = canvas.height
  ctx.clearRect(0,0,w,h)
  const xs = track.points.map(p=>p.x), zs = track.points.map(p=>p.z)
  const left = Math.min(...xs), right = Math.max(...xs), top = Math.max(...zs), bottom = Math.min(...zs)
  const scale = .81*Math.min(w/(right-left),h/(top-bottom))
  const x = (n:number) => w/2+(n-(left+right)/2)*scale, z = (n:number) => h/2-(n-(top+bottom)/2)*scale
  ctx.lineJoin = 'round'
  ctx.beginPath()
  for (const p of track.points) ctx.lineTo(x(p.x),z(p.z))
  ctx.closePath()
  ctx.strokeStyle = '#06111b'; ctx.lineWidth = 15; ctx.stroke()
  ctx.strokeStyle = '#fff3d5'; ctx.lineWidth = 8; ctx.stroke()
  const start = track.points[0]
  ctx.fillStyle = '#ffad21'
  ctx.fillRect(x(start.x)-9,z(start.z)-9,18,18)
  if (!race) return
  for (let i=race.racers.length-1;i>=0;i--) {
    const {car,finish} = race.racers[i]
    if (finish && i) continue
    ctx.save()
    ctx.translate(x(car.position.x),z(car.position.z))
    ctx.rotate(Math.atan2(car.forward.x,car.forward.z))
    ctx.fillStyle = '#'+colours[i].toString(16).padStart(6,'0')
    ctx.strokeStyle = i ? '#122331' : '#fffef0'; ctx.lineWidth = 3
    ctx.beginPath()
    if(i) ctx.arc(0,0,8,0,2*Math.PI)
    else { ctx.moveTo(0,-18); ctx.lineTo(13,13); ctx.lineTo(0,8); ctx.lineTo(-13,13); ctx.closePath() }
    ctx.fill(); ctx.stroke(); ctx.restore()
  }
}
