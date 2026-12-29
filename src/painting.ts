// Turns a photo into a painting.
//
// Every decision about where the paint goes is made on a small copy of the photo,
// the guide. The paint itself is drawn at any size, so that a large print has
// finer bristles in it rather than larger pixels.

export type Style = 'oil' | 'thick' | 'knife' | 'watercolour'

/**
 * How a person has adjusted the paint. Every value goes from 0 to 100, and 50
 * leaves the paint as it comes.
 */
export interface Look {
  /** From fine strokes to broad ones. */
  stroke: number
  /** From careful to wild. */
  mess: number
  /** How thick the paint is or, for watercolour, how rough the paper is. */
  body: number
  vibrancy: number
  /** From cool to warm. */
  warmth: number
  light: number
  contrast: number
}

export const PLAIN: Look = {
  stroke: 50,
  mess: 50,
  body: 50,
  vibrancy: 50,
  warmth: 50,
  light: 50,
  contrast: 50,
}

export interface Size {
  width: number
  height: number
}

export interface Picture extends Size {
  data: Uint8ClampedArray
}

/** Is given the painting so far, and the share of the work that is done. */
export type Progress = (painting: Uint8ClampedArray, done: number) => void

/** The longest side of the guide, and of the painting that is shown on the screen. */
export const GUIDE_SIDE = 1400

/** A3 paper at 300 dots per inch. */
const PRINT_SIDE = 4961

/** Phones refuse to make a canvas that has more pixels than this. */
const MOST_PIXELS = 4096 * 4096

export function fit(width: number, height: number, side: number): Size {
  const scale = Math.min(side / Math.max(width, height), Math.sqrt(MOST_PIXELS / (width * height)))
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  }
}

/** The part of a picture that fits a shape, given as its short side over its long side. */
export function crop(picture: Picture, shape: number, at = 0.5) {
  const { width: w, height: h } = picture
  const wanted = w >= h ? 1 / shape : shape
  const width = Math.min(w, Math.round(h * wanted))
  const height = Math.min(h, Math.round(w / wanted))
  return { x: Math.round((w - width) * at), y: Math.round((h - height) * at), width, height }
}

export const printSize = (width: number, height: number) => fit(width, height, PRINT_SIDE)

export function paint(
  guide: Picture,
  size: Size,
  style: Style,
  look: Look = PLAIN,
  progress: Progress = () => {},
): Uint8ClampedArray<ArrayBuffer> {
  if (style === 'watercolour') return watercolour(guide, size, look, progress)
  return oil(guide, size, OILS[style], look, progress)
}

/** Turns a setting from 0 to 100 into a multiplier, where 50 gives 1. */
const times = (setting: number, most: number) => most ** ((setting - 50) / 50)

/**
 * Adjusts the colours of a finished painting. This is quick enough to follow a
 * slider, because nothing has to be painted again.
 */
export function tint(from: Uint8ClampedArray, to: Uint8ClampedArray, look: Look) {
  const saturation = look.vibrancy < 50 ? look.vibrancy / 50 : times(look.vibrancy, 2.2)
  const warm = (look.warmth - 50) / 50
  const gains = [1 + 0.16 * warm, 1 + 0.02 * warm, 1 - 0.2 * warm]
  const gamma = times(look.light, 0.5)
  const steep = (look.contrast - 50) / 50
  // Each channel goes through a table, which also holds the light and the contrast.
  const tables = gains.map((gain) =>
    Float32Array.from({ length: 256 }, (_, i) => {
      const v = clamp((i / 255) * gain) ** gamma
      return 255 * (v + (ease(0, 1, v) - v) * steep * 1.4)
    }),
  )
  const [red, green, blue] = tables
  const plain = Float32Array.from({ length: 256 }, (_, i) => {
    const v = (i / 255) ** gamma
    return 255 * (v + (ease(0, 1, v) - v) * steep * 1.4)
  })
  // Bare paper and bright whites stay white when the colours change.
  const white = Float32Array.from({ length: 256 }, (_, i) => ease(0.84, 0.94, i / 255))
  for (let p = 0; p < from.length; p += 4) {
    const r = red[from[p]]
    const g = green[from[p + 1]]
    const b = blue[from[p + 2]]
    const l = 0.3 * r + 0.59 * g + 0.11 * b
    const w = white[Math.min(from[p], from[p + 1], from[p + 2])]
    to[p] = (l + (r - l) * saturation) * (1 - w) + plain[from[p]] * w
    to[p + 1] = (l + (g - l) * saturation) * (1 - w) + plain[from[p + 1]] * w
    to[p + 2] = (l + (b - l) * saturation) * (1 - w) + plain[from[p + 2]] * w
    to[p + 3] = 255
  }
}

