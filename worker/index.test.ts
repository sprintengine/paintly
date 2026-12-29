import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import worker from './index'
import type { Env } from './index'
import { forgetPrices } from './prodigi'

const SECRET = 'whsec_test'
const files = new Map<string, ArrayBuffer>()
let calls: { url: string; body: string; headers: Headers }[] = []
let outcome = 'Created'

const env = (more: Partial<Env> = {}): Env => ({
  PRODIGI_KEY: 'p',
  STRIPE_KEY: 'sk_test_1',
  STRIPE_WEBHOOK_SECRET: SECRET,
  PRINTS: {
    put: async (key, value) => files.set(key, value),
    get: async (key) =>
      files.has(key) ? { body: new Blob([files.get(key)!]).stream(), size: files.get(key)!.byteLength } : null,
  },
  UPLOADS: { limit: async () => ({ success: true }) },
  ...more,
})

beforeEach(() => {
  calls = []
  files.clear()
  outcome = 'Created'
  forgetPrices()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, body: String(init.body ?? ''), headers: new Headers(init.headers) })
    if (url.endsWith('/quotes')) {
      const cost = (amount: string) => ({ amount, currency: 'GBP' })
      return Response.json({ quotes: [{ costSummary: { items: cost('8.10'), shipping: cost('3.95'), totalTax: cost('2.41') } }] })
    }
    if (url.endsWith('/orders')) return Response.json({ outcome, order: { id: 'ord_1' } })
    return Response.json({ id: 'cs_test_1', url: 'https://pay.example.com/1', payment_status: 'paid' })
  })
})
afterEach(() => vi.unstubAllGlobals())

const site = 'https://paintly.example.com'
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])
const upload = (query: string, body: BodyInit = jpeg) =>
  new Request(`${site}/api/orders?${query}`, { method: 'POST', body, headers: { 'Content-Length': '6' } })

async function payment(session: object, secret = SECRET, age = 0) {
  const body = JSON.stringify({ type: 'checkout.session.completed', data: { object: session } })
  const time = Math.floor(Date.now() / 1000) - age
  const bytes = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', bytes.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, bytes.encode(`${time}.${body}`)))
  const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('')
  return new Request(`${site}/api/stripe`, { method: 'POST', body, headers: { 'Stripe-Signature': `t=${time},v1=${hex}` } })
}

const address = { line1: '1 High Street', line2: null, city: 'Leeds', state: '', postal_code: 'LS1 1AA', country: 'GB' }
const session = {
  id: 'cs_test_1',
  payment_status: 'paid',
  metadata: { print: 'canvas-12x16', file: 'a.jpg' },
  customer_details: { email: 'dev@example.com' },
  collected_information: { shipping_details: { name: 'A Painter', address } },
}

test('nothing is on sale until the shop has its keys', async () => {
  const closed = env({ STRIPE_WEBHOOK_SECRET: undefined })
  expect(await (await worker.fetch(new Request(`${site}/api/prints`), closed)).json()).toEqual([])
  expect((await worker.fetch(upload('print=paper-12x16&price=2900'), closed)).status).toBe(503)
  expect(calls).toHaveLength(0)
})

test('a print costs twice what Prodigi asks, with delivery and tax, in whole pounds', async () => {
  const prints = await (await worker.fetch(new Request(`${site}/api/prints`), env())).json()
  expect(prints).toHaveLength(5)
  expect(prints[0]).toEqual({ id: 'paper-11x14', kind: 'paper', inches: [11, 14], price: 2900 })
})

test('an order keeps the painting and charges the price from the server', async () => {
  const response = await worker.fetch(upload('print=canvas-12x16&price=2900'), env())
  expect(await response.json()).toEqual({ url: 'https://pay.example.com/1' })
  const form = new URLSearchParams(calls.at(-1)!.body)
  expect(form.get('line_items[0][price_data][unit_amount]')).toBe('2900')
  expect(files.has(form.get('metadata[file]')!)).toBe(true)
})

test.each([
  ['print=canvas-12x16&price=100', 409],
  ['print=poster&price=2900', 400],
])('an order for %s is turned down', async (query, status) => {
  expect((await worker.fetch(upload(query), env())).status).toBe(status)
  expect(files.size).toBe(0)
})

test('only a JPEG is kept', async () => {
  expect((await worker.fetch(upload('print=paper-12x16&price=2900', '<html>'), env())).status).toBe(400)
  expect((await worker.fetch(upload('print=paper-12x16&price=2900', ''), env())).status).toBe(400)
  expect(files.size).toBe(0)
})

test('a payment orders the print once, for the address that was given', async () => {
  expect((await worker.fetch(await payment(session), env())).status).toBe(200)
  const order = JSON.parse(calls[0].body)
  expect(order.idempotencyKey).toBe('cs_test_1')
  expect(order.recipient).toMatchObject({ name: 'A Painter', address: { townOrCity: 'Leeds', countryCode: 'GB' } })
  expect(order.items[0]).toMatchObject({ sku: 'GLOBAL-CAN-12X16', attributes: { wrap: 'MirrorWrap' } })
  expect(order.items[0].assets[0].url).toBe(`${site}/api/files/a.jpg`)
})

test('a payment that is forged, old or not settled orders nothing', async () => {
  expect((await worker.fetch(await payment(session, 'whsec_wrong'), env())).status).toBe(400)
  expect((await worker.fetch(await payment(session, SECRET, 900), env())).status).toBe(400)
  expect((await worker.fetch(await payment({ ...session, payment_status: 'unpaid' }), env())).status).toBe(200)
  expect(calls).toHaveLength(0)
})

test('Stripe is told to try again when Prodigi does not take the order', async () => {
  outcome = 'ValidationFailed'
  expect((await worker.fetch(await payment(session), env())).status).toBe(502)
})

test('pretend payments go to the sandbox, and real ones do not', async () => {
  await worker.fetch(await payment(session), env())
  await worker.fetch(await payment(session), env({ STRIPE_KEY: 'sk_live_1' }))
  expect(calls.map(({ url }) => new URL(url).host)).toEqual(['api.sandbox.prodigi.com', 'api.prodigi.com'])
})
