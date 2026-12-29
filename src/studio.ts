// Where a photo is painted, and where the paint is adjusted.
import { work } from './easel'
import { setPhoto, showGuide, tap } from './guide'
import { icon } from './icons'
import type { Icon } from './icons'
import { $, all, choose, toast } from './page'
import { fit, GUIDE_SIDE, PLAIN, printSize, tint } from './painting'
import type { Look, Size, Style } from './painting'

type Mode = 'painting' | 'guide'

export interface Mix {
  style: Style
  look: Look
}

const NAMES: Record<Style, string> = {
  thick: 'Thick oil',
  oil: 'Oil',
  knife: 'Palette knife',
  watercolour: 'Watercolour',
}

/** While a slider moves, a quick painting of this size is shown before the real one. */
const DRAFT_SIDE = 700
const THUMB = 220
const KEPT = 'paintly.styles'
const PRODIGI = 'https://www.prodigi.com/manual-order-form/'

const canvas = $<HTMLCanvasElement>('picture')
const frame = $('frame')
const stage = $('stage')

let guide: ImageData
let draft: ImageData
let detail: ImageData
let mode: Mode = 'painting'
let mix: Mix = { style: 'thick', look: { ...PLAIN } }
let kept: Mix[] = readKept()
/** The painting as it was painted, before its colours are adjusted. */
let shown: ImageData | undefined
/** The latest finished paintings, so that going back to one is instant. */
const finished = new Map<string, ImageData>()
let stopPainting = () => {}
let stopThumbs = () => {}
let stopPrint: (() => void) | undefined

function readKept(): Mix[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEPT) ?? '[]') as Mix[]
    return saved.filter(({ style }) => style in NAMES).map(({ style, look }) => ({ style, look: { ...PLAIN, ...look } }))
  } catch {
    return []
  }
}

// ---------- opening a photo ----------

function copy(image: HTMLImageElement, { width, height }: Size, crop?: number): ImageData {
  const sheet = document.createElement('canvas')
  sheet.width = width
  sheet.height = height
  const ctx = sheet.getContext('2d', { willReadFrequently: true })!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  ctx.imageSmoothingQuality = 'high'
  if (crop) {
    const { naturalWidth: w, naturalHeight: h } = image
    ctx.drawImage(image, (w - crop) / 2, (h - crop) / 2, crop, crop, 0, 0, width, height)
  } else ctx.drawImage(image, 0, 0, width, height)
  return ctx.getImageData(0, 0, width, height)
}

export function openPhoto(image: HTMLImageElement, start?: Mix) {
  const { naturalWidth: w, naturalHeight: h } = image
  guide = copy(image, fit(w, h, GUIDE_SIDE))
  draft = copy(image, fit(w, h, DRAFT_SIDE))
  detail = copy(image, { width: THUMB, height: THUMB }, Math.min(w, h) * 0.42)
  setPhoto(copy(image, fit(w, h, Math.min(1000, Math.max(w, h)))))
  const photo = $<HTMLCanvasElement>('photo')
  photo.width = guide.width
  photo.height = guide.height
  photo.getContext('2d')!.putImageData(guide, 0, 0)
  closePhoto()
  if (start) mix = { style: start.style, look: { ...start.look } }
  shown = undefined
  finished.clear()
  mode = 'painting'
  compare(false)
  const print = printSize(guide.width, guide.height)
  $('screen-size').textContent = `${guide.width} × ${guide.height}`
  $('print-size').textContent = `${print.width} × ${print.height}, enough for A3`
  renderStyles()
  render()
}

export function closePhoto() {
  stopPainting()
  stopThumbs()
  stopPrint?.()
  stopPrint = undefined
  renderSave()
}

/** What is on the easel now: the photo, how it is painted, and the picture on the screen. */
export const easel = () => ({
  guide,
  mix: { style: mix.style, look: { ...mix.look } },
  painted: shown !== undefined,
  canvas,
})

