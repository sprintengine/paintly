# Paintly

Paintly helps painters to see values, which are how light or dark colours are.
Choose a photo on a phone, and it shows:

- the photo in numbered values with a contour around each area, where 1 is the
  lightest
- the layers to paint one at a time, with either the lightest or the darkest first
- the value of any spot that you tap

The photo is processed on the phone and is never uploaded.

The [plan](docs/plan.md) covers what comes next.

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