// ---------- shared ----------

const clamp = (v: number, low = 0, high = 1) => (v < low ? low : v > high ? high : v)

const ease = (from: number, to: number, v: number) => {
  const x = clamp((v - from) / (to - from))
  return x * x * (3 - 2 * x)
}

/** The same seed always gives the same numbers, so a print matches the screen. */
function randomFrom(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Three passes of a box, which is close to a Gaussian blur. */
function blur(src: Float32Array, w: number, h: number, channels: number, radius: number) {
  const r = Math.max(1, Math.round(radius))
  const span = 2 * r + 1
  let from = Float32Array.from(src)
  let to = new Float32Array(src.length)
  const run = (start: number, step: number, count: number) => {
    const last = start + (count - 1) * step
    let sum = from[start] * (r + 1)
    for (let k = 1; k <= r; k++) sum += from[Math.min(last, start + k * step)]
    for (let k = 0, i = start; k < count; k++, i += step) {
      to[i] = sum / span
      sum += from[Math.min(last, i + (r + 1) * step)] - from[Math.max(start, i - r * step)]
    }
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      for (let c = 0; c < channels; c++) run(y * w * channels + c, channels, w)
    }
    ;[from, to] = [to, from]
    for (let x = 0; x < w * channels; x++) run(x, w * channels, h)
    ;[from, to] = [to, from]
  }
  return from
}

type Noise = (x: number, y: number) => number

/** Smooth random hills from 0 to 1. The first ones are `across` by `down` pixels. */
function noise(across: number, down: number, seed: number, octaves: number): Noise {
  const N = 256
  const grids = Array.from({ length: octaves }, (_, k) =>
    Float32Array.from({ length: N * N }, randomFrom(seed * 131 + k * 97)),
  )
  const total = 2 - 2 ** (1 - octaves)
  return (x, y) => {
    let sum = 0
    for (let k = 0, size = 1; k < octaves; k++, size /= 2) {
      const grid = grids[k]
      const u = x / (across * size)
      const v = y / (down * size)
      const i = Math.floor(u)
      const j = Math.floor(v)
      let fx = u - i
      let fy = v - j
      fx *= fx * (3 - 2 * fx)
      fy *= fy * (3 - 2 * fy)
      const top = (j & 255) * N
      const bottom = ((j + 1) & 255) * N
      const left = i & 255
      const right = (i + 1) & 255
      const a = grid[top + left]
      const b = grid[top + right]
      const c = grid[bottom + left]
      const d = grid[bottom + right]
      sum += size * (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy)
    }
    return sum / total
  }
}

