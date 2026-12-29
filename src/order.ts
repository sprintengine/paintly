// The page that someone sees when they have paid.
import { bought } from './basket'
import { $ } from './page'
import { hangUp, pounds } from './wall'
import type { Print } from './wall'

interface Order {
  number: string
  paid: boolean
  total: number
  to?: { name: string; town?: string }
  items: (Omit<Print, 'id'> & { preview: string })[]
}

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

async function find(session: string): Promise<Order> {
  const response = await fetch(`/api/orders/${encodeURIComponent(session)}`)
  if (!response.ok) throw new Error()
  return response.json()
}

function show({ number, paid, total, to, items }: Order) {
  $('thanks').textContent = paid ? 'Thank you' : 'Your payment is being checked'
  $('order-number').textContent = `Order ${number}`
  $('order-total').textContent = pounds(total)
  const who = to ? ` to ${[to.name, to.town].filter(Boolean).join(' in ')}` : ''
  const what = items.length === 1 ? 'Your painting' : 'Your paintings'
  $('order-next').textContent = paid
    ? `${what} will be printed and posted${who}. Keep your order number in case you have a question.`
    : `${what} will be printed as soon as your payment arrives. You can come back to this page to check.`
  $('order-hangings').replaceChildren(...items.map((item) => hangUp(item, `/api/files/${item.preview}`)))
  $('order-details').hidden = false
}

export async function showOrder(session: string) {
  try {
    let order = await find(session)
    show(order)
    void bought(order.items.map(({ preview }) => preview))
    // Some ways to pay take a moment to settle.
    for (let i = 0; i < 20 && !order.paid; i++) {
      await wait(3000)
      order = await find(session)
      if (order.paid) show(order)
    }
  } catch {
    if (!$('order-details').hidden) return
    $('thanks').textContent = 'Your order could not be shown'
    $('order-next').textContent = 'If you have paid, your order is safe. Please check your connection and open this page again.'
  }
}
