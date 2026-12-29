// Turns the painting that is on the easel into a print, and puts it in the basket.
import { cut, isFull, put, showBasket } from './basket'
import type { Item } from './basket'
import { work } from './easel'
import { $, all, choose, toast } from './page'
import { crop, tint } from './painting'
import { easel } from './studio'
import { pounds, prints, scaleOf, sizeOf } from './wall'
import type { Print } from './wall'

const dialog = $<HTMLDialogElement>('shop')
const proof = $<HTMLCanvasElement>('proof')
const hung = $('hung')
const wall = $('wall')
const add = $<HTMLButtonElement>('add')

let print: Print
/** Which part of the painting is kept, from 0 at the left or top to 1 at the other end. */
let at = 0.5
let stopWork = () => {}
/** The painting in the basket that is being changed, if it is not a new one. */
let changing: Item | undefined

/** Says whether the painting on the easel is new, or came from the basket. */
export function change(item: Item | undefined) {
  changing = item
  at = item?.at ?? 0.5
  print = prints.find(({ id }) => id === item?.print) ?? print
  $('to-shop').querySelector('span')!.textContent = item ? 'Update' : 'Print'
}

function pick(next: Print) {
  print = next
  render()
  hang()
}

function render() {
  choose(all('#kinds button'), (button) => button.dataset.kind === print.kind)
  const sizes = prints.filter(({ kind }) => kind === print.kind)
  const buttons = sizes.map((one) => {
    const button = document.createElement('button')
    button.type = 'button'
    const price = document.createElement('span')
    price.textContent = pounds(one.price)
    button.append(sizeOf(one), price)
    button.dataset.id = one.id
    button.onclick = () => {
      pick(one)
      $('sizes').querySelector<HTMLElement>(`[data-id="${one.id}"]`)?.focus()
    }
    return button
  })
  choose(buttons, (button) => button.dataset.id === print.id)
  $('sizes').replaceChildren(...buttons)
  add.textContent = changing ? 'Update basket' : 'Add to basket'
}

/** Sizes the painting on the wall, so that a larger print looks larger. */
function layout() {
  if (!print || !dialog.open) return
  const { guide } = easel()
  const wide = guide.width >= guide.height
  const largest = Math.max(...prints.map(({ inches }) => inches[1]))
  const room = Math.min(wall.clientWidth, wall.clientHeight * (wide ? 1.35 : 1)) * 0.82
  const long = room * scaleOf(print, largest)
  const short = (long * print.inches[0]) / print.inches[1]
  hung.style.width = `${wide ? long : short}px`
  hung.style.height = `${wide ? short : long}px`
  hung.className = `hung ${print.kind}`
}
new ResizeObserver(layout).observe(wall)

const kept = () => crop(easel().guide, print.inches[0] / print.inches[1], at)

/** Shows the right part of the painting straight away. */
function preview() {
  const { guide, canvas } = easel()
  const { x, y, width, height } = kept()
  const scale = canvas.width / guide.width
  proof.width = width
  proof.height = height
  proof
    .getContext('2d')!
    .drawImage(canvas, x * scale, y * scale, width * scale, height * scale, 0, 0, width, height)
  wall.classList.toggle('movable', width < guide.width || height < guide.height)
}

/** Shows the painting as it will be printed, which is painted again to fit the new shape. */
function hang() {
  stopWork()
  layout()
  preview()
  const { mix, guide: whole } = easel()
  const guide = cut(whole, print, at)
  const size = { width: guide.width, height: guide.height }
  stopWork = work(
    [{ guide, size, ...mix }],
    ({ painting }) => {
      if (!painting) return
      tint(painting, painting, mix.look)
      proof.getContext('2d')!.putImageData(new ImageData(painting, size.width, size.height), 0, 0)
    },
    () => {},
  )
}

$('to-shop').onclick = () => {
  if (!easel().painted) return
  if (!changing && isFull()) {
    toast('Your basket is full. Please pay for these paintings first.')
    return
  }
  print ??= prints.find(({ kind }) => kind === 'canvas') ?? prints[0]
  dialog.showModal()
  pick(print)
}
dialog.onclose = () => stopWork()

for (const button of all('#kinds button')) {
  button.onclick = () => {
    const same = prints.filter(({ kind }) => kind === button.dataset.kind)
    // The nearest size is kept when the material changes.
    const near = (one: Print) => Math.abs(one.inches[0] * one.inches[1] - print.inches[0] * print.inches[1])
    if (same.length) pick(same.reduce((a, b) => (near(b) < near(a) ? b : a)))
  }
}

// The painting can be moved when the print is a different shape.
let from: { x: number; y: number; at: number } | undefined
hung.onpointerdown = (event) => {
  hung.setPointerCapture(event.pointerId)
  from = { x: event.clientX, y: event.clientY, at }
}
hung.onpointermove = (event) => {
  if (!from) return
  const { guide } = easel()
  const { width, height } = kept()
  const scale = hung.clientWidth / width
  const spareX = (guide.width - width) * scale
  const spareY = (guide.height - height) * scale
  const moved =
    spareX > spareY ? (event.clientX - from.x) / spareX : spareY > 0 ? (event.clientY - from.y) / spareY : 0
  at = Math.max(0, Math.min(1, from.at - moved))
  stopWork()
  preview()
}
hung.onpointerup = hung.onpointercancel = () => {
  if (from && from.at !== at) hang()
  from = undefined
}

const jpeg = (canvas: HTMLCanvasElement, quality: number) =>
  new Promise<Blob>((done, failed) =>
    canvas.toBlob((blob) => (blob ? done(blob) : failed(new Error())), 'image/jpeg', quality),
  )

add.onclick = async () => {
  add.disabled = true
  try {
    const { guide, mix } = easel()
    const photo = document.createElement('canvas')
    photo.width = guide.width
    photo.height = guide.height
    photo.getContext('2d')!.putImageData(guide, 0, 0)
    const item: Item = {
      id: changing?.id ?? `${Date.now()}`,
      photo: changing?.photo ?? (await jpeg(photo, 0.95)),
      mix,
      print: print.id,
      at,
      preview: await jpeg(proof, 0.88),
    }
    await put(item)
    // From here on, the painting on the easel is the one in the basket.
    change(item)
    dialog.close()
    await showBasket()
  } catch {
    toast('The painting could not be added. Please try again.')
  } finally {
    add.disabled = false
  }
}
