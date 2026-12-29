export interface Print {
  id: string
  kind: 'paper' | 'canvas'
  /** The short and the long side, in inches. */
  inches: [number, number]
  /** What Prodigi calls it. */
  sku: string
  attributes: Record<string, string>
}

const paper = (short: number, long: number): Print => ({
  id: `paper-${short}x${long}`,
  kind: 'paper',
  inches: [short, long],
  sku: `GLOBAL-FAP-${short}X${long}`,
  attributes: {},
})

// The sides of a canvas mirror the edge of the painting, so nothing is lost from the front.
const canvas = (short: number, long: number): Print => ({
  id: `canvas-${short}x${long}`,
  kind: 'canvas',
  inches: [short, long],
  sku: `GLOBAL-CAN-${short}X${long}`,
  attributes: { wrap: 'MirrorWrap' },
})

export const PRINTS = [paper(11, 14), paper(12, 16), paper(16, 24), canvas(12, 16), canvas(16, 20)]

/** What a print is sold for, as a multiple of what it costs with delivery and tax. */
const MARKUP = 2

/** The price in pence, rounded up to a whole pound. */
export const priceFrom = (cost: number) => Math.ceil((cost * MARKUP) / 100) * 100

/** The most paintings in one order. Stripe has room to remember a little more than this. */
export const MOST = 10

/** One painting in an order, with the names of its full-size file and its small picture. */
export interface Line {
  print: string
  price: number
  file: string
  preview: string
}

export function printOf(id: string): Print {
  const print = PRINTS.find((one) => one.id === id)
  if (!print) throw new Error(`There is no print called ${id}`)
  return print
}

// Letters and digits that are easy to mix up, such as O and 0, are left out.
const LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ'

/** A short number that a customer can read out. It is kept by Stripe and by Prodigi. */
export const orderNumber = () =>
  `P-${[...crypto.getRandomValues(new Uint32Array(7))].map((n) => LETTERS[n % LETTERS.length]).join('')}`
