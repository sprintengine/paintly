// Paints away from the page, so that the page stays quick to the touch.
import { paint, tint } from './painting'
import type { Look, Picture, Size, Style } from './painting'

export interface Job {
  guide: Picture
  size: Size
  style: Style
  look: Look
  /** Whether to send the painting while it is being made. */
  watch?: boolean
  /** Whether to adjust the colours too. The page does this itself for the picture on the screen. */
  tinted?: boolean
}

export interface Stage {
  /** Which of the jobs this is about, counted from 0. */
  job: number
  done: number
  painting?: Uint8ClampedArray<ArrayBuffer>
}

self.onmessage = ({ data: jobs }: MessageEvent<Job[]>) => {
  jobs.forEach(({ guide, size, style, look, watch, tinted }, job) => {
    const painting = paint(guide, size, style, look, (soFar, done) => {
      if (done < 1) self.postMessage({ job, done, painting: watch ? soFar.slice() : undefined })
    })
    if (tinted) tint(painting, painting, look)
    self.postMessage({ job, done: 1, painting }, { transfer: [painting.buffer] })
  })
}
