// The start screen. A brush turns one photo after another into a painting, and
// anyone can take over the brush by moving across the picture.
import { PLAIN } from './painting'
import type { Look, Style } from './painting'
import { $ } from './page'

export interface Sample {
  photo: string
  painting: string
  style: Style
  look: Look
}

const sample = (name: string, style: Style, look: Partial<Look>): Sample => ({
  photo: `./samples/${name}-photo.webp`,
  painting: `./samples/${name}-painting.webp`,
  style,
  look: { ...PLAIN, ...look },
})

const SAMPLES = [
  sample('tower', 'thick', { vibrancy: 58, light: 58 }),
  sample('beach', 'knife', { vibrancy: 85, warmth: 62 }),
  sample('rainbow', 'watercolour', { vibrancy: 85, light: 56 }),
]

const W = 1050
const H = 700
const BRISTLES = 46
const ROWS = 5

/** How long the brush takes, and how long the finished painting stays, in milliseconds. */
const SWEEP = 3600
const REST = 2600

const canvas = $<HTMLCanvasElement>('sample-photo')
const painting = $<HTMLImageElement>('sample-painting')
const ctx = canvas.getContext('2d')!
const still = matchMedia('(prefers-reduced-motion: reduce)')
const bristles = Array.from({ length: BRISTLES }, (_, i) => ({
  offset: i / (BRISTLES - 1) - 0.5,
  width: 0.7 + Math.random() * 1.5,
  phase: Math.random() * 9,
}))

let current = -1
let round = 0
/** Whether the painting behind the photo is the one that belongs to it. */
let ready = false

const load = async (src: string) => {
  const image = new Image()
  image.src = src
  await image.decode()
  return image
}

/** Takes the photo away under the brush, which shows the painting that is behind it. */
function brush(ax: number, ay: number, bx: number, by: number, size: number) {
  const length = Math.hypot(bx - ax, by - ay)
  if (length < 0.5) return
  const nx = -(by - ay) / length
  const ny = (bx - ax) / length
  ctx.globalCompositeOperation = 'destination-out'
  ctx.lineCap = 'round'
  for (const { offset, width, phase } of bristles) {
    // Each bristle lifts now and then, and more so at the sides of the brush.
    const lift = Math.sin(phase + (bx + by) / 60) * 0.5 + 0.5
    if (lift < Math.abs(offset) * 1.1) continue
    const o = offset * size
    ctx.lineWidth = (size / BRISTLES) * width * 1.5
    ctx.beginPath()
    ctx.moveTo(ax + nx * o, ay + ny * o)
    ctx.lineTo(bx + nx * o, by + ny * o)
    ctx.stroke()
  }
}

/** Where the brush is, for a time from 0 to 1. It goes from side to side and works its way down. */
function path(t: number): [number, number] {
  const row = Math.min(ROWS - 1, Math.floor(t * ROWS))
  const u = t * ROWS - row
  const eased = u * u * (3 - 2 * u)
  const across = row % 2 ? 1 - eased : eased
  return [(across * 1.2 - 0.1) * W, ((row + 0.5 + (u - 0.5) * 0.5) / ROWS) * H + Math.sin(u * 5 + row) * 14]
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

function sweep(mine: number) {
  return new Promise<void>((done) => {
    const start = performance.now()
    let last = path(0)
    const step = (now: number) => {
      if (mine !== round) return done()
      const t = Math.min(1, (now - start) / SWEEP)
      // A slow frame is filled in, so that the stroke stays curved.
      for (let k = 1; k <= 3; k++) {
        const before = Math.max(0, t - 0.012)
        const next = path(before + ((t - before) * k) / 3)
        if (Math.abs(next[1] - last[1]) < H / ROWS) brush(last[0], last[1], next[0], next[1], (H / ROWS) * 1.55)
        last = next
      }
      if (t < 1) requestAnimationFrame(step)
      else done()
    }
    requestAnimationFrame(step)
  })
}

export async function play() {
  const mine = ++round
  while (mine === round) {
    const next = (current + 1) % SAMPLES.length
    const [photo, painted] = await Promise.all([load(SAMPLES[next].photo), load(SAMPLES[next].painting)])
    if (mine !== round) return
    current = next
    ready = false
    ctx.globalCompositeOperation = 'source-over'
    ctx.drawImage(photo, 0, 0, W, H)
    canvas.className = 'shown'
    await wait(700)
    if (mine !== round) return
    painting.src = painted.src
    ready = true
    if (still.matches) {
      ctx.clearRect(W / 2, 0, W / 2, H)
      return
    }
    await sweep(mine)
    if (mine !== round) return
    canvas.className = ''
    await wait(REST)
  }
}

export const stop = () => void round++

export const shownSample = () => SAMPLES[Math.max(0, current)]

canvas.width = W
canvas.height = H
let from: [number, number] | undefined
$('sample').onpointermove = (event) => {
  const box = canvas.getBoundingClientRect()
  const to: [number, number] = [
    ((event.clientX - box.left) / box.width) * W,
    ((event.clientY - box.top) / box.height) * H,
  ]
  if (from && ready) brush(from[0], from[1], to[0], to[1], 130)
  from = to
}
$('sample').onpointerleave = () => (from = undefined)
document.addEventListener('visibilitychange', () => {
  if ($('home').hidden) return
  if (document.hidden) stop()
  else void play()
})
