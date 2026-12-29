import '@fontsource-variable/figtree'
import { onEdit, openShop, showBasket } from './basket'
import type { Item } from './basket'
import { play, shownSample, stop } from './home'
import { placeIcons } from './icons'
import { showOrder } from './order'
import { $, all, toast } from './page'
import { change } from './shop'
import { closePhoto, openPhoto } from './studio'
import type { Mix } from './studio'

placeIcons()

/** Moves between the screens. Where the browser can, the picture glides from one to the other. */
function go(change: () => void) {
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.startViewTransition(change)
  } else change()
}

const isOrdering = () => $<HTMLDialogElement>('shop').open || $<HTMLButtonElement>('pay').disabled

async function open(source: Blob | string, start?: Mix, item?: Item) {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source)
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    toast('That picture could not be opened. Please try another one.')
    return
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url)
  }
  // The painting that is being ordered must stay the one that is on the easel.
  if (isOrdering()) return
  $<HTMLDialogElement>('basket').close()
  stop()
  go(() => {
    $('home').hidden = $('order-page').hidden = true
    $('studio').hidden = false
    openPhoto(image, start)
    change(item)
  })
}

for (const button of all('[data-pick]')) {
  button.onclick = () => $(button.dataset.pick!).click()
}

for (const id of ['library', 'camera']) {
  const input = $<HTMLInputElement>(id)
  input.onchange = () => {
    const file = input.files?.[0]
    // Clearing the input lets the same photo be chosen again.
    if (file) void open(file).finally(() => (input.value = ''))
  }
}

$('sample').onclick = () => {
  const sample = shownSample()
  void open(sample.photo, sample)
}

$('to-home').onclick = () => {
  closePhoto()
  go(() => {
    $('studio').hidden = true
    $('home').hidden = false
  })
  void play()
}

// A photo can also be dropped on the page, or pasted.
const pictureIn = (data: DataTransfer | null) =>
  [...(data?.files ?? [])].find((file) => file.type.startsWith('image/'))
addEventListener('dragover', (event) => {
  event.preventDefault()
  if (!isOrdering()) document.body.classList.add('dropping')
})
addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dropping')
})
addEventListener('drop', (event) => {
  event.preventDefault()
  document.body.classList.remove('dropping')
  const file = pictureIn(event.dataTransfer)
  if (file) void open(file)
})
addEventListener('paste', (event) => {
  const file = pictureIn(event.clipboardData)
  if (file) void open(file)
})

onEdit((item) => void open(item.photo, item.mix, item))

const query = new URLSearchParams(location.search)
const session = query.get('ordered')
const ready = openShop()
if (session) {
  $('home').hidden = true
  $('order-page').hidden = false
  void showOrder(session)
} else {
  void play()
  // Someone who did not pay after all comes back to their basket.
  if (query.has('basket')) {
    history.replaceState(null, '', location.pathname)
    void ready.then(showBasket)
  }
}