// ---------- the picture ----------

function layout() {
  if (!guide) return
  const style = getComputedStyle(stage)
  const w = stage.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  const h = stage.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
  const scale = Math.min(w / guide.width, h / guide.height)
  frame.style.width = `${guide.width * scale}px`
  frame.style.height = `${guide.height * scale}px`
}
new ResizeObserver(layout).observe(stage)

export function render() {
  layout()
  choose(all('[data-mode]'), (button) => button.dataset.mode === mode)
  $('studio').dataset.showing = mode
  if (mode === 'guide') {
    showGuide()
    return
  }
  $('probe').hidden = true
  renderControls()
  paintIt()
}

const keyOf = ({ style, look }: Mix) => [style, look.stroke, look.mess, look.body].join()

/** Puts the painting on the screen with its colours adjusted. */
function draw() {
  if (mode !== 'painting') return
  const from = shown ?? guide
  canvas.width = from.width
  canvas.height = from.height
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(from.width, from.height)
  if (shown) tint(from.data, image.data, mix.look)
  else image.data.set(from.data)
  ctx.putImageData(image, 0, 0)
}

function paintIt() {
  stopPainting()
  const key = keyOf(mix)
  const done = finished.get(key)
  if (done) {
    shown = done
    $('working').hidden = true
    draw()
    return
  }
  draw()
  $('working').hidden = false
  // The first painting builds up on the photo. After that, a quick draft follows the sliders.
  const first = !shown
  const { style } = mix
  const look = { ...mix.look }
  const sized = (picture: ImageData) => ({
    guide: picture,
    size: { width: picture.width, height: picture.height },
    style,
    look,
  })
  const jobs = first ? [{ ...sized(guide), watch: true }] : [sized(draft), sized(guide)]
  stopPainting = work(
    jobs,
    ({ job, done, painting }) => {
      if (!painting) return
      const from = !first && job === 0 ? draft : guide
      shown = new ImageData(painting, from.width, from.height)
      if (done === 1 && job === jobs.length - 1) {
        finished.set(key, shown)
        if (finished.size > 8) finished.delete(finished.keys().next().value!)
        $('working').hidden = true
      }
      draw()
    },
    () => {
      $('working').hidden = true
      toast('The painting could not be made. Please try again.')
    },
  )
}

// ---------- comparing with the photo ----------

let split = 0

function compare(on: boolean, at = 50) {
  split = on ? Math.max(0, Math.min(100, at)) : 0
  frame.classList.toggle('comparing', on)
  frame.style.setProperty('--split', `${split}%`)
  $('split').setAttribute('aria-valuenow', String(Math.round(split)))
  $('compare').setAttribute('aria-pressed', String(on))
}

$('compare').onclick = () => compare(!frame.classList.contains('comparing'))
const handle = $('split')
handle.onpointerdown = (event) => handle.setPointerCapture(event.pointerId)
handle.onpointermove = (event) => {
  if (!handle.hasPointerCapture(event.pointerId)) return
  const box = frame.getBoundingClientRect()
  compare(true, ((event.clientX - box.left) / box.width) * 100)
}
handle.onkeydown = (event) => {
  const by = { ArrowLeft: -5, ArrowRight: 5 }[event.key]
  if (by) compare(true, split + by)
}

canvas.onclick = (event) => {
  if (mode === 'guide') tap(event)
}

// ---------- the paints ----------

const same = (a: Mix, b: Mix) =>
  a.style === b.style && (Object.keys(PLAIN) as (keyof Look)[]).every((k) => a.look[k] === b.look[k])

const isPlain = () => same(mix, { style: mix.style, look: PLAIN })