const luma = (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b

function lumas(rgb: Float32Array): Float32Array {
  const out = new Float32Array(rgb.length / 3)
  for (let i = 0, p = 0; i < out.length; i++, p += 3) out[i] = luma(rgb[p], rgb[p + 1], rgb[p + 2])
  return out
}

/** The guide as RGB from 0 to 1, with stronger colour and contrast. */
function enliven(guide: Picture, saturation: number, contrast: number): Float32Array {
  const out = new Float32Array(guide.width * guide.height * 3)
  for (let i = 0, p = 0; i < out.length; i += 3, p += 4) {
    const r = guide.data[p] / 255
    const g = guide.data[p + 1] / 255
    const b = guide.data[p + 2] / 255
    const l = luma(r, g, b)
    const target = l + (ease(0, 1, l) - l) * contrast
    out[i] = clamp(target + (r - l) * saturation)
    out[i + 1] = clamp(target + (g - l) * saturation)
    out[i + 2] = clamp(target + (b - l) * saturation)
  }
  return out
}

// ---------- oil ----------

interface Layer {
  /** The width of the brush, as a share of the picture's longest side. */
  width: number
  /** How many times longer than its width a stroke can be. */
  length: number
  /** A stroke is only added where the painting is further than this from the photo. */
  tolerance: number
}

interface Oil {
  layers: Layer[]
  /** How far the paint stands off the canvas. */
  relief: number
  saturation: number
  knife: boolean
  seed: number
}

const layersOf = (...rows: [number, number, number][]): Layer[] =>
  rows.map(([width, length, tolerance]) => ({ width, length, tolerance }))

const OILS: Record<Exclude<Style, 'watercolour'>, Oil> = {
  oil: {
    layers: layersOf([0.026, 9, 0], [0.0135, 9, 0.03], [0.0072, 8, 0.055], [0.004, 7, 0.095], [0.0024, 6, 0.15]),
    relief: 0.45,
    saturation: 1.15,
    knife: false,
    seed: 7,
  },
  thick: {
    layers: layersOf([0.044, 9, 0], [0.023, 9, 0.03], [0.0122, 8, 0.055], [0.0068, 7, 0.095], [0.004, 6, 0.13], [0.0024, 5, 0.17]),
    relief: 0.95,
    saturation: 1.25,
    knife: false,
    seed: 3,
  },
  knife: {
    layers: layersOf([0.039, 5, 0], [0.022, 4.5, 0.05], [0.0115, 4, 0.085], [0.0063, 4, 0.12], [0.0035, 4, 0.17]),
    relief: 0.8,
    saturation: 1.25,
    knife: true,
    seed: 5,
  },
}

/** The warm brown that the canvas is covered with first. */
const GROUND = [133, 92, 61]

/** The direction in which the edges run at each pixel, as an angle. */
function directions(gray: Float32Array, w: number, h: number, scale: number): Float32Array {
  const g = blur(gray, w, h, 1, scale / 4)
  const tensor = new Float32Array(w * h * 3)
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      const gx = g[i + 1] - g[i - 1]
      const gy = g[i + w] - g[i - w]
      tensor[i * 3] = gx * gx
      tensor[i * 3 + 1] = gy * gy
      tensor[i * 3 + 2] = gx * gy
    }
  }
  const near = blur(tensor, w, h, 3, scale)
  // Where nothing happens nearby, the strokes follow the edges that are further away.
  const far = blur(tensor, w, h, 3, scale * 5)
  const out = new Float32Array(w * h)
  for (let i = 0, p = 0; i < out.length; i++, p += 3) {
    const xx = near[p] + 0.12 * far[p]
    const yy = near[p + 1] + 0.12 * far[p + 1]
    const xy = near[p + 2] + 0.12 * far[p + 2]
    out[i] = 0.5 * Math.atan2(2 * xy, xx - yy) + Math.PI / 2
  }
  return out
}

const LANES = 512
const LENGTHS = 64

/** How much paint each bristle carries. It wanders slowly along the stroke. */
function bristleMap(random: () => number): Float32Array {
  const out = new Float32Array(LANES * LENGTHS)
  for (let lane = 0; lane < LANES; lane++) {
    let v = random()
    for (let j = 0; j < LENGTHS; j++) {
      v += (random() - 0.5) * 0.22
      v = clamp(v + (0.5 - v) * 0.04)
      out[j * LANES + lane] = v
    }
  }
  return out
}

