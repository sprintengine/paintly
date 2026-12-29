import type { Job, Stage } from './painter'
import { fit, GUIDE_SIDE, printSize } from './painting'
import type { Size, Style } from './painting'
import { covers, group, labels, layers, levelGray, lightness, smooth } from './values'
import type { Label, Order, ValueMap } from './values'

type View = 'photo' | 'painting' | 'values' | 'layers'

/** The longest side that a photo is shrunk to. Areas are painted, so detail is not needed. */
const LONGEST_SIDE = 1000

/** The parts that a layer leaves alone are blue, as no gray can be mistaken for it. */
const UNTOUCHED = [168, 203, 230]

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = $<HTMLCanvasElement>('picture')
const ctx = canvas.getContext('2d')!
const probe = $('probe')
const swatches = $('swatches')

let photo: ImageData
let smoothed: Float32Array
let map: ValueMap
let numbers: Label[]
let view: View = 'values'
let count = 5
let order: Order = 'lightest'
let layer = 0

/** A copy of the photo with enough detail to paint from. */
let guide: ImageData
let style: Style = 'thick'
/** The painting in each style that has been painted from this photo so far. */
const paintings = new Map<Style, ImageData>()
let easel: Worker | undefined
let press: Worker | undefined

async function open(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const { naturalWidth: width, naturalHeight: height } = image
    const shrink = Math.min(1, LONGEST_SIDE / Math.max(width, height))
    guide = copy(image, fit(width, height, GUIDE_SIDE))
    photo = copy(image, {
      width: Math.max(1, Math.round(width * shrink)),
      height: Math.max(1, Math.round(height * shrink)),
    })
  } catch {
    $('problem').textContent = 'That picture could not be opened. Please try another one.'
    return
  } finally {
    URL.revokeObjectURL(url)
  }
  $('problem').textContent = ''
  smoothed = smooth(lightness(photo.data), photo.width, photo.height)
  stopPainting()
  paintings.clear()
  view = 'painting'
  regroup()
  $('start').hidden = true
  $('work').hidden = false
}

function copy(image: HTMLImageElement, { width, height }: Size): ImageData {
  canvas.width = width
  canvas.height = height
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height)
}

function regroup() {
  map = group(smoothed, photo.width, photo.height, count)
  numbers = labels(map)
  layer = layers(map, order)[0]
  render()
}

const textOn = (gray: number) => (gray > 118 ? '#1d1d1c' : '#fff')

function render() {
  probe.hidden = true
  for (const button of $('views').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.view === view))
  }
  $('steps').style.visibility = view === 'layers' ? 'visible' : 'hidden'
  $('order').textContent = order === 'lightest' ? 'Lightest first' : 'Darkest first'
  $('todo').textContent = instruction()
  $<HTMLButtonElement>('fewer').disabled = count === 3
  $<HTMLButtonElement>('more').disabled = count === 9
  renderSwatches()

  $('paints').hidden = view !== 'painting'
  $('plan').hidden = view === 'painting'
  if (view === 'painting') {
    drawPainting()
    return
  }
  canvas.width = photo.width
  canvas.height = photo.height
  if (view === 'photo') ctx.putImageData(photo, 0, 0)
  else if (view === 'values') drawValues()
  else drawLayer()
}

function instruction() {
  const everywhere = order === 'lightest' && layer === layers(map, order)[0]
  if (everywhere) return `Wash value ${layer + 1} over everything, or leave the paper bare.`
  return `Paint value ${layer + 1} on everything that is not blue.`
}

function renderSwatches() {
  const present = layers(map, order)
  const all = Array.from({ length: count }, (_, level) => level)
  if (view === 'layers' && order === 'darkest') all.reverse()
  swatches.replaceChildren(
    ...all.map((level) => {
      const button = document.createElement('button')
      const gray = levelGray(level, count)
      button.textContent = String(level + 1)
      button.style.background = `rgb(${gray} ${gray} ${gray})`
      button.style.color = textOn(gray)
      button.disabled = !present.includes(level)
      button.setAttribute('aria-label', `Show the layer for value ${level + 1}`)
      button.setAttribute('aria-pressed', String(view === 'layers' && level === layer))
      button.onclick = () => {
        layer = level
        view = 'layers'
        render()
        swatches.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({ preventScroll: true })
      }
      return button
    }),
  )
}

function drawValues() {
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
    ctx.font = `600 ${Math.min(Math.max(radius, unit * 2.4), unit * 4)}px system-ui, sans-serif`
    ctx.fillStyle = textOn(grays[level])
    ctx.fillText(String(level + 1), x, y)
  }
}

