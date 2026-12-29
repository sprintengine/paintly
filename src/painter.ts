// Paints away from the page, so that the page stays quick to the touch.
import { paint } from './painting'
import type { Picture, Size, Style } from './painting'

export interface Job {
  guide: Picture
  size: Size
  style: Style
  /** Whether to send the painting while it is being made. */
  watch: boolean
}

export interface Stage {
  done: number
  painting?: Uint8ClampedArray<ArrayBuffer>
}

self.onmessage = ({ data: { guide, size, style, watch } }: MessageEvent<Job>) => {
  const send = (stage: Stage) => self.postMessage(stage)
  const painting = paint(guide, size, style, (soFar, done) => {
    if (done < 1) send({ done, painting: watch ? soFar.slice() : undefined })
  })
  self.postMessage({ done: 1, painting }, { transfer: [painting.buffer] })
}
