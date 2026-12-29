// Sells prints. A painting is uploaded, Stripe takes the payment, and Prodigi
// prints the painting and posts it.
import { orderPrint, pricedPrints } from './prodigi'
import { PRINTS } from './prints'
import { checkout, findSession, isSigned } from './stripe'
import type { Session } from './stripe'

export interface Env {
  PRODIGI_KEY?: string
  STRIPE_KEY?: string
  STRIPE_WEBHOOK_SECRET?: string
  /** These are only set when the app is tried out against stand-ins. */
  PRODIGI_URL?: string
  STRIPE_URL?: string
  PRINTS: {
    put(key: string, value: ArrayBuffer, options: object): Promise<unknown>
    get(key: string): Promise<{ body: ReadableStream; size: number } | null>
  }
  UPLOADS: { limit(options: { key: string }): Promise<{ success: boolean }> }
}

const LARGEST = 40_000_000

const isOpen = (env: Env) => !!(env.PRODIGI_KEY && env.STRIPE_KEY && env.STRIPE_WEBHOOK_SECRET)

const problem = (status: number, message: string) => Response.json({ message }, { status })

/** The prints on sale. The list is empty until the shop has its keys. */
async function list(env: Env) {
  if (!isOpen(env)) return Response.json([])
  const prints = await pricedPrints(env)
  return Response.json(prints.map(({ id, kind, inches, price }) => ({ id, kind, inches, price })))
}

async function order(request: Request, env: Env, url: URL) {
  if (!isOpen(env)) return problem(503, 'Prints are not on sale yet.')
  const visitor = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  if (!(await env.UPLOADS.limit({ key: visitor })).success) {
    return problem(429, 'That was a lot of orders at once. Please wait a minute and try again.')
  }
  const print = (await pricedPrints(env)).find(({ id }) => id === url.searchParams.get('print'))
  if (!print) return problem(400, 'That print is not on sale.')
  if (url.searchParams.get('price') !== String(print.price)) {
    return problem(409, 'The price has just changed. Please check it and try again.')
  }
  if (Number(request.headers.get('Content-Length') ?? Infinity) > LARGEST) {
    return problem(413, 'That painting is too large to print.')
  }
  const image = await request.arrayBuffer()
  const [a, b, c] = new Uint8Array(image, 0, Math.min(3, image.byteLength))
  if (image.byteLength > LARGEST || a !== 0xff || b !== 0xd8 || c !== 0xff) {
    return problem(400, 'That painting could not be read.')
  }

  // The name cannot be guessed, and only Stripe and Prodigi are told it.
  const file = `${crypto.randomUUID()}.jpg`
  await env.PRINTS.put(file, image, { httpMetadata: { contentType: 'image/jpeg' } })
  const [short, long] = print.inches.map((side) => Math.round(side * 2.54))
  const session = await checkout(env, {
    name: `Your painting on ${print.kind}, ${short} × ${long} cm, delivered`,
    price: print.price,
    print: print.id,
    file,
    site: url.origin,
  })
  return Response.json({ url: session.url })
}

async function paid(request: Request, env: Env, url: URL) {
  if (!isOpen(env)) return problem(503, 'Prints are not on sale yet.')
  const body = await request.text()
  const signature = request.headers.get('Stripe-Signature') ?? ''
  if (!(await isSigned(body, signature, env.STRIPE_WEBHOOK_SECRET!))) return problem(400, 'Not signed.')
  const event = JSON.parse(body) as { type: string; data: { object: Session } }
  const settled = ['checkout.session.completed', 'checkout.session.async_payment_succeeded']
  const session = event.data.object
  if (!settled.includes(event.type) || session.payment_status !== 'paid') return Response.json({})

  const print = PRINTS.find(({ id }) => id === session.metadata?.print)
  // Another shop on the same Stripe account sends its payments here too.
  if (!print || !session.metadata?.file) return Response.json({})
  const to = session.collected_information?.shipping_details ?? session.shipping_details
  if (!to) throw new Error(`There is no address on ${session.id}`)
  await orderPrint(
    env,
    print,
    `${url.origin}/api/files/${session.metadata.file}`,
    { ...to.address, name: to.name },
    session.customer_details?.email,
    session.id,
  )
  return Response.json({})
}

async function file(env: Env, name: string) {
  const found = await env.PRINTS.get(name)
  if (!found) return problem(404, 'There is no such painting.')
  return new Response(found.body, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(found.size),
      'Cache-Control': 'private, no-store',
      'X-Robots-Tag': 'noindex',
    },
  })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const route = `${request.method} ${url.pathname}`
    try {
      if (route === 'GET /api/prints') return await list(env)
      if (route === 'POST /api/orders') return await order(request, env, url)
      if (route === 'POST /api/stripe') return await paid(request, env, url)
      const session = url.pathname.match(/^\/api\/orders\/(cs_\w+)$/)
      if (session && request.method === 'GET' && isOpen(env)) {
        return Response.json({ paid: (await findSession(env, session[1])).payment_status === 'paid' })
      }
      const name = url.pathname.match(/^\/api\/files\/([0-9a-f-]{36}\.jpg)$/)
      if (name && ['GET', 'HEAD'].includes(request.method)) return await file(env, name[1])
      return problem(404, 'There is nothing here.')
    } catch (error) {
      // Stripe sends a payment again when it gets an error, so the order is tried again.
      console.error(error)
      return problem(502, 'Something went wrong with the order. Please try again.')
    }
  },
}