function drawLayer() {
  const image = ctx.createImageData(map.width, map.height)
  const gray = levelGray(layer, count)
  for (let i = 0, p = 0; i < map.levels.length; i++, p += 4) {
    const painted = covers(layer, map.levels[i], order)
    for (let c = 0; c < 3; c++) image.data[p + c] = painted ? gray : UNTOUCHED[c]
    image.data[p + 3] = 255
  }
  ctx.putImageData(image, 0, 0)
}

function startPainting(job: Job, onStage: (stage: Stage) => void, onError: () => void): Worker {
  const worker = new Worker(new URL('./painter.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<Stage>) => {
    if (data.done === 1) worker.terminate()
    onStage(data)
  }
  worker.onerror = () => {
    worker.terminate()
    onError()
  }
  worker.postMessage(job)
  return worker
}

function stopPainting() {
  easel?.terminate()
  press?.terminate()
  easel = press = undefined
  $('trouble').textContent = ''
}

function drawPainting() {
  for (const button of $('styles').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.style === style))
  }
  const painting = paintings.get(style)
  if (!press) $('save').textContent = 'Save for printing'
  $<HTMLButtonElement>('save').disabled = !painting || press !== undefined
  canvas.width = guide.width
  canvas.height = guide.height
  ctx.putImageData(painting ?? guide, 0, 0)
  if (painting || easel) return

  // The painting appears on the photo one layer of paint at a time.
  const { width, height } = guide
  const making = style
  easel = startPainting(
    { guide, size: { width, height }, style, watch: true },
    ({ done, painting }) => {
      if (!painting) return
      const image = new ImageData(painting, width, height)
      if (done === 1) {
        paintings.set(making, image)
        easel = undefined
        if (view === 'painting') render()
      } else if (view === 'painting') ctx.putImageData(image, 0, 0)
    },
    () => {
      easel = undefined
      $('trouble').textContent = 'The painting could not be made. Please try a different paint.'
    },
  )
}

function savePrint() {
  const size = printSize(guide.width, guide.height)
  const name = `paintly-${style}.jpg`
  const failed = () => {
    press = undefined
    $('trouble').textContent = 'The print could not be saved. This device may be short of memory.'
    if (view === 'painting') drawPainting()
  }
  $('trouble').textContent = ''
  $<HTMLButtonElement>('save').disabled = true
  $('save').textContent = 'Painting it at A3…'
  press = startPainting(
    { guide, size, style, watch: false },
    ({ done, painting }) => {
      if (!painting) {
        $('save').textContent = `Painting it at A3… ${Math.round(done * 100)}%`
        return
      }
      const sheet = document.createElement('canvas')
      sheet.width = size.width
      sheet.height = size.height
      sheet.getContext('2d')?.putImageData(new ImageData(painting, size.width, size.height), 0, 0)
      const mine = press
      sheet.toBlob(
        (blob) => {
          // A new photo may have been opened in the meantime.
          if (press !== mine) return
          if (!blob) return failed()
          const link = document.createElement('a')
          link.href = URL.createObjectURL(blob)
          link.download = name
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
          press = undefined
          if (view === 'painting') render()
        },
        'image/jpeg',
        0.93,
      )
    },
    failed,
  )
}

for (const button of $('styles').querySelectorAll('button')) {
  button.onclick = () => {
    if (button.dataset.style === style) return
    style = button.dataset.style as Style
    easel?.terminate()
    easel = undefined
    $('trouble').textContent = ''
    render()
  }
}

$('save').onclick = savePrint

for (const input of document.querySelectorAll('input')) {
  input.onchange = () => {
    const file = input.files?.[0]
    // Clearing the input lets the same photo be chosen again.
    if (file) void open(file).finally(() => (input.value = ''))
  }
}

for (const button of $('views').querySelectorAll('button')) {
  button.onclick = () => {
    view = button.dataset.view as View
    render()
  }
}

$('again').onclick = () => {
  stopPainting()
  $('work').hidden = true
  $('start').hidden = false
}

$('order').onclick = () => {
  order = order === 'lightest' ? 'darkest' : 'lightest'
  layer = layers(map, order)[0]
  render()
}

const changeCount = (by: number) => {
  count += by
  regroup()
}
$('fewer').onclick = () => changeCount(-1)
$('more').onclick = () => changeCount(1)

canvas.onclick = (event) => {
  if (view === 'painting') return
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
  const stage = $('stage').getBoundingClientRect()
  const across = event.clientX - stage.left
  probe.className = across < 30 ? 'left' : across > stage.width - 30 ? 'right' : ''
  probe.style.left = `${across}px`
  probe.style.top = `${event.clientY - stage.top}px`
  probe.hidden = false
}

// The picture moves when the phone is turned, so the bubble would mark the wrong spot.
window.onresize = () => (probe.hidden = true)
