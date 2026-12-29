// The paintings that someone is going to buy. They are kept on the device, and
// each one is painted at full size and uploaded while the person does other things.
import { work } from './easel'
import { icon } from './icons'
import { $, all, toast } from './page'
import { crop, printSize } from './painting'
import type { Mix } from './studio'
import { hangUp, loadPrints, pounds, prints } from './wall'
import type { Print } from './wall'

export interface Item {
  id: string
  photo: Blob
  mix: Mix
  /** Which print it is, and which part of the painting is kept on it. */
  print: string
  at: number
  /** A small picture of the finished print. */
  preview: Blob
  /** The names that the server gave to the full-size painting and to the small picture. */
  sent?: { file: string; preview: string; on: number }
}

const MOST = 10
/** The server throws paintings away after 60 days, so they are sent again well before that. */
const FRESH = 30 * 24 * 3_600_000

const dialog = $<HTMLDialogElement>('basket')
const pay = $<HTMLButtonElement>('pay')

let items: Item[] = []

// ---------- keeping it on the device ----------

const db = new Promise<IDBDatabase>((done, failed) => {
  const asked = indexedDB.open('paintly', 1)
  asked.onupgradeneeded = () => asked.result.createObjectStore('basket', { keyPath: 'id' })
  asked.onsuccess = () => done(asked.result)
  asked.onerror = () => failed(asked.error)
})

