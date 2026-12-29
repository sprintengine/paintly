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
  // It is shown afresh each time, so that it is always in front of an open dialog.
  box.hidePopover()
  box.showPopover()
  clearTimeout(hiding)
  hiding = setTimeout(() => box.hidePopover(), link ? 12_000 : 5_000)
}
