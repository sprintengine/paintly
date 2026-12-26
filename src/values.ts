// Turns the pixels of a photo into a map of values that can be painted.
//
// Lightness is CIE L*, from 0 (black) to 100 (white). A "level" is a value
// counted from zero, so level 0 is the lightest and is shown to people as 1.

export interface ValueMap {
  width: number
  height: number
  count: number
  levels: Uint8Array
}

export interface Label {
  x: number
  y: number
  /** The distance from the label to the nearest edge of its area. */
  radius: number
  level: number
}

export type Order = 'lightest' | 'darkest'

/** A photo with less contrast than this is not stretched over every value. */
const MIN_RANGE = 40

/** An area smaller than this share of the picture is too small to paint. */
const MIN_AREA = 0.001

const toLinear = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})

/** The perceived lightness of each pixel of RGBA data. */
export function lightness(rgba: Uint8ClampedArray): Float32Array {
  const out = new Float32Array(rgba.length / 4)
  for (let i = 0, p = 0; i < out.length; i++, p += 4) {
    const y =
      0.2126 * toLinear[rgba[p]] + 0.7152 * toLinear[rgba[p + 1]] + 0.0722 * toLinear[rgba[p + 2]]
    out[i] = y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (y * 24389) / 27
  }
  return out
}

/** The gray, from 0 to 255, that has the given lightness. */
export function grayOf(l: number): number {
  const y = l > 8 ? ((l + 16) / 116) ** 3 : (l * 27) / 24389
  const c = y <= 0.0031308 ? y * 12.92 : 1.055 * y ** (1 / 2.4) - 0.055
  return Math.round(c * 255)
}

/** The gray that stands for a level, evenly spaced from near white to near black. */
export function levelGray(level: number, count: number): number {
  return grayOf(97 - (level * 87) / (count - 1))
}

/** The mean of the square around each pixel, ignoring what is outside the picture. */
function boxMean(src: ArrayLike<number>, w: number, h: number, r: number): Float32Array {
  const across = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    let sum = 0
    let n = 0
    for (let x = 0; x < Math.min(r, w); x++, n++) sum += src[row + x]
    for (let x = 0; x < w; x++) {
      if (x + r < w) (sum += src[row + x + r]), n++
      if (x - r - 1 >= 0) (sum -= src[row + x - r - 1]), n--
      across[row + x] = sum / n
    }
  }
  const out = new Float32Array(w * h)
  const sums = new Float64Array(w)
  let n = 0
  for (let y = 0; y < Math.min(r, h); y++, n++) for (let x = 0; x < w; x++) sums[x] += across[y * w + x]
  for (let y = 0; y < h; y++) {
    if (y + r < h) {
      for (let x = 0; x < w; x++) sums[x] += across[(y + r) * w + x]
      n++
    }
    if (y - r - 1 >= 0) {
      for (let x = 0; x < w; x++) sums[x] -= across[(y - r - 1) * w + x]
      n--
    }
    for (let x = 0; x < w; x++) out[y * w + x] = sums[x] / n
  }
  return out
}

/** Smooths away texture but keeps strong edges, using a guided filter. */
export function smooth(l: Float32Array, w: number, h: number): Float32Array {
  const r = Math.max(1, Math.round(Math.max(w, h) / 125))
  const texture = 40
  const mean = boxMean(l, w, h, r)
  const meanOfSquares = boxMean(l.map((v) => v * v), w, h, r)
  const a = new Float32Array(l.length)
  const b = new Float32Array(l.length)
  for (let i = 0; i < l.length; i++) {
    const variance = Math.max(0, meanOfSquares[i] - mean[i] * mean[i])
    a[i] = variance / (variance + texture)
    b[i] = mean[i] * (1 - a[i])
  }
  const meanA = boxMean(a, w, h, r)
  const meanB = boxMean(b, w, h, r)
  return l.map((v, i) => meanA[i] * v + meanB[i])
}

/**
 * The darkest and lightest lightness that the values are spread between.
 * It ignores the extreme 1% at each end, so that a glint does not set the scale.
 */
export function range(l: Float32Array): [number, number] {
  const sorted = l.slice().sort()
  let lo = sorted[Math.floor((sorted.length - 1) * 0.01)]
  let hi = sorted[Math.ceil((sorted.length - 1) * 0.99)]
  if (hi - lo < MIN_RANGE) {
    lo = Math.min(Math.max((lo + hi - MIN_RANGE) / 2, 0), 100 - MIN_RANGE)
    hi = lo + MIN_RANGE
  }
  return [lo, hi]
}

/** Gives each pixel the level that is most common around it. This removes thin slivers. */
function mostCommonNearby(levels: Uint8Array, w: number, h: number, count: number): Uint8Array {
  const r = Math.max(1, Math.round(Math.max(w, h) / 150))
  const out = new Uint8Array(levels.length)
  const best = new Float32Array(levels.length)
  for (let level = 0; level < count; level++) {
    const share = boxMean(levels.map((v) => (v === level ? 1 : 0)), w, h, r)
    for (let i = 0; i < share.length; i++) {
      if (share[i] > best[i]) (best[i] = share[i]), (out[i] = level)
    }
  }
  return out
}

