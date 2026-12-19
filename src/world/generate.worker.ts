/// <reference lib="webworker" />
import { World } from './World'

self.onmessage = (event: MessageEvent<number>) => {
  try {
    const data = World.generate(event.data).data
    self.postMessage({ data }, { transfer: [data.heights.buffer, data.surfaces.buffer, data.water.buffer] })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}
