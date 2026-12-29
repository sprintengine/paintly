// Sells prints. The paintings are uploaded, Stripe takes the payment, and Prodigi
// prints the paintings and posts them.
import { orderPrints, pricedPrints } from './prodigi'
import { MOST, orderNumber, printOf } from './prints'
import type { Line } from './prints'
import { addressOf, checkout, findSession, isSigned, linesOf } from './stripe'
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
    head(key: string): Promise<object | null>
  }
  UPLOADS: { limit(options: { key: string }): Promise<{ success: boolean }> }
}

const LARGEST = 40_000_000

const isOpen = (env: Env) => !!(env.PRODIGI_KEY && env.STRIPE_KEY && env.STRIPE_WEBHOOK_SECRET)

const isFile = (name: unknown): name is string => typeof name === 'string' && /^[0-9a-f-]{36}\.jpg$/.test(name)

const problem = (status: number, message: string) => Response.json({ message }, { status })

/** The prints on sale. The list is empty until the shop has its keys. */
async function list(env: Env) {
  if (!isOpen(env)) return Response.json([])
  const prints = await pricedPrints(env)
  return Response.json(prints.map(({ id, kind, inches, price }) => ({ id, kind, inches, price })))
}

/** Keeps a painting until it is printed. The app gets back the name that it is kept under. */
async function upload(request: Request, env: Env) {
  if (!isOpen(env)) return problem(503, 'Prints are not on sale yet.')
  const visitor = request.headers.get('CF-Connecting-IP') ?? 'unknown'
  if (!(await env.UPLOADS.limit({ key: visitor })).success) {
    return problem(429, 'That was a lot of paintings at once. Please wait a minute and try again.')
  }
  if (Number(request.headers.get('Content-Length') ?? Infinity) > LARGEST) {
    return problem(413, 'That painting is too large to print.')
  }
  const image = await request.arrayBuffer()
  const [a, b, c] = new Uint8Array(image, 0, Math.min(3, image.byteLength))
  if (image.byteLength > LARGEST || a !== 0xff || b !== 0xd8 || c !== 0xff) {
    return problem(400, 'That painting could not be read.')
  }
  // The name cannot be guessed, and only the customer, Stripe and Prodigi are told it.
  const file = `${crypto.randomUUID()}.jpg`
  await env.PRINTS.put(file, image, { httpMetadata: { contentType: 'image/jpeg' } })
  return Response.json({ file })
}

/** Starts a payment for everything in the basket. */
async function pay(request: Request, env: Env, url: URL) {
  if (!isOpen(env)) return problem(503, 'Prints are not on sale yet.')
  const { items } = (await request.json().catch(() => ({}))) as { items?: Partial<Line>[] }
  if (!Array.isArray(items) || items.length < 1) return problem(400, 'The basket is empty.')
  if (items.length > MOST) return problem(400, `One order can have up to ${MOST} paintings.`)
  const prints = await pricedPrints(env)
  const lines: Line[] = []
  for (const { print, price, file, preview } of items) {
    const sold = prints.find(({ id }) => id === print)
    if (!sold) return problem(400, 'One of those prints is not on sale.')
    if (price !== sold.price) return problem(409, 'A price has just changed. Please check it and try again.')
    if (!isFile(file) || !isFile(preview)) return problem(400, 'One of the paintings could not be read.')
    lines.push({ print: sold.id, price, file, preview })
  }
  const kept = await Promise.all(lines.flatMap(({ file, preview }) => [env.PRINTS.head(file), env.PRINTS.head(preview)]))
  if (kept.includes(null)) return problem(410, 'One of the paintings has to be made again. Please try once more.')
  const session = await checkout(env, lines, orderNumber(), url.origin)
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

  // Another shop on the same Stripe account sends its payments here too.
  const number = session.metadata?.order
  if (!number) return Response.json({})
  const to = addressOf(session)
  if (!to) throw new Error(`There is no address on ${session.id}`)
  await orderPrints(
    env,
    linesOf(session).map(({ print, file }) => ({ print: printOf(print), image: `${url.origin}/api/files/${file}` })),
    { ...to.address, name: to.name },
    session.customer_details?.email,
    number,
    session.id,
  )
  return Response.json({})
}

/** What was bought, for the page that thanks the customer. */
async function receipt(env: Env, id: string) {
  const session = await findSession(env, id)
  const number = session.metadata?.order
  if (!number) return problem(404, 'There is no such order.')
  const to = addressOf(session)
  return Response.json({
    number,
    paid: session.payment_status === 'paid',
    total: session.amount_total,
    to: to && { name: to.name, town: to.address.city },
    items: linesOf(session).map(({ print, price, preview }) => {
      const { kind, inches } = printOf(print)
      return { kind, inches, price, preview }
    }),
  })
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
      if (route === 'POST /api/paintings') return await upload(request, env)
      if (route === 'POST /api/orders') return await pay(request, env, url)
      if (route === 'POST /api/stripe') return await paid(request, env, url)
      const session = url.pathname.match(/^\/api\/orders\/(cs_\w+)$/)
      if (session && request.method === 'GET' && isOpen(env)) {
        return await receipt(env, session[1])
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
