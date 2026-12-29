# Paintly

Paintly turns a photo into a painting, in oil, thick oil, palette knife or
watercolour. Sliders change the brush size, the messiness, the texture and the
colours, and a style can be kept to use again. The painting can be saved at A3
size, ready to print.

It also helps painters to see values, which are how light or dark colours are.
From the same photo, it shows:

- the photo in numbered values with a contour around each area, where 1 is the
  lightest
- the layers to paint one at a time, with either the lightest or the darkest first
- the value of any spot that you tap

The [plan](docs/plan.md) covers what comes next.

## Selling prints

"Print" puts the painting in a basket, on canvas or paper. The basket stays on the
device. The app paints each print at full size and uploads it in the background.
Stripe takes one payment for the whole basket, and Prodigi prints the paintings and
posts them. The customer then sees what they bought and an order number.

The worker in `worker/` does this, and it has no database. Stripe remembers what is
in the order, and the paintings wait in a Cloudflare R2 bucket. The order number is
on the payment in Stripe and on the order in Prodigi, so it can be looked up in both.

A print costs twice what Prodigi charges with delivery and tax, rounded up to a
whole pound. The markup and the list of prints are in `worker/prints.ts`.

The button only appears when the worker has its three keys. To set up the test
shop, where the money and the prints are pretend:

```sh
npx wrangler r2 bucket create paintly-prints-test
npx wrangler r2 bucket lifecycle add paintly-prints-test expire --expire-days 60
npx wrangler secret put PRODIGI_KEY --env test
npx wrangler secret put STRIPE_KEY --env test
npx wrangler secret put STRIPE_WEBHOOK_SECRET --env test
npm run deploy:test
```

In Stripe, send `checkout.session.completed` and
`checkout.session.async_payment_succeeded` to `/api/stripe`. The real shop is the
same without `-test` and `--env test`, and needs the `paintly-prints` bucket
before `npm run deploy` works. A test key for Stripe always goes with the sandbox
of Prodigi, so that a test card cannot buy a real print.

## Printing a painting yourself

"Save" then "To print" paints the picture again at about 300 dots per inch for A3
paper, and saves it as a JPEG. To get it printed and posted, upload that file to
[Prodigi's order form](https://www.prodigi.com/manual-order-form/).

## Running it

```sh
npm install
npm run dev
npm test
```

`npm run deploy` publishes the app to Cloudflare, and needs a Cloudflare sign-in.

## The brand

The letters of the name step from a light value to a dark one, and the full stop
is a drop of paint. The name is drawn from Figtree Black, and the app is set in
Figtree, which has the SIL Open Font License. The main button takes its colours
from the middle of the name. The icons are from Lucide, which has the ISC License.

The space around the picture is almost neutral, and it is plain gray in "Paint it
yourself", because colour around a picture changes how light or dark it looks.
