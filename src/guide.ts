// "Paint it yourself": the values in the photo, and the layers to paint.
import { choose, $ } from './page'
import { covers, group, labels, layers, levelGray, lightness, smooth } from './values'
import type { Label, Order, ValueMap } from './values'

/** The parts that a layer leaves alone are blue, as no gray can be mistaken for it. */
const UNTOUCHED = [168, 203, 230]

const canvas = $<HTMLCanvasElement>('picture')
const probe = $('probe')

let photo: ImageData
let smoothed: Float32Array | undefined
let map: ValueMap
let numbers: Label[]
let count = 5
let order: Order = 'lightest'
/** The layer that is shown, or none for all the values together. */
let layer: number | undefined

export function setPhoto(image: ImageData) {
  photo = image
  smoothed = undefined
  layer = undefined
}

export function showGuide() {
  if (!smoothed) {
    smoothed = smooth(lightness(photo.data), photo.width, photo.height)
    regroup()
  }
  render()
}

function regroup() {
  map = group(smoothed!, photo.width, photo.height, count)
  numbers = labels(map)
  layer = undefined
}

const textOn = (gray: number) => (gray > 118 ? '#1d1d1c' : '#fff')

function render() {
  probe.hidden = true
  canvas.width = photo.width
  canvas.height = photo.height
  $('todo').textContent = instruction()
  $('order').querySelector('span')!.textContent =
    order === 'lightest' ? 'Lightest first' : 'Darkest first'
  $<HTMLButtonElement>('fewer').disabled = count === 3
  $<HTMLButtonElement>('more').disabled = count === 9
  renderSwatches()
  if (layer === undefined) drawValues()
  else drawLayer(layer)
}

function instruction() {
  if (layer === undefined) return 'Tap a value to see where to paint it.'
  if (order === 'lightest' && layer === layers(map, order)[0]) {
    return `Wash value ${layer + 1} over everything, or leave the paper bare.`
  }
  return `Paint value ${layer + 1} on everything that is not blue.`
}

function renderSwatches() {
  const present = layers(map, order)
  const levels = Array.from({ length: count }, (_, level) => level)
  if (order === 'darkest') levels.reverse()
  const buttons = levels.map((level) => {
    const button = document.createElement('button')
    const gray = levelGray(level, count)
    button.textContent = String(level + 1)
    button.dataset.level = String(level)
    button.style.background = `rgb(${gray} ${gray} ${gray})`
    button.style.color = textOn(gray)
    button.disabled = !present.includes(level)
    button.setAttribute('aria-label', `Show the layer for value ${level + 1}`)
    button.onclick = () => {
      layer = layer === level ? undefined : level
      render()
      $('swatches').querySelector<HTMLElement>(`[data-level="${level}"]`)?.focus({ preventScroll: true })
    }
    return button
  })
  choose(buttons, (button) => button.dataset.level === String(layer))
  $('swatches').replaceChildren(...buttons)
}

function drawValues() {
  const ctx = canvas.getContext('2d')!
  const { levels, width, height } = map
  const image = ctx.createImageData(width, height)
  const pixels = new Uint32Array(image.data.buffer)
  const opaque = (gray: number) => 0xff000000 | (gray << 16) | (gray << 8) | gray
  const grays = Array.from({ length: count }, (_, level) => levelGray(level, count))
  for (let i = 0; i < pixels.length; i++) pixels[i] = opaque(grays[levels[i]])

  // The contour is dark between light areas and light between dark ones.
  const outline = (i: number, j: number) => {
    if (levels[i] === levels[j]) return
    pixels[i] = pixels[j] = opaque(grays[levels[i]] + grays[levels[j]] > 236 ? 30 : 235)
  }
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (x < width - 1) outline(i, i + 1)
      if (y < height - 1) outline(i, i + width)
    }
  }
  ctx.putImageData(image, 0, 0)

  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const unit = Math.max(width, height) / 100
  for (const { x, y, radius, level } of numbers) {
    // A number that would not fit is left out. Tapping the area still shows it.
    if (radius < unit * 1.2) continue
    ctx.font = `600 ${Math.min(Math.max(radius, unit * 2.4), unit * 4)}px 'Figtree Variable', sans-serif`
    ctx.fillStyle = textOn(grays[level])
    ctx.fillText(String(level + 1), x, y)
  }
}

function drawLayer(shown: number) {
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(map.width, map.height)
  const gray = levelGray(shown, count)
  for (let i = 0, p = 0; i < map.levels.length; i++, p += 4) {
    const painted = covers(shown, map.levels[i], order)
    for (let c = 0; c < 3; c++) image.data[p + c] = painted ? gray : UNTOUCHED[c]
    image.data[p + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
}

/** Shows the value of the spot that was tapped. */
export function tap(event: MouseEvent) {
  const box = canvas.getBoundingClientRect()
  const x = Math.min(map.width - 1, Math.floor(((event.clientX - box.left) / box.width) * map.width))
  const y = Math.min(map.height - 1, Math.floor(((event.clientY - box.top) / box.height) * map.height))
  const level = map.levels[Math.max(0, y) * map.width + Math.max(0, x)]
  const gray = levelGray(level, count)
  const number = document.createElement('span')
  number.textContent = String(level + 1)
  probe.replaceChildren(number)
  probe.style.background = `rgb(${gray} ${gray} ${gray})`
  probe.style.color = textOn(gray)
  const across = event.clientX - box.left
  probe.className = event.clientX < 30 ? 'left' : event.clientX > innerWidth - 30 ? 'right' : ''
  probe.style.left = `${across}px`
  probe.style.top = `${event.clientY - box.top}px`
  probe.hidden = false
}

$('order').onclick = () => {
  order = order === 'lightest' ? 'darkest' : 'lightest'
  render()
}

const changeCount = (by: number) => {
  count += by
  regroup()
  render()
}
$('fewer').onclick = () => changeCount(-1)
$('more').onclick = () => changeCount(1)

// The picture moves when the window changes, so the bubble would mark the wrong spot.
addEventListener('resize', () => (probe.hidden = true))
