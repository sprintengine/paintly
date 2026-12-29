import type { Env } from './index'
import { MOST, printOf } from './prints'
import type { Line } from './prints'
import type { Address } from './prodigi'

export interface Session {
  id: string
  url?: string
  payment_status: string
  amount_total?: number
  metadata?: Record<string, string>
  customer_details?: { email?: string }
  collected_information?: { shipping_details?: { name: string; address: Omit<Address, 'name'> } }
  shipping_details?: { name: string; address: Omit<Address, 'name'> }
}

async function call(env: Env, path: string, form?: Record<string, string>): Promise<Session> {
  const response = await fetch(`${env.STRIPE_URL ?? 'https://api.stripe.com'}/v1/${path}`, {
    method: form ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${env.STRIPE_KEY}` },
    body: form && new URLSearchParams(form),
  })
  const text = await response.text()
  if (!response.ok) throw new Error(`Stripe ${path} answered ${response.status}: ${text.slice(0, 500)}`)
  return JSON.parse(text)
}

/** Stripe remembers what is in the order, so there is no database. */
const pack = ({ print, price, file, preview }: Line) => [print, price, file, preview].join(' ')

export const linesOf = ({ metadata = {} }: Session): Line[] =>
  Array.from({ length: MOST }, (_, i) => metadata[`item${i}`])
    .filter((line) => line !== undefined)
    .map((line) => {
      const [print, price, file, preview] = line.split(' ')
      return { print, price: Number(price), file, preview }
    })

export const addressOf = (session: Session) =>
  session.collected_information?.shipping_details ?? session.shipping_details

export function checkout(env: Env, lines: Line[], number: string, site: string) {
  const form: Record<string, string> = {
    mode: 'payment',
    'shipping_address_collection[allowed_countries][0]': 'GB',
    success_url: `${site}/?ordered={CHECKOUT_SESSION_ID}`,
    cancel_url: `${site}/?basket`,
    client_reference_id: number,
    'metadata[order]': number,
    'payment_intent_data[description]': `Paintly order ${number}`,
    'payment_intent_data[metadata][order]': number,
    // The price stays the one that the basket showed, wherever the customer is.
    'adaptive_pricing[enabled]': 'false',
    'branding_settings[display_name]': 'Paintly',
    'branding_settings[icon][type]': 'url',
    'branding_settings[icon][url]': `${site}/icon-512.png`,
    'branding_settings[background_color]': '#fdf9f5',
    'branding_settings[button_color]': '#be3854',
    'branding_settings[border_style]': 'rounded',
  }
  lines.forEach((line, i) => {
    const { kind, inches } = printOf(line.print)
    const size = inches.map((side) => Math.round(side * 2.54)).join(' × ')
    const item = `line_items[${i}]`
    form[`${item}[quantity]`] = '1'
    form[`${item}[price_data][currency]`] = 'gbp'
    form[`${item}[price_data][unit_amount]`] = String(line.price)
    form[`${item}[price_data][product_data][name]`] = `Your painting on ${kind}, ${size} cm`
    form[`${item}[price_data][product_data][images][0]`] = `${site}/api/files/${line.preview}`
    form[`metadata[item${i}]`] = pack(line)
  })
  return call(env, 'checkout/sessions', form)
}

export const findSession = (env: Env, id: string) =>
  call(env, `checkout/sessions/${encodeURIComponent(id)}`)

/** Whether a message really came from Stripe, and was sent in the last five minutes. */
export async function isSigned(body: string, header: string, secret: string, now = Date.now()) {
  const parts = header.split(',').map((part) => part.split('='))
  const time = parts.find(([key]) => key === 't')?.[1]
  if (!time || Math.abs(now / 1000 - Number(time)) > 300) return false
  const text = new TextEncoder()
  const key = await crypto.subtle.importKey(
    'raw',
    text.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  )
  for (const [name, hex] of parts) {
    if (name !== 'v1' || !/^[0-9a-f]{64}$/.test(hex)) continue
    const signature = Uint8Array.from(hex.match(/../g)!, (byte) => parseInt(byte, 16))
    if (await crypto.subtle.verify('HMAC', key, signature, text.encode(`${time}.${body}`))) return true
  }
  return false
}