function renderStyles() {
  stopThumbs()
  const mixes: Mix[] = [
    ...(Object.keys(NAMES) as Style[]).map((style) => ({ style, look: PLAIN })),
    ...kept,
  ]
  const thumbs = mixes.map((one, i) => {
    const mine = i - Object.keys(NAMES).length
    const card = document.createElement('div')
    card.className = 'card'
    const button = document.createElement('button')
    const picture = document.createElement('canvas')
    picture.width = picture.height = THUMB
    picture.getContext('2d')!.putImageData(detail, 0, 0)
    const name = mine < 0 ? NAMES[one.style] : `My style ${mine + 1}`
    button.append(picture, name)
    button.dataset.index = String(i)
    button.onclick = () => {
      // A paint keeps the colours that were chosen. A kept style brings its own.
      mix = { style: one.style, look: { ...(mine < 0 ? mix.look : one.look) } }
      render()
    }
    card.append(button)
    if (mine >= 0) {
      const remove = document.createElement('button')
      remove.className = 'remove'
      remove.setAttribute('aria-label', `Remove ${name}`)
      remove.append(icon('remove'))
      remove.onclick = () => {
        kept.splice(mine, 1)
        storeKept()
      }
      card.append(remove)
    }
    return { card, picture }
  })
  $('styles').replaceChildren(...thumbs.map(({ card }) => card))
  const size = { width: THUMB, height: THUMB }
  stopThumbs = work(
    // A thumbnail is a close-up, so its strokes are broader than in the whole picture.
    mixes.map(({ style, look }) => ({
      guide: detail,
      size,
      style,
      look: { ...look, stroke: Math.min(100, look.stroke + 40) },
      tinted: true,
    })),
    ({ job, painting }) => {
      if (painting) {
        thumbs[job].picture.getContext('2d')!.putImageData(new ImageData(painting, THUMB, THUMB), 0, 0)
      }
    },
    () => {},
  )
}

function storeKept() {
  try {
    localStorage.setItem(KEPT, JSON.stringify(kept))
  } catch {
    toast('This browser does not let Paintly remember styles.')
  }
  renderStyles()
  renderControls()
}

// ---------- the sliders ----------

const SLIDERS: { group: 'strokes' | 'colour'; key: keyof Look; name: string; icon: Icon }[] = [
  { group: 'strokes', key: 'stroke', name: 'Brush size', icon: 'stroke' },
  { group: 'strokes', key: 'mess', name: 'Messiness', icon: 'mess' },
  { group: 'strokes', key: 'body', name: 'Texture', icon: 'body' },
  { group: 'colour', key: 'vibrancy', name: 'Vibrancy', icon: 'vibrancy' },
  { group: 'colour', key: 'warmth', name: 'Warmth', icon: 'warmth' },
  { group: 'colour', key: 'light', name: 'Light', icon: 'light' },
  { group: 'colour', key: 'contrast', name: 'Contrast', icon: 'contrast' },
]

let pausing: number | undefined
let drawing = 0
let dragging = false
for (const end of ['pointerup', 'pointercancel', 'keydown']) {
  addEventListener(end, () => (dragging = false), true)
}

const inputs = SLIDERS.map(({ group, key, name, icon: glyph }) => {
  const label = document.createElement('label')
  const input = document.createElement('input')
  input.type = 'range'
  input.min = '0'
  input.max = '100'
  input.className = key
  input.onpointerdown = () => (dragging = true)
  input.oninput = () => {
    let value = Number(input.value)
    // The middle is easy to find again when dragging. The arrow keys step past it.
    if (dragging && Math.abs(value - 50) < 3) value = 50
    mix.look[key] = value
    renderControls()
    if (group === 'colour') {
      cancelAnimationFrame(drawing)
      drawing = requestAnimationFrame(draw)
    } else {
      clearTimeout(pausing)
      pausing = setTimeout(paintIt, 90)
    }
  }
  input.ondblclick = () => {
    input.value = '50'
    input.dispatchEvent(new Event('input'))
  }
  label.append(icon(glyph), name, input)
  $(group).append(label)
  return { key, input }
})

