export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

export const all = <T extends HTMLElement>(selector: string) => [
  ...document.querySelectorAll<T>(selector),
]

/** Marks the one button in a group that is chosen. */
export function choose(buttons: HTMLElement[], chosen: (button: HTMLElement) => boolean) {
  for (const button of buttons) button.setAttribute('aria-pressed', String(chosen(button)))
}

let hiding: number | undefined

/** Shows a short message, with a link if there is something to do next. */
export function toast(message: string, link?: { text: string; href: string }) {
  const box = $('toast')
  box.replaceChildren(message)
  if (link) {
    const a = document.createElement('a')
    a.href = link.href
    a.target = '_blank'
    a.rel = 'noreferrer'
    a.textContent = link.text
    box.append(a)
  }
  // Everything outside an open dialog is out of reach, so the message goes inside it.
  box.hidePopover()
  ;(document.querySelector('dialog[open]') ?? document.body).append(box)
  box.showPopover()
  clearTimeout(hiding)
  hiding = setTimeout(() => box.hidePopover(), link ? 12_000 : 5_000)
}
