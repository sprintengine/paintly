import { expect, test } from 'vitest'
import { fit, paint, printSize } from './painting'
import type { Picture, Style } from './painting'

const styles: Style[] = ['oil', 'thick', 'knife', 'watercolour']

/** A picture that is blue on the left and orange on the right. */
function halves(width: number, height: number): Picture {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    data.set(i % width < width / 2 ? [40, 90, 190, 255] : [230, 140, 40, 255], i * 4)
  }
  return { width, height, data }
}

function average({ data, width, height }: Picture, from: number, to: number) {
  const sum = [0, 0, 0]
  let n = 0
  for (let y = Math.floor(height * 0.2); y < height * 0.8; y++) {
    for (let x = Math.floor(width * from); x < width * to; x++, n++) {
      for (let c = 0; c < 3; c++) sum[c] += data[(y * width + x) * 4 + c]
    }
  }
  return sum.map((v) => v / n)
}

test.each(styles)('%s keeps the colours of the photo where they were', (style) => {
  const guide = halves(180, 120)
  const painting = { ...guide, data: paint(guide, guide, style) }
  const [lr, , lb] = average(painting, 0.15, 0.4)
  const [rr, , rb] = average(painting, 0.6, 0.85)
  expect(lb).toBeGreaterThan(lr + 50)
  expect(rr).toBeGreaterThan(rb + 50)
})

test.each(styles)('%s looks the same on a print as on the screen', (style) => {
  const guide = halves(180, 120)
  // This is taller than one strip of the watercolour.
  const size = { width: 720, height: 480 }
  const screen = { ...guide, data: paint(guide, guide, style) }
  const print = { ...size, data: paint(guide, size, style) }
  const a = average(screen, 0.15, 0.4)
  const b = average(print, 0.15, 0.4)
  for (let c = 0; c < 3; c++) expect(Math.abs(a[c] - b[c])).toBeLessThan(20)
  expect(print.data.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true)
})

test.each(styles)('%s copes with a tiny photo', (style) => {
  const guide = halves(3, 2)
  expect(paint(guide, guide, style)).toHaveLength(24)
})

test('watercolour covers most of a long, thin photo', () => {
  const guide = halves(1000, 100)
  const data = paint(guide, guide, 'watercolour')
  let bare = 0
  for (let p = 0; p < data.length; p += 4) if (Math.min(data[p], data[p + 1], data[p + 2]) > 225) bare++
  expect(bare / (data.length / 4)).toBeLessThan(0.3)
})

test('a print has 300 dots per inch on A3, and never too many pixels for a phone', () => {
  expect(printSize(1400, 933).width).toBe(4961)
  const square = printSize(1400, 1400)
  expect(square.width * square.height).toBeLessThanOrEqual(4096 * 4096)
  expect(fit(4000, 1, 1400)).toEqual({ width: 1400, height: 1 })
})
