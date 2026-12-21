import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping } from 'three'
import { hash, lerp } from './Noise'
import { Surface } from './Roads'

/** Detail layer (an RGBA channel of the detail atlas) used by each surface. */
const LAYER: Record<number, number> = {
  [Surface.Grass]: 0, [Surface.Mud]: 1, [Surface.Dirt]: 1, [Surface.Rock]: 2, [Surface.Sand]: 3, [Surface.Water]: 3, [Surface.Tarmac]: 3,
}
export const surfaceLayer = (s: number) => LAYER[s] ?? 0

const N = 256
/** Periodic value noise: `cells` lattice cells across the tile. */
function tile(cells: number, seed: number) {
  const out = new Float32Array(N * N), step = cells / N
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x * step, fy = y * step, ix = Math.floor(fx), iy = Math.floor(fy)
    const tx = fx - ix, ty = fy - iy, u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty)
    const h = (a: number, b: number) => hash(((a % cells) + cells) % cells, ((b % cells) + cells) % cells, seed)
    out[y * N + x] = lerp(lerp(h(ix, iy), h(ix + 1, iy), u), lerp(h(ix, iy + 1), h(ix + 1, iy + 1), u), v)
  }
  return out
}
const fbm = (seed: number, cells: number[]) => {
  const layers = cells.map((c, i) => tile(c, seed + i * 17)), out = new Float32Array(N * N)
  let total = 0; cells.forEach((_, i) => total += .5 ** i)
  for (let i = 0; i < out.length; i++) { let v = 0; layers.forEach((l, k) => v += (l[i]! - .5) * .5 ** k); out[i] = v / total }
  return out
}
/** Periodic cellular noise: returns edge distance (F2 - F1) and a per-cell tone. */
function cells(grid: number, seed: number) {
  const edge = new Float32Array(N * N), tone = new Float32Array(N * N), size = N / grid
  const pt = (cx: number, cy: number) => { const wx = ((cx % grid) + grid) % grid, wy = ((cy % grid) + grid) % grid; return [cx + hash(wx, wy, seed), cy + hash(wx, wy, seed + 5), hash(wx, wy, seed + 9)] as const }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const px = x / size, py = y / size, gx = Math.floor(px), gy = Math.floor(py)
    let f1 = 9, f2 = 9, id = 0
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const [qx, qy, t] = pt(gx + i, gy + j), d = Math.hypot(qx - px, qy - py)
      if (d < f1) { f2 = f1; f1 = d; id = t } else if (d < f2) f2 = d
    }
    edge[y * N + x] = f2 - f1; tone[y * N + x] = id
  }
  return { edge, tone }
}

/** Tiling detail atlas, one surface per channel: R turf, G dirt and mud, B cracked rock, A fine grit for sand and tarmac. */
export function detailAtlas() {
  const grass = fbm(3, [8, 16, 32]), dirt = fbm(7, [6, 12, 24, 48]), rockFbm = fbm(11, [8, 24, 64]), grit = fbm(13, [4, 48, 96])
  const rock = cells(7, 21), rock2 = cells(19, 23)
  const bytes = new Uint8Array(N * N * 4), byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)))
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x
    const r = .5 + grass[i]! * .9
    const g = .5 + dirt[i]! * 1.1 + (hash(x, y, 5) > .99 ? .16 : 0)
    const crack = Math.min(1, rock.edge[i]! / .1), crack2 = Math.min(1, rock2.edge[i]! / .12)
    const b = .28 + (rock.tone[i]! - .5) * .26 + rockFbm[i]! * .6 + crack * .22 + crack2 * .1
    const a = .5 + (hash(x, y, 8) - .5) * .2 + grit[i]! * .5 + Math.sin((x + grit[i]! * 90) * Math.PI * 2 / N * 8) * .05
    bytes.set([byte(r), byte(g), byte(b), byte(a)], i * 4)
  }
  const tex = new DataTexture(bytes, N, N)
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.magFilter = LinearFilter; tex.minFilter = LinearMipmapLinearFilter
  tex.anisotropy = 4; tex.generateMipmaps = true; tex.needsUpdate = true
  return tex
}