function oil(guide: Picture, size: Size, how: Oil, look: Look, progress: Progress): Uint8ClampedArray<ArrayBuffer> {
  const { width: gw, height: gh } = guide
  const { width: w, height: h } = size
  const { knife } = how
  const scale = w / gw
  const longest = Math.max(w, h)
  const random = randomFrom(how.seed)
  const photo = enliven(guide, how.saturation, 0.35)
  const gray = lumas(photo)
  const bristles = bristleMap(random)
  const broad = times(look.stroke, 2.6)
  const loose = times(look.mess, 2.6)
  const wild = Math.max(0, look.mess - 50) / 50

  const out = new Uint8ClampedArray(w * h * 4)
  for (let p = 0; p < out.length; p += 4) {
    out[p] = GROUND[0]
    out[p + 1] = GROUND[1]
    out[p + 2] = GROUND[2]
    out[p + 3] = 255
  }
  const height = new Float32Array(w * h)

  const guideAt = (x: number, y: number) =>
    clamp((y / scale) | 0, 0, gh - 1) * gw + clamp((x / scale) | 0, 0, gw - 1)

  // The patch of canvas that a stroke covers: how far each pixel is from the
  // middle of the stroke, and how far along it is.
  let side = new Float32Array(0)
  let along = new Float32Array(0)

  how.layers.forEach((layer, number) => {
    const radius = (layer.width * broad * longest) / 2
    // A brush that is finer than a pixel would only take time.
    if (radius < 0.8) return
    const r = radius / scale
    const first = layer.tolerance === 0
    const colours = blur(photo, gw, gh, 3, r * 0.45)
    const flow = directions(gray, gw, gh, Math.max(2, r * 0.8))

    const gap = radius * (first ? 0.85 : 0.95)
    const spots: [number, number][] = []
    for (let y = gap / 2; y < h + gap; y += gap) {
      for (let x = gap / 2; x < w + gap; x += gap) {
        spots.push([x + (random() - 0.5) * gap, y + (random() - 0.5) * gap])
      }
    }
    for (let i = spots.length - 1; i > 0; i--) {
      const j = (random() * (i + 1)) | 0
      ;[spots[i], spots[j]] = [spots[j], spots[i]]
    }

    /** How far the painting is from the photo around a point. */
    const error = (cx: number, cy: number) => {
      const step = Math.max(1, radius / 2)
      let sum = 0
      let seen = 0
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const x = Math.round(cx + i * step)
          const y = Math.round(cy + j * step)
          if (x < 0 || y < 0 || x >= w || y >= h) continue
          const p = (y * w + x) * 4
          const q = guideAt(x, y) * 3
          const dr = Math.abs(out[p] / 255 - colours[q])
          const dg = Math.abs(out[p + 1] / 255 - colours[q + 1])
          const db = Math.abs(out[p + 2] / 255 - colours[q + 2])
          sum += luma(dr, dg, db) + 0.25 * Math.hypot(dr, dg, db)
          seen++
        }
      }
      return seen ? sum / seen : 0
    }

    /** How far a messy stroke strays from the flow. */
    let stray = 0

    /** Follows the flow from a point, and stops where the colour changes. */
    const walk = (sx: number, sy: number, sign: number, reach: number) => {
      const points: [number, number][] = []
      const start = guideAt(sx, sy) * 3
      const step = radius * 0.7
      let x = sx
      let y = sy
      let dx = 0
      let dy = 0
      for (let gone = 0; gone < reach; gone += step) {
        const angle = flow[guideAt(x, y)] + stray
        let vx = Math.cos(angle)
        let vy = Math.sin(angle)
        if (gone === 0) {
          dx = vx * sign
          dy = vy * sign
        } else if (!knife) {
          if (vx * dx + vy * dy < 0) {
            vx = -vx
            vy = -vy
          }
          vx = dx * 0.55 + vx * 0.45
          vy = dy * 0.55 + vy * 0.45
          const m = Math.hypot(vx, vy) || 1
          dx = vx / m
          dy = vy / m
        }
        x += dx * step
        y += dy * step
        const q = guideAt(x, y) * 3
        const change = Math.hypot(
          colours[q] - colours[start],
          colours[q + 1] - colours[start + 1],
          colours[q + 2] - colours[start + 2],
        )
        if (gone > radius && change > 0.13 * loose) break
        points.push([x, y])
      }
      return points
    }

    const stroke = (sx: number, sy: number) => {
      stray = (random() - 0.5) * wild * 1.5
      const reach = (layer.length * radius * (0.55 + 0.6 * random())) / 2
      const path = [...walk(sx, sy, -1, reach).reverse(), [sx, sy], ...walk(sx, sy, 1, reach)]
      if (random() < 0.5) path.reverse()

      const start = guideAt(sx, sy) * 3
      const lighter = (random() - 0.5) * (first ? 0.1 : 0.07) * loose
      const warmer = (random() - 0.5) * 0.045 * loose
      const red = colours[start] + lighter + warmer
      const green = colours[start + 1] + lighter
      const blue = colours[start + 2] + lighter - warmer

      const half = radius * (0.8 + 0.4 * random())
      const lane = (random() * LANES) | 0
      const from = random() * LENGTHS
      const dryness = knife ? 0.1 : 0.25 + 0.5 * random()
      const lanes = knife ? 9 : Math.min(60, 10 + half * 1.6)
      const slant = (random() - 0.5) * 0.09
      const tilt = (random() - 0.5) * (knife ? 0.5 : 0.2)

      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const [x, y] of path) {
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
      const left = Math.max(0, Math.floor(minX - half))
      const top = Math.max(0, Math.floor(minY - half))
      const right = Math.min(w - 1, Math.ceil(maxX + half))
      const bottom = Math.min(h - 1, Math.ceil(maxY + half))
      if (right < left || bottom < top) return
      const across = right - left + 1
      const area = across * (bottom - top + 1)
      if (side.length < area) {
        side = new Float32Array(area)
        along = new Float32Array(area)
      }
      side.fill(Infinity, 0, area)

      let total = 0
      for (let k = 0; k < path.length - 1; k++) {
        const [ax, ay] = path[k]
        const [bx, by] = path[k + 1]
        const length = Math.hypot(bx - ax, by - ay) || 1
        const ux = (bx - ax) / length
        const uy = (by - ay) / length
        const before = k === 0 ? -half / 2 : 0
        const after = k === path.length - 2 ? length + half / 2 : length
        const x0 = Math.max(left, Math.floor(Math.min(ax, bx) - half))
        const x1 = Math.min(right, Math.ceil(Math.max(ax, bx) + half))
        const y0 = Math.max(top, Math.floor(Math.min(ay, by) - half))
        const y1 = Math.min(bottom, Math.ceil(Math.max(ay, by) + half))
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const px = x - ax
            const py = y - ay
            const t = clamp(px * ux + py * uy, before, after)
            const ex = px - t * ux
            const ey = py - t * uy
            const square = ex * ex + ey * ey
            if (square > half * half) continue
            const i = (y - top) * across + x - left
            const distance = Math.sqrt(square)
            if (distance < Math.abs(side[i])) {
              side[i] = py * ux - px * uy < 0 ? -distance : distance
              along[i] = total + t
            }
          }
        }
        total += length
      }

      const thickness = (half / (longest * 0.012)) ** 0.6
      for (let y = top; y <= bottom; y++) {
        for (let x = left; x <= right; x++) {
          const i = (y - top) * across + x - left
          if (side[i] === Infinity) continue
          const v = side[i] / half
          const edge = Math.abs(v)
          const u = along[i] / total

          const q = (v * 0.5 + 0.5) * lanes
          const j = (from + Math.max(0, along[i]) / (half * 1.2)) % LENGTHS
          const row = (j | 0) * LANES
          const next = (((j | 0) + 1) % LENGTHS) * LANES
          const a = (lane + (q | 0)) % LANES
          const b = (a + 1) % LANES
          const fj = j - (j | 0)
          const fq = q - (q | 0)
          const load =
            (bristles[row + a] * (1 - fj) + bristles[next + a] * fj) * (1 - fq) +
            (bristles[row + b] * (1 - fj) + bristles[next + b] * fj) * fq

          // The edges are ragged, and the brush runs dry towards the end.
          let cover = ease(1, knife ? 0.93 : 0.78, edge + (load - 0.5) * (knife ? 0.03 : 0.3))
          cover *= ease(0, 0.05, u + load * 0.05 + 0.01)
          const end = ease(1 - dryness * 0.6, 1.02, u)
          cover *= (1 - end * ease(0.2, 0.75, load + end * 0.25)) * 0.95
          if (cover < 0.004) continue

          const tone = (load - 0.5) * (knife ? 0.045 : 0.11) + v * slant
          const at = y * w + x
          const p = at * 4
          out[p] += ((red + tone) * 255 - out[p]) * cover
          out[p + 1] += ((green + tone) * 255 - out[p + 1]) * cover
          out[p + 2] += ((blue + tone * 0.9) * 255 - out[p + 2]) * cover

          const body = knife
            ? 0.62 + (load - 0.5) * 0.16 + v * tilt + 0.25 * ease(0.85, 1, u) + (edge > 0.84 ? 0.3 * ease(0.84, 0.93, edge) : 0)
            : 0.35 + 0.65 * load + 0.28 * ease(0.6, 0.86, edge)
          height[at] = height[at] * (1 - cover * 0.8) + cover * body * thickness
        }
      }
    }

    for (const [x, y] of spots) {
      if (first || error(x, y) > layer.tolerance * loose * Math.sqrt(broad)) stroke(x, y)
    }
    progress(out, (number + 1) / (how.layers.length + 1))
  })

  light(out, height, size, (how.relief * look.body) / 50)
  return out
}