async function store<T>(use: (basket: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  try {
    const change = (await db).transaction('basket', 'readwrite')
    const asked = use(change.objectStore('basket'))
    return await new Promise((done, failed) => {
      change.oncomplete = () => done(asked.result)
      change.onerror = change.onabort = () => failed(change.error)
    })
  } catch {
    // The basket still works without this. It is only forgotten when the page closes.
    return undefined
  }
}

/** Reads the basket again, because another tab may have changed it. */
async function read() {
  const found = await store<Item[]>((basket) => basket.getAll())
  if (found) items = found
  renderCount()
}

export async function openShop() {
  await Promise.all([loadPrints(), read()])
  // The count needs both, because it leaves out what is not on sale.
  renderCount()
  prepare()
}

const printOf = (item: Item) => prints.find(({ id }) => id === item.print)
/** A print may no longer be on sale, and then it is left out. */
const onSale = () => items.filter(printOf)

export const isFull = () => items.length >= MOST

export async function put(item: Item) {
  const at = items.findIndex(({ id }) => id === item.id)
  if (at < 0) items.push(item)
  else items[at] = item
  renderCount()
  await store((basket) => basket.put(item))
  prepare()
}

async function remove(id: string) {
  items = items.filter((item) => item.id !== id)
  render()
  renderCount()
  await store((basket) => basket.delete(id))
  prepare()
}

/** Takes out what has been bought. */
export async function bought(previews: string[]) {
  await read()
  const gone = items.filter(({ sent }) => sent && previews.includes(sent.preview))
  for (const { id } of gone) await remove(id)
}

// ---------- painting and sending ----------

const isSent = ({ sent }: Item) => sent !== undefined && Date.now() - sent.on < FRESH

let making: { item: Item; share: number; stop: () => void } | undefined
/** What could not be made. It is tried again when the person wants to pay. */
const failed = new Set<Item>()
let onChange = () => {}

/** Makes the next painting that is not ready. They are made one at a time, to spare the memory. */
function prepare() {
  // The one being made may have been changed or taken out.
  if (making && !items.includes(making.item)) {
    making.stop()
    making = undefined
  }
  if (making) return
  const item = onSale().find((one) => !isSent(one) && !failed.has(one))
  if (!item) return
  const mine = { item, share: 0, stop: () => {} }
  making = mine
  void make(item, mine)
    .then(async (sent) => {
      if (making !== mine) return
      item.sent = sent
      await store((basket) => basket.put(item))
    })
    .catch(() => failed.add(item))
    .finally(() => {
      if (making !== mine) return
      making = undefined
      onChange()
      prepare()
    })
}

async function send(body: Blob): Promise<string> {
  const response = await fetch('/api/paintings', { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body })
  if (!response.ok) throw new Error()
  return (await response.json()).file
}

async function make(item: Item, mine: { share: number; stop: () => void }) {
  const photo = await createImageBitmap(item.photo)
  const sheet = document.createElement('canvas')
  sheet.width = photo.width
  sheet.height = photo.height
  const ctx = sheet.getContext('2d')!
  ctx.drawImage(photo, 0, 0)
  const guide = cut(ctx.getImageData(0, 0, photo.width, photo.height), printOf(item)!, item.at)
  const size = printSize(guide.width, guide.height)
  const painting = await new Promise<Blob>((done, fail) => {
    mine.stop = work(
      [{ guide, size, ...item.mix, tinted: true }],
      ({ done: share, painting }) => {
        mine.share = share * 0.9
        onChange()
        if (!painting) return
        sheet.width = size.width
        sheet.height = size.height
        sheet.getContext('2d')?.putImageData(new ImageData(painting, size.width, size.height), 0, 0)
        sheet.toBlob((blob) => (blob ? done(blob) : fail(new Error())), 'image/jpeg', 0.93)
      },
      () => fail(new Error()),
    )
  })
  const [file, preview] = await Promise.all([send(painting), send(item.preview)])
  return { file, preview, on: Date.now() }
}

/** Cuts the part that will be printed out of the photo. */
export function cut(guide: ImageData, print: Print, at: number) {
  const { x, y, width, height } = crop(guide, print.inches[0] / print.inches[1], at)
  const sheet = document.createElement('canvas')
  sheet.width = guide.width
  sheet.height = guide.height
  const ctx = sheet.getContext('2d')!
  ctx.putImageData(guide, 0, 0)
  return ctx.getImageData(x, y, width, height)
}

// ---------- the screen ----------

let edit = (_item: Item) => {}
export const onEdit = (change: typeof edit) => (edit = change)

let pictures: string[] = []

function renderCount() {
  const count = onSale().length
  for (const button of all('.to-basket')) {
    button.hidden = count === 0
    button.querySelector('b')!.textContent = String(count)
    button.setAttribute('aria-label', `Basket, ${count} ${count === 1 ? 'painting' : 'paintings'}`)
  }
  document.body.classList.toggle('has-basket', count > 0)
}

function render() {
  for (const url of pictures) URL.revokeObjectURL(url)
  const shown = onSale()
  if (!shown.length) {
    pictures = []
    dialog.close()
    return
  }
  pictures = shown.map(({ preview }) => URL.createObjectURL(preview))
  $('hangings').replaceChildren(
    ...shown.map((item, i) => {
      const place = hangUp(printOf(item)!, pictures[i], () => edit(item))
      const button = document.createElement('button')
      button.className = 'remove'
      button.setAttribute('aria-label', 'Take this painting out of the basket')
      button.append(icon('remove'))
      button.onclick = () => void remove(item.id)
      place.append(button)
      return place
    }),
  )
  $('total').textContent = pounds(total())
  setBusy(undefined)
}

const total = () => onSale().reduce((sum, item) => sum + printOf(item)!.price, 0)

export async function showBasket() {
  await read()
  if (!onSale().length) return
  if (!dialog.open) dialog.showModal()
  render()
}

for (const button of all('.to-basket')) button.onclick = () => void showBasket()

/** Goes up when the basket is left, so that a payment that was starting is dropped. */
let visit = 0
dialog.onclose = () => {
  visit++
  onChange = () => {}
  setBusy(undefined)
}

function setBusy(message: string | undefined, done = 0) {
  pay.disabled = message !== undefined
  for (const button of all<HTMLButtonElement>('#hangings button, #basket [data-pick]')) button.disabled = pay.disabled
  pay.style.setProperty('--done', String(done))
  pay.querySelector('span')!.textContent = message ?? 'Pay'
}

/** Waits until every painting is ready, and shows how far along they are. */
function ready(wanted: Item[]) {
  return new Promise<void>((done, fail) => {
    onChange = () => {
      if (wanted.some((item) => failed.has(item))) return fail(new Error())
      const sent = wanted.filter(isSent).length
      if (sent === wanted.length) return done()
      setBusy('Finishing your paintings…', (sent + (making?.share ?? 0)) / wanted.length)
    }
    failed.clear()
    prepare()
    onChange()
  }).finally(() => (onChange = () => {}))
}

pay.onclick = async () => {
  const mine = visit
  const sorry = 'The order could not be started. Nothing has been paid. Please try again.'
  const wanted = onSale()
  setBusy('Finishing your paintings…')
  try {
    await ready(wanted)
    if (mine !== visit) return
    setBusy('Taking you to the till…', 1)
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: wanted.map((item) => ({
          print: item.print,
          price: printOf(item)!.price,
          file: item.sent!.file,
          preview: item.sent!.preview,
        })),
      }),
    })
    const answer = (await response.json()) as { url?: string; message?: string }
    if (mine !== visit) return
    if (answer.url) {
      location.href = answer.url
      return
    }
    if (response.status === 409) await loadPrints()
    if (response.status === 410) for (const item of wanted) delete item.sent
    render()
    toast(answer.message ?? sorry)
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
