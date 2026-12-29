// Orders a print of the painting that is on the easel.
import { work } from './easel'
import { $, all, choose, toast } from './page'
import { crop, printSize, tint } from './painting'
import { easel } from './studio'
import type { Mix } from './studio'

interface Print {
  id: string
  kind: 'paper' | 'canvas'
  inches: [number, number]
  price: number
}

/** Paying happens on another site, so the photo waits here until the person is back. */
const SHELF = 'paintly.order'

const dialog = $<HTMLDialogElement>('shop')
const proof = $<HTMLCanvasElement>('proof')
const hung = $('hung')
const wall = $('wall')
const pay = $<HTMLButtonElement>('pay')

let prints: Print[] = []
let print: Print
/** Which part of the painting is kept, from 0 at the left or top to 1 at the other end. */
let at = 0.5
let stopWork = () => {}
/** Goes up when the order is left, so that work for it is dropped. */
let visit = 0

const pounds = (pence: number) =>
  (pence / 100).toLocaleString('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: pence % 100 ? 2 : 0,
  })

const shape = () => print.inches[0] / print.inches[1]

async function loadPrints() {
  try {
    const response = await fetch('/api/prints')
    if (response.ok) prints = await response.json()
  } catch {
    // Without a connection there is nothing to order, and painting still works.
  }
  $('to-shop').hidden = prints.length === 0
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
    button.append(one.inches.map((side) => Math.round(side * 2.54)).join(' × ') + ' cm', price)
    button.dataset.id = one.id
    button.onclick = () => {
      pick(one)
      $('sizes').querySelector<HTMLElement>(`[data-id="${one.id}"]`)?.focus()
    }
    return button
  })
  choose(buttons, (button) => button.dataset.id === print.id)
  $('sizes').replaceChildren(...buttons)
  pay.querySelector('span')!.textContent = `Pay ${pounds(print.price)}`
}

/** Sizes the painting on the wall, so that a larger print looks larger. */
function layout() {
  if (!print || !dialog.open) return
  const { guide } = easel()
  const largest = Math.max(...prints.map(({ inches }) => inches[1]))
  const room = Math.min(wall.clientWidth, wall.clientHeight * (guide.width >= guide.height ? 1.35 : 1)) * 0.82
  // The difference is softened, or the small sizes would be hard to see.
  const long = room * (print.inches[1] / largest) ** 0.6
  const short = long * shape()
  const wide = guide.width >= guide.height
  hung.style.width = `${wide ? long : short}px`
  hung.style.height = `${wide ? short : long}px`
  hung.className = print.kind
}
new ResizeObserver(layout).observe(wall)

/** Cuts the part that will be printed out of the photo. */
function cut() {
  const { guide } = easel()
  const { x, y, width, height } = crop(guide, shape(), at)
  const sheet = document.createElement('canvas')
  sheet.width = guide.width
  sheet.height = guide.height
  const ctx = sheet.getContext('2d')!
  ctx.putImageData(guide, 0, 0)
  return ctx.getImageData(x, y, width, height)
}

/** Shows the right part of the painting straight away. */
function preview() {
  const { guide, canvas } = easel()
  const { x, y, width, height } = crop(guide, shape(), at)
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
  const { mix } = easel()
  const guide = cut()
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

function openShop() {
  const { painted } = easel()
  if (!painted) return
  visit++
  at = 0.5
  print ??= prints.find(({ kind }) => kind === 'canvas') ?? prints[0]
  setBusy(undefined)
  dialog.showModal()
  pick(print)
}

$('to-shop').onclick = openShop
dialog.onclose = () => {
  visit++
  stopWork()
}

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
  if (pay.disabled) return
  hung.setPointerCapture(event.pointerId)
  from = { x: event.clientX, y: event.clientY, at }
}
hung.onpointermove = (event) => {
  if (!from) return
  const { guide } = easel()
  const { width, height } = crop(guide, shape())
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

// ---------- paying ----------

function setBusy(message: string | undefined, done = 0) {
  pay.disabled = message !== undefined
  for (const button of all<HTMLButtonElement>('#kinds button, #sizes button')) button.disabled = pay.disabled
  pay.style.setProperty('--done', String(done))
  if (message) pay.querySelector('span')!.textContent = message
  else if (print) render()
}

/** Paints the print at full size, and gives it back as a JPEG. */
function paintPrint(): Promise<Blob> {
  const { mix } = easel()
  const guide = cut()
  const size = printSize(guide.width, guide.height)
  return new Promise((done, failed) => {
    stopWork()
    stopWork = work(
      [{ guide, size, ...mix, tinted: true }],
      ({ done: share, painting }) => {
        setBusy('Painting your print…', share * 0.8)
        if (!painting) return
        const sheet = document.createElement('canvas')
        sheet.width = size.width
        sheet.height = size.height
        sheet.getContext('2d')?.putImageData(new ImageData(painting, size.width, size.height), 0, 0)
        sheet.toBlob((blob) => (blob ? done(blob) : failed(new Error())), 'image/jpeg', 0.93)
      },
      () => failed(new Error()),
    )
  })
}

pay.onclick = async () => {
  const mine = visit
  const sorry = 'The order could not be started. Nothing has been paid. Please try again.'
  setBusy('Painting your print…')
  try {
    const body = await paintPrint()
    if (mine !== visit) return
    setBusy('Taking you to the till…', 0.9)
    const response = await fetch(`/api/orders?print=${print.id}&price=${print.price}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body,
    })
    const answer = (await response.json()) as { url?: string; message?: string }
    if (mine !== visit) return
    if (!answer.url) {
      if (response.status === 409) {
        await loadPrints()
        print = prints.find(({ id }) => id === print.id) ?? print
      }
      setBusy(undefined)
      toast(answer.message ?? sorry)
      return
    }
    await shelve()
    if (mine !== visit) return
    location.href = answer.url
  } catch {
    if (mine !== visit) return
    setBusy(undefined)
    toast(sorry)
  }
}

// The browser may keep the page as it was when the person comes back from paying.
addEventListener('pageshow', (event) => {
  if (event.persisted) setBusy(undefined)
})

async function shelve() {
  try {
    const { guide, mix } = easel()
    const sheet = document.createElement('canvas')
    sheet.width = guide.width
    sheet.height = guide.height
    sheet.getContext('2d')!.putImageData(guide, 0, 0)
    sessionStorage.setItem(SHELF, JSON.stringify({ photo: sheet.toDataURL('image/jpeg', 0.92), mix }))
  } catch {
    // The order goes on without it. The person would only have to open the photo again.
  }
}

/** Welcomes someone back from paying, and gives the painting that they left behind. */
export async function comeBack(): Promise<{ photo: string; mix: Mix } | undefined> {
  void loadPrints()
  const query = new URLSearchParams(location.search)
  const session = query.get('ordered')
  if (!session && !query.has('order')) return
  history.replaceState(null, '', location.pathname)
  if (session) void confirm(session)
  try {
    const left = sessionStorage.getItem(SHELF)
    sessionStorage.removeItem(SHELF)
    return left ? JSON.parse(left) : undefined
  } catch {
    return
  }
}

async function confirm(session: string) {
  try {
    const response = await fetch(`/api/orders/${encodeURIComponent(session)}`)
    const { paid } = (await response.json()) as { paid?: boolean }
    toast(paid ? 'Thank you. Your painting is off to the printer.' : 'Your payment is still being checked.')
  } catch {
    toast('Your order could not be checked just now. Your bank will show if it was paid.')
  }
}