/** Finds the connected areas. `pixels` lists every pixel, area by area, from each start. */
function findAreas({ levels, width: w, height: h }: ValueMap) {
  const area = new Int32Array(levels.length).fill(-1)
  const pixels = new Int32Array(levels.length)
  const starts: number[] = []
  let end = 0
  for (let seed = 0; seed < levels.length; seed++) {
    if (area[seed] >= 0) continue
    const id = starts.length
    const level = levels[seed]
    let head = end
    starts.push(end)
    area[seed] = id
    pixels[end++] = seed
    const visit = (j: number) => {
      if (area[j] < 0 && levels[j] === level) (area[j] = id), (pixels[end++] = j)
    }
    while (head < end) {
      const i = pixels[head++]
      const x = i % w
      if (x > 0) visit(i - 1)
      if (x < w - 1) visit(i + 1)
      if (i >= w) visit(i - w)
      if (i < w * (h - 1)) visit(i + w)
    }
  }
  starts.push(end)
  return { area, pixels, starts }
}

/** Merges each area that is too small to paint into the neighbour it touches most. */
function mergeSmallAreas(map: ValueMap) {
  const { levels, width: w, height: h, count } = map
  const min = levels.length * MIN_AREA
  // Merging can leave another small area behind, so this repeats until none is left.
  for (let pass = 0; pass < 20; pass++) {
    const { pixels, starts } = findAreas(map)
    const size = (id: number) => starts[id + 1] - starts[id]
    const small = Array.from({ length: starts.length - 1 }, (_, id) => id)
      .filter((id) => size(id) < min)
      .sort((a, b) => size(a) - size(b))
    if (!small.length) return
    for (const id of small) {
      const own = levels[pixels[starts[id]]]
      const touching = new Array<number>(count).fill(0)
      for (let p = starts[id]; p < starts[id + 1]; p++) {
        const i = pixels[p]
        const x = i % w
        if (x > 0) touching[levels[i - 1]]++
        if (x < w - 1) touching[levels[i + 1]]++
        if (i >= w) touching[levels[i - w]]++
        if (i < w * (h - 1)) touching[levels[i + w]]++
      }
      touching[own] = 0
      const most = Math.max(...touching)
      if (most === 0) continue
      const level = touching.indexOf(most)
      for (let p = starts[id]; p < starts[id + 1]; p++) levels[pixels[p]] = level
    }
  }
}

/** Groups smoothed lightness into `count` values, in areas that are big enough to paint. */
export function group(l: Float32Array, width: number, height: number, count: number): ValueMap {
  const [lo, hi] = range(l)
  const raw = Uint8Array.from(l, (v) =>
    Math.min(count - 1, Math.max(0, Math.floor(((hi - v) / (hi - lo)) * count))),
  )
  const map = { width, height, count, levels: mostCommonNearby(raw, width, height, count) }
  mergeSmallAreas(map)
  return map
}

/** Finds the roomiest point of each area, which is where its number goes. */
export function labels(map: ValueMap): Label[] {
  const { levels, width: w, height: h } = map
  const { area, starts } = findAreas(map)
  const far = new Float32Array(levels.length).fill(Infinity)
  const step = (i: number, x: number, y: number, dx: number, dy: number) => {
    const inside = x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h
    const j = i + dy * w + dx
    const cost = dx && dy ? Math.SQRT2 : 1
    const d = inside && levels[j] === levels[i] ? far[j] + cost : cost
    if (d < far[i]) far[i] = d
  }
  for (let y = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++) {
      step(i, x, y, -1, 0)
      step(i, x, y, -1, -1)
      step(i, x, y, 0, -1)
      step(i, x, y, 1, -1)
    }
  }
  const found: Label[] = Array.from({ length: starts.length - 1 }, () => ({ x: 0, y: 0, radius: 0, level: 0 }))
  for (let y = h - 1, i = levels.length - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--, i--) {
      step(i, x, y, 1, 0)
      step(i, x, y, 1, 1)
      step(i, x, y, 0, 1)
      step(i, x, y, -1, 1)
      const label = found[area[i]]
      if (far[i] > label.radius) Object.assign(label, { x, y, radius: far[i], level: levels[i] })
    }
  }
  return found
}

/** The levels that appear in the picture, in the order that they are painted. */
export function layers(map: ValueMap, order: Order): number[] {
  const present = [...new Set(map.levels)].sort((a, b) => a - b)
  return order === 'lightest' ? present : present.reverse()
}

/**
 * Whether a layer covers a pixel of the given level. Light washes go under
 * everything darker. Opaque paint only goes where its own value is.
 */
export function covers(layer: number, level: number, order: Order): boolean {
  return order === 'lightest' ? level >= layer : level === layer
}