/** Lights the paint from the upper left, so that its ridges stand out. */
function light(out: Uint8ClampedArray, height: Float32Array, size: Size, relief: number) {
  const { width: w, height: h } = size
  const longest = Math.max(w, h)
  const step = Math.max(1, Math.round(longest / 1800))
  const weave = noise(longest / 420, longest / 420, 12, 2)
  const at = (x: number, y: number) => height[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Each slope is averaged over three lines, which hides single stray pixels.
      let nx = 0
      let ny = 0
      for (let k = -step; k <= step; k += step) {
        nx += at(x - step, y + k) - at(x + step, y + k)
        ny += at(x + k, y - step) - at(x + k, y + step)
      }
      nx *= relief * 1.4
      ny *= relief * 1.4
      const nz = 1 / Math.sqrt(1 + nx * nx + ny * ny)
      const diffuse = ((0.6 - nx * 0.5 - ny * 0.62) * nz) / 0.6 - 1
      const shade = diffuse < 0 ? -0.3 * (1 - Math.exp(diffuse * 1.5)) : diffuse * 0.5
      const glint = Math.max(0, (0.74 - nx * 0.42 - ny * 0.52) * nz) ** 24
      const shine = glint * relief * 0.16 * Math.min(1, Math.hypot(nx, ny) * 3) * 255
      const gain = 1 + shade + (weave(x, y) - 0.5) * 0.05
      const p = (y * w + x) * 4
      for (let c = 0; c < 3; c++) out[p + c] = out[p + c] * gain + shine
    }
  }
}

