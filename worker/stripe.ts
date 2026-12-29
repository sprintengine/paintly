import type { Env } from './index'
import type { Address } from './prodigi'

export interface Session {
  id: string
  url?: string
  payment_status: string
  metadata?: { print?: string; file?: string }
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

export const checkout = (
  env: Env,
  order: { name: string; price: number; print: string; file: string; site: string },
) =>
  call(env, 'checkout/sessions', {
    mode: 'payment',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': 'gbp',
    'line_items[0][price_data][unit_amount]': String(order.price),
    'line_items[0][price_data][product_data][name]': order.name,
    'shipping_address_collection[allowed_countries][0]': 'GB',
    success_url: `${order.site}/?ordered={CHECKOUT_SESSION_ID}`,
    cancel_url: `${order.site}/?order=cancelled`,
    'metadata[print]': order.print,
    'metadata[file]': order.file,
  })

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
