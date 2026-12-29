import type { Env } from './index'
import { priceFrom, PRINTS } from './prints'
import type { Print } from './prints'

interface Cost {
  amount: string
  currency: string
}

export interface Address {
  name: string
  line1: string
  line2?: string | null
  city?: string | null
  state?: string | null
  postal_code: string
  country: string
}

/**
 * Pretend payments can only ever reach Prodigi's sandbox. Otherwise a test card
 * would buy a real print.
 */
const isLive = (env: Env) => /^(sk|rk)_live_/.test(env.STRIPE_KEY ?? '')

async function call(env: Env, path: string, body: unknown) {
  const base = env.PRODIGI_URL ?? `https://api.${isLive(env) ? '' : 'sandbox.'}prodigi.com/v4.0`
  const response = await fetch(`${base}/${path}`, {
    method: 'POST',
    headers: { 'X-API-Key': env.PRODIGI_KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`Prodigi ${path} answered ${response.status}: ${text.slice(0, 500)}`)
  return JSON.parse(text)
}

const pence = (cost: Cost | undefined) => {
  if (!cost) return 0
  const amount = Math.round(Number(cost.amount) * 100)
  if (cost.currency !== 'GBP' || !Number.isFinite(amount)) throw new Error('Prodigi gave a price that is not in pounds')
  return amount
}

async function price(env: Env, print: Print): Promise<number> {
  const { quotes } = await call(env, 'quotes', {
    shippingMethod: 'Budget',
    destinationCountryCode: 'GB',
    currencyCode: 'GBP',
    items: [{ sku: print.sku, copies: 1, attributes: print.attributes, assets: [{ printArea: 'default' }] }],
  })
  const { items, shipping, totalTax, totalCost } = quotes[0].costSummary
  const cost = totalCost ? pence(totalCost) : pence(items) + pence(shipping) + pence(totalTax)
  if (cost <= 0) throw new Error(`Prodigi gave no price for ${print.sku}`)
  return priceFrom(cost)
}

export type Priced = Print & { price: number }

const HOUR = 3_600_000
let known: { prices: Promise<Priced[]>; until: number } | undefined

/** Every print with its price. Prodigi is asked at most once an hour. */
export function pricedPrints(env: Env): Promise<Priced[]> {
  if (!known || known.until < Date.now()) {
    const prices = Promise.all(PRINTS.map(async (print) => ({ ...print, price: await price(env, print) })))
    known = { prices, until: Date.now() + HOUR }
    prices.catch(() => (known = undefined))
  }
  return known.prices
}

export const forgetPrices = () => void (known = undefined)

/** Orders the prints. The payment makes sure that they are only ever printed once. */
export async function orderPrints(
  env: Env,
  prints: { print: Print; image: string }[],
  to: Address,
  email: string | undefined,
  number: string,
  payment: string,
) {
  const { outcome, order } = await call(env, 'orders', {
    merchantReference: number,
    idempotencyKey: payment,
    shippingMethod: 'Budget',
    recipient: {
      name: to.name,
      email,
      address: {
        line1: to.line1,
        line2: to.line2 || undefined,
        postalOrZipCode: to.postal_code,
        countryCode: to.country,
        townOrCity: to.city || to.state || '-',
        stateOrCounty: to.state || undefined,
      },
    },
    items: prints.map(({ print, image }) => ({
      sku: print.sku,
      copies: 1,
      sizing: 'fillPrintArea',
      attributes: print.attributes,
      assets: [{ printArea: 'default', url: image }],
    })),
  })
  const result = String(outcome).toLowerCase()
  if (!['created', 'createdwithissues', 'onhold', 'alreadyexists'].includes(result)) {
    throw new Error(`Prodigi did not take the order: ${outcome}`)
  }
  // Prodigi has the order, but a person has to look at it.
  if (result === 'createdwithissues' || result === 'onhold') {
    console.error(`Prodigi order ${order?.id} needs attention: ${outcome}`)
  }
}