// ---------- watercolour ----------

/** Flattens texture and keeps edges, by taking the calmest of the areas around each pixel. */
function flatten(rgb: Float32Array, w: number, h: number, radius: number): Float32Array {
  const sectors = Array.from({ length: 8 }, (_, s) => {
    const offsets: number[] = []
    for (let y = -radius; y <= radius; y++) {
      for (let x = -radius; x <= radius; x++) {
        const far = Math.hypot(x, y)
        const turn = Math.atan2(y, x) - (s * Math.PI) / 4
        const angle = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))
        if (far <= radius && (far < 0.5 || angle < Math.PI / 6)) offsets.push(x, y)
      }
    }
    return offsets
  })
  const out = new Float32Array(rgb.length)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let red = 0
      let green = 0
      let blue = 0
      let total = 0
      for (const offsets of sectors) {
        let r = 0
        let g = 0
        let b = 0
        let squares = 0
        for (let k = 0; k < offsets.length; k += 2) {
          const i = (clamp(y + offsets[k + 1], 0, h - 1) * w + clamp(x + offsets[k], 0, w - 1)) * 3
          r += rgb[i]
          g += rgb[i + 1]
          b += rgb[i + 2]
          squares += rgb[i] ** 2 + rgb[i + 1] ** 2 + rgb[i + 2] ** 2
        }
        const n = offsets.length / 2
        r /= n
        g /= n
        b /= n
        const variance = Math.max(0, squares / n - r * r - g * g - b * b)
        const weight = 1 / (1 + (variance * 900) ** 2)
        red += weight * r
        green += weight * g
        blue += weight * b
        total += weight
      }
      const p = (y * w + x) * 3
      out[p] = red / total
      out[p + 1] = green / total
      out[p + 2] = blue / total
    }
  }
  return out
}

/** The lightness at which each wash starts, from the lightest wash to the darkest. */
const WASHES = [0.88, 0.74, 0.6, 0.46, 0.32, 0.19]

