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
    head: async (key) => (files.has(key) ? {} : null),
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
const upload = (body: BodyInit = jpeg) =>
  new Request(`${site}/api/paintings`, { method: 'POST', body, headers: { 'Content-Length': '6' } })
const buy = (items: unknown) =>
  new Request(`${site}/api/orders`, { method: 'POST', body: JSON.stringify({ items }) })
const name = (n: number) => `00000000-0000-4000-8000-00000000000${n}.jpg`
const line = { print: 'canvas-12x16', price: 2900, file: name(1), preview: name(2) }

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
  amount_total: 5800,
  metadata: {
    order: 'P-7K4M2QX',
    item0: `canvas-12x16 2900 ${name(1)} ${name(2)}`,
    item1: `paper-16x24 2900 ${name(3)} ${name(4)}`,
  },
  customer_details: { email: 'dev@example.com' },
  collected_information: { shipping_details: { name: 'A Painter', address } },
}

test('nothing is on sale until the shop has its keys', async () => {
  const closed = env({ STRIPE_WEBHOOK_SECRET: undefined })
  expect(await (await worker.fetch(new Request(`${site}/api/prints`), closed)).json()).toEqual([])
  expect((await worker.fetch(upload(), closed)).status).toBe(503)
  expect((await worker.fetch(buy([line]), closed)).status).toBe(503)
  expect(calls).toHaveLength(0)
})

test('a print costs twice what Prodigi asks, with delivery and tax, in whole pounds', async () => {
  const prints = await (await worker.fetch(new Request(`${site}/api/prints`), env())).json()
  expect(prints).toHaveLength(5)
  expect(prints[0]).toEqual({ id: 'paper-11x14', kind: 'paper', inches: [11, 14], price: 2900 })
})

test('a painting is kept, and only a JPEG is', async () => {
  const { file } = await (await worker.fetch(upload(), env())).json()
  expect(files.has(file)).toBe(true)
  expect((await worker.fetch(upload('<html>'), env())).status).toBe(400)
  expect((await worker.fetch(upload(''), env())).status).toBe(400)
  expect(files.size).toBe(1)
})

test('a basket is paid for at the prices from the server, under one order number', async () => {
  for (const n of [1, 2, 3, 4]) files.set(name(n), jpeg.buffer)
  const items = [line, { print: 'paper-16x24', price: 2900, file: name(3), preview: name(4) }]
  expect(await (await worker.fetch(buy(items), env())).json()).toEqual({ url: 'https://pay.example.com/1' })
  const form = new URLSearchParams(calls.at(-1)!.body)
  expect(form.get('line_items[1][price_data][unit_amount]')).toBe('2900')
  expect(form.get('line_items[1][price_data][product_data][images][0]')).toBe(`${site}/api/files/${name(4)}`)
  expect(form.get('metadata[order]')).toMatch(/^P-[2-9A-Z]{7}$/)
  expect(form.get('metadata[item1]')).toBe(`paper-16x24 2900 ${name(3)} ${name(4)}`)
})

test.each([
  ['nothing', [], 400],
  ['too much', Array(11).fill(line), 400],
  ['an old price', [{ ...line, price: 100 }], 409],
  ['an unknown print', [{ ...line, print: 'poster' }], 400],
  ['a file from elsewhere', [{ ...line, file: '../secret' }], 400],
  ['a painting that is gone', [{ ...line, file: name(9) }], 410],
])('a basket with %s is turned down', async (_, items, status) => {
  files.set(name(1), jpeg.buffer).set(name(2), jpeg.buffer)
  expect((await worker.fetch(buy(items), env())).status).toBe(status)
  expect(calls.some(({ url }) => url.includes('stripe'))).toBe(false)
})

test('a payment orders every print once, for the address that was given', async () => {
  expect((await worker.fetch(await payment(session), env())).status).toBe(200)
  const order = JSON.parse(calls[0].body)
  expect(order).toMatchObject({ idempotencyKey: 'cs_test_1', merchantReference: 'P-7K4M2QX' })
  expect(order.recipient).toMatchObject({ name: 'A Painter', address: { townOrCity: 'Leeds', countryCode: 'GB' } })
  expect(order.items).toHaveLength(2)
  expect(order.items[0]).toMatchObject({ sku: 'GLOBAL-CAN-12X16', attributes: { wrap: 'MirrorWrap' } })
  expect(order.items[1].assets[0].url).toBe(`${site}/api/files/${name(3)}`)
})

test('a customer can see what they ordered, and not the full-size files', async () => {
  vi.stubGlobal('fetch', async () => Response.json(session))
  const text = await (await worker.fetch(new Request(`${site}/api/orders/cs_test_1`), env())).text()
  expect(JSON.parse(text)).toMatchObject({
    number: 'P-7K4M2QX',
    paid: true,
    total: 5800,
    to: { name: 'A Painter', town: 'Leeds' },
    items: [{ kind: 'canvas', inches: [12, 16], price: 2900, preview: name(2) }, { kind: 'paper' }],
  })
  expect(text).not.toContain(name(1))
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
