// The prints that are on sale, and how paintings are hung on a wall.
import { $ } from './page'

export interface Print {
  id: string
  kind: 'paper' | 'canvas'
  /** The short and the long side. */
  inches: [number, number]
  price: number
}

export let prints: Print[] = []

export async function loadPrints() {
  try {
    const response = await fetch('/api/prints')
    if (response.ok) prints = await response.json()
  } catch {
    // Without a connection there is nothing to order, and painting still works.
  }
  $('to-shop').hidden = prints.length === 0
}

export const pounds = (pence: number) =>
  (pence / 100).toLocaleString('en-GB', {
    style: 'currency',
    currency: 'GBP',
    minimumFractionDigits: pence % 100 ? 2 : 0,
  })

export const sizeOf = ({ inches }: Pick<Print, 'inches'>) =>
  inches.map((side) => Math.round(side * 2.54)).join(' × ') + ' cm'

export const nameOf = (print: Pick<Print, 'inches' | 'kind'>) =>
  `${print.kind === 'canvas' ? 'Canvas' : 'Paper'}, ${sizeOf(print)}`

/** The longest side of any print, in inches. */
const LONGEST = 24

/** How large a print looks. The difference is softened, or the small sizes would be hard to see. */
export const scaleOf = ({ inches }: Pick<Print, 'inches'>, longest = LONGEST) => (inches[1] / longest) ** 0.6

/** A painting on the wall, with what it is and what it costs below it. */
export function hangUp(print: Omit<Print, 'id'>, picture: string, onOpen?: () => void) {
  const place = document.createElement('div')
  place.className = 'hanging'
  const hook = document.createElement(onOpen ? 'button' : 'div')
  hook.className = 'hook'
  const image = document.createElement('img')
  image.className = `hung ${print.kind}`
  image.style.setProperty('--scale', String(scaleOf(print)))
  image.alt = ''
  image.src = picture
  const price = document.createElement('span')
  price.textContent = pounds(print.price)
  const words = document.createElement('p')
  words.append(nameOf(print), price)
  hook.append(image, words)
  if (onOpen) {
    hook.title = 'Change this painting'
    hook.onclick = onOpen
  }
  place.append(hook)
  return place
}
