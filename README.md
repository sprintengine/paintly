# Paintly

Paintly turns a photo into a painting, in oil, thick oil, palette knife or
watercolour. The painting can be saved at A3 size, ready to print.

It also helps painters to see values, which are how light or dark colours are.
From the same photo, it shows:

- the photo in numbered values with a contour around each area, where 1 is the
  lightest
- the layers to paint one at a time, with either the lightest or the darkest first
- the value of any spot that you tap

The [plan](docs/plan.md) covers what comes next.

## Printing a painting

"Save for printing" paints the picture again at 300 dots per inch for A3 paper,
and saves it as a JPEG. To get it printed and posted, upload that file to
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
is a drop of paint. The name is drawn from Figtree Black, which has the SIL Open
Font License. The colours stay on the logo, the icon and the start screen, so
that the screens for painting are neutral.