function renderControls() {
  for (const { key, input } of inputs) {
    input.value = String(mix.look[key])
    input.style.setProperty('--at', String(mix.look[key] / 100))
  }
  const own = kept.findIndex((one) => same(one, mix))
  const styles = Object.keys(NAMES)
  const chosen = own >= 0 ? styles.length + own : styles.indexOf(mix.style)
  choose(all('#styles [data-index]'), (button) => button.dataset.index === String(chosen))
  $<HTMLButtonElement>('reset').disabled = isPlain()
  $<HTMLButtonElement>('keep').disabled = isPlain() || own >= 0
}

const between = (low: number, high: number) => Math.round(low + Math.random() * (high - low))

$('surprise').onclick = () => {
  const styles = (Object.keys(NAMES) as Style[]).filter((style) => style !== mix.style)
  mix = {
    style: styles[between(0, styles.length - 1)],
    look: {
      stroke: between(15, 95),
      mess: between(20, 95),
      body: between(30, 90),
      vibrancy: between(40, 95),
      warmth: between(25, 78),
      light: between(42, 62),
      contrast: between(40, 75),
    },
  }
  render()
}

$('reset').onclick = () => {
  mix.look = { ...PLAIN }
  render()
}

$('keep').onclick = () => {
  kept.push({ style: mix.style, look: { ...mix.look } })
  storeKept()
  showTab('paint')
  $('styles').lastElementChild?.scrollIntoView({ block: 'nearest', inline: 'end' })
  toast('Your style is kept with the paints.')
}

function showTab(tab: string) {
  $('painting-controls').dataset.tab = tab
  choose(all('[data-tab]').filter((el) => el.tagName === 'BUTTON'), (button) => button.dataset.tab === tab)
}
for (const button of all('#tabs button')) button.onclick = () => showTab(button.dataset.tab!)
showTab('paint')

for (const button of all('[data-mode]')) {
  button.onclick = () => {
    mode = button.dataset.mode as Mode
    if (mode === 'guide') {
      stopPainting()
      $('working').hidden = true
    }
    render()
  }
}

// ---------- saving ----------

function renderSave(done?: number) {
  const save = $<HTMLButtonElement>('save')
  save.disabled = stopPrint !== undefined
  save.style.setProperty('--done', String(done ?? 0))
  save.querySelector('span')!.textContent = done === undefined ? 'Save' : `${Math.round(done * 100)}%`
}

for (const button of all('[data-save]')) {
  button.onclick = () => {
    $('save-menu').hidePopover()
    savePainting(button.dataset.save === 'print')
  }
}

function savePainting(print: boolean) {
  const size = print ? printSize(guide.width, guide.height) : { width: guide.width, height: guide.height }
  const name = `paintly-${mix.style}${print ? '-print' : ''}.jpg`
  const failed = () => {
    stopPrint = undefined
    renderSave()
    toast('The painting could not be saved. This device may be short of memory.')
  }
  stopPrint = work(
    [{ guide, size, style: mix.style, look: { ...mix.look }, tinted: true }],
    ({ done, painting }) => {
      renderSave(done)
      if (!painting) return
      const sheet = document.createElement('canvas')
      sheet.width = size.width
      sheet.height = size.height
      sheet.getContext('2d')?.putImageData(new ImageData(painting, size.width, size.height), 0, 0)
      const mine = stopPrint
      sheet.toBlob(
        (blob) => {
          // Another photo may have been opened in the meantime.
          if (stopPrint !== mine) return
          if (!blob) return failed()
          const link = document.createElement('a')
          link.href = URL.createObjectURL(blob)
          link.download = name
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
          stopPrint = undefined
          renderSave()
          if (print && $('to-shop').hidden) toast('Saved, and ready to print.', { text: 'Order a print', href: PRODIGI })
          else toast('Saved.')
        },
        'image/jpeg',
        0.93,
      )
    },
    failed,
  )
  renderSave(0)
}
