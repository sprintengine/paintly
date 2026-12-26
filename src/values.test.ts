import { describe, expect, it } from 'vitest'
import { covers, grayOf, group, labels, layers, lightness, range, smooth } from './values'

const pixel = (r: number, g: number, b: number) => lightness(new Uint8ClampedArray([r, g, b, 255]))[0]

/** A picture whose lightness is given by a function of the position. */
function picture(w: number, h: number, at: (x: number, y: number) => number) {
  return Float32Array.from({ length: w * h }, (_, i) => at(i % w, Math.floor(i / w)))
}

describe('lightness', () => {
  it('matches known CIE L* values', () => {
    expect(pixel(255, 255, 255)).toBeCloseTo(100, 1)
    expect(pixel(0, 0, 0)).toBe(0)
    expect(pixel(119, 119, 119)).toBeCloseTo(50, 0)
    expect(pixel(255, 255, 0)).toBeCloseTo(97.1, 0)
    expect(pixel(0, 0, 255)).toBeCloseTo(32.3, 0)
  })

  it('is undone by grayOf', () => {
    for (const g of [0, 5, 60, 128, 200, 255]) expect(grayOf(pixel(g, g, g))).toBe(g)
  })
})

describe('range', () => {
  it('uses the whole range of a photo with good contrast', () => {
    const [lo, hi] = range(picture(100, 100, (x) => 10 + (x * 80) / 99))
    expect(lo).toBeCloseTo(10, 0)
    expect(hi).toBeCloseTo(90, 0)
  })

  it('does not stretch a flat photo over every value', () => {
    expect(range(picture(10, 10, () => 50))).toEqual([30, 70])
    expect(range(picture(10, 10, () => 100))).toEqual([60, 100])
    expect(range(picture(10, 10, () => 0))).toEqual([0, 40])
  })
})

describe('group', () => {
  const stripes = picture(200, 100, (x) => 90 - Math.floor(x / 40) * 20)

  it('puts five known grays into five values, lightest first', () => {
    const map = group(smooth(stripes, 200, 100), 200, 100, 5)
    expect([20, 60, 100, 140, 180].map((x) => map.levels[50 * 200 + x])).toEqual([0, 1, 2, 3, 4])
  })

  it('merges specks into the area around them', () => {
    const speck = picture(300, 300, (x, y) => (x < 150 ? (Math.hypot(x - 70, y - 70) < 4 ? 10 : 90) : 10))
    const map = group(speck, 300, 300, 3)
    expect(map.levels[70 * 300 + 70]).toBe(0)
    expect(labels(map)).toHaveLength(2)
  })

  it('does not leave a sliver of middle value along a soft edge', () => {
    const edge = picture(500, 500, (x) => (x < 249 ? 90 : x > 250 ? 10 : 50))
    expect(layers(group(edge, 500, 500, 5), 'lightest')).toEqual([0, 4])
  })

  it('ignores texture', () => {
    const noisy = picture(250, 250, (x, y) => (x < 125 ? 85 : 15) + ((x * 7 + y * 13) % 5) * 3 - 6)
    expect(labels(group(smooth(noisy, 250, 250), 250, 250, 5))).toHaveLength(2)
  })
})

describe('labels', () => {
  it('puts the number inside an area that bends', () => {
    // The centre of this L shape is outside it.
    const map = group(picture(200, 200, (x, y) => (x < 40 || y > 160 ? 10 : 90)), 200, 200, 2)
    const found = labels(map)
    expect(found).toHaveLength(2)
    for (const { x, y, level, radius } of found) {
      expect(map.levels[y * 200 + x]).toBe(level)
      expect(radius).toBeGreaterThan(15)
    }
  })
})

describe('layers', () => {
  it('orders the values that are present', () => {
    const map = { width: 4, height: 1, count: 5, levels: new Uint8Array([3, 0, 3, 1]) }
    expect(layers(map, 'lightest')).toEqual([0, 1, 3])
    expect(layers(map, 'darkest')).toEqual([3, 1, 0])
  })

  it('washes light layers under darker ones, and keeps opaque layers apart', () => {
    expect([0, 1, 2].map((level) => covers(1, level, 'lightest'))).toEqual([false, true, true])
    expect([0, 1, 2].map((level) => covers(1, level, 'darkest'))).toEqual([false, true, false])
  })
})