const PAPER = [0.988, 0.98, 0.96]

/** The bare paper around the painting, as a share of the longest side. */
const MARGIN = 0.04

/** The most bare paper that a panorama gets, as a share of its shortest side. */
const MOST_MARGIN = 0.07

/** The painting is made in strips, so that a print does not use up a phone's memory. */
const STRIP = 400

function watercolour(guide: Picture, size: Size, look: Look, progress: Progress): Uint8ClampedArray<ArrayBuffer> {
  const { width: gw, height: gh } = guide
  const { width: w, height: h } = size
  const longest = Math.max(w, h)
  const unit = longest / 1000
  const gunit = Math.max(gw, gh) / 1000
  const toGuide = gw / w

  // Quiet areas get broad washes, and areas with detail get finer ones.
  const base = enliven(guide, 1.3, 0.3)
  const wide = times(look.stroke, 1.9)
  const loose = times(look.mess, 2.6)
  const rough = look.body / 50
  const reach = (radius: number) => Math.max(1, Math.round(radius * wide * gunit * 0.72))
  const fine = flatten(flatten(base, gw, gh, reach(6)), gw, gh, reach(4))
  const broad = flatten(blur(fine, gw, gh, 3, 4 * gunit * wide), gw, gh, reach(7))
  const wet = blur(fine, gw, gh, 3, 11 * gunit)
  const baseGray = lumas(base)
  const fineGray = lumas(fine)
  const around = blur(fineGray, gw, gh, 1, 6 * gunit)
  const busy = blur(
    fineGray.map((v, i) => Math.abs(v - around[i]) + 0.3 * Math.abs(baseGray[i] - v)),
    gw,
    gh,
    1,
    7 * gunit,
  )
  const colours = new Float32Array(broad.length)
  for (let i = 0; i < busy.length; i++) {
    busy[i] = ease(0.008, 0.035, busy[i])
    // Flattening loses small dark marks, such as the eyes in a face, so they are put back.
    const lost = ease(0.05, 0.16, fineGray[i] - baseGray[i]) * Math.min(1, 1 / wide)
    for (let p = i * 3; p < i * 3 + 3; p++) {
      const detail = fine[p] + (base[p] - fine[p]) * lost
      colours[p] = broad[p] + (detail - broad[p]) * busy[i]
    }
  }
  const grays = lumas(colours)

  /** Reads the guide between its pixels, for a point on the painting. */
  const read = (from: Float32Array, x: number, y: number, c: number, channels: number) => {
    const u = clamp(x * toGuide - 0.5, 0, gw - 1)
    const v = clamp(y * toGuide - 0.5, 0, gh - 1)
    const i = u | 0
    const j = v | 0
    const right = i < gw - 1 ? channels : 0
    const down = j < gh - 1 ? gw * channels : 0
    const p = (j * gw + i) * channels + c
    const top = from[p] + (from[p + right] - from[p]) * (u - i)
    const bottom = from[p + down] + (from[p + down + right] - from[p + down]) * (u - i)
    return top + (bottom - top) * (v - j)
  }

  const even = (share: number, seed: number, octaves: number) =>
    noise(longest / share, longest / share, seed, octaves)
  const pools = even(5, 11, 5)
  const blots = even(30, 12, 4)
  const shiftX = even(45, 13, 3)
  const shiftY = even(45, 14, 3)
  const grain = even(520, 15, 3)
  const dabs = noise((longest / 14) * 2.2, (longest / 14) * 0.8, 19, 3)
  const ragged = even(11, 31, 3)

  const out = new Uint8ClampedArray(w * h * 4).fill(255)
  const pad = Math.ceil(unit * 6) * 3 + 3
  for (let start = 0; start < h; start += STRIP) {
    const end = Math.min(h, start + STRIP)
    const y0 = Math.max(0, start - pad)
    const rows = Math.min(h, end + pad) - y0
    const n = w * rows
    const tone = new Float32Array(n)
    const blot = new Float32Array(n)
    const dab = new Float32Array(n)
    const dx = new Float32Array(n)
    const dy = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const x = i % w
      const y = y0 + ((i / w) | 0)
      const sway = loose * unit * (7 - 4 * read(busy, x, y, 0, 1))
      dx[i] = shiftX(x, y) - 0.5
      dy[i] = shiftY(x, y) - 0.5
      blot[i] = blots(x, y)
      dab[i] = dabs(x, y)
      tone[i] = read(grays, x + dx[i] * sway, y + dy[i] * sway, 0, 1)
    }

    // Pigment gathers in a thin dark line at the edge of each wash.
    const depth = new Float32Array(n)
    const rim = new Float32Array(n)
    WASHES.forEach((level, number) => {
      const soft = number === 0 ? 0.06 : 0.018 + 0.02 * (number % 2)
      const wash = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        const v = tone[i] + ((dab[i] - 0.5) * 0.13 + (blot[i] - 0.5) * 0.05) * loose
        wash[i] = ease(level + soft, level - soft, v)
      }
      const near = blur(wash, w, rows, 1, unit * 1.3)
      const far = blur(wash, w, rows, 1, unit * 6)
      for (let i = 0; i < n; i++) {
        depth[i] += wash[i] / WASHES.length
        rim[i] += wash[i] * ((1 - near[i]) * 0.55 + (1 - far[i]) * 0.2)
      }
    })

    for (let y = start; y < end; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y - y0) * w + x
        const pool = pools(x, y)
        const tooth = grain(x, y) - 0.5
        const detail = read(busy, x, y, 0, 1)
        const sway = loose * unit * (7 - 4 * detail)
        const px = x + dx[i] * sway
        const py = y + dy[i] * sway

        const stepped = 1 - depth[i] * 0.95
        const light = clamp(0.12 + 0.92 * (0.55 * tone[i] + 0.45 * stepped), 0.06, 1)
        const gather = ease(0.3, 0.65, pool * 0.6 + blot[i] * 0.4)
        const mottle = 0.66 + 0.68 * pool + 0.5 * (blot[i] - 0.5) * (1 - 0.5 * detail)
        const settle = 1 - tooth * 0.85 * rough * ease(0.15, 0.7, 1 - light)
        // A dry brush skips over the bumps in the paper.
        const skip = ease(0.66, 0.72, (tooth + 0.5) * 0.45 + dab[i] * 0.55) * ease(0.45, 0.85, light) * Math.min(1, 0.6 * rough)

        const m = Math.min(longest * MARGIN, Math.min(w, h) * MOST_MARGIN)
        const edge = Math.min(1.6, loose)
        const torn = tooth * 0.12 + (blot[i] - 0.5) * 0.18
        const inside =
          torn +
          Math.min(
            x / m - (ragged(0, y) - 0.5) * 0.9 * edge,
            (w - 1 - x) / m - (ragged(9999, y) - 0.5) * 0.9 * edge,
            y / m - (ragged(x, 7777) - 0.5) * 0.9 * edge,
            (h - 1 - y) / m - (ragged(x, 5555) - 0.5) * 0.9 * edge,
          )
        const painted = ease(0.97, 1.03, inside) * (1 + 0.35 * ease(1.14, 1.02, inside))
        const strength = mottle * settle * (1 + rim[i] * gather * 0.8 * Math.sqrt(loose)) * (1 - skip) * painted

        // Water carries colour past the edges, so colour is softer than lightness.
        const bleed = Math.min(1, (0.55 - 0.35 * detail) * (0.5 + pool) * loose)
        const bx = px + dy[i] * unit * 34
        const by = py + dx[i] * unit * 34
        const colour = (c: number) =>
          read(colours, px, py, c, 3) * (1 - bleed) + read(wet, bx, by, c, 3) * bleed
        const rgb = [colour(0), colour(1), colour(2)]
        const l = luma(rgb[0], rgb[1], rgb[2])
        const chroma = 0.45 + 0.55 * Math.min(1.4, light / Math.max(0.05, l))
        const p = (y * w + x) * 4
        for (let c = 0; c < 3; c++) {
          const v = clamp(light + (rgb[c] - l) * chroma, 0.035, 1)
          out[p + c] = 255 * PAPER[c] * v ** strength * (1 + tooth * 0.07 * rough)
        }
      }
    }
    progress(out, end / h)
  }
  return out
}
