import '@fontsource-variable/figtree'
import { play, shownSample, stop } from './home'
import { placeIcons } from './icons'
import { $, all, toast } from './page'
import { comeBack } from './shop'
import { closePhoto, openPhoto } from './studio'

placeIcons()

/** Moves between the screens. Where the browser can, the picture glides from one to the other. */
function go(change: () => void) {
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.startViewTransition(change)
  } else change()
}

async function open(source: Blob | string, start?: Parameters<typeof openPhoto>[1]) {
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
  if ($<HTMLDialogElement>('shop').open) return
  stop()
  go(() => {
    $('home').hidden = true
    $('studio').hidden = false
    openPhoto(image, start)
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
  if (!$<HTMLDialogElement>('shop').open) document.body.classList.add('dropping')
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

void comeBack().then((left) => (left ? open(left.photo, left.mix) : play()))
