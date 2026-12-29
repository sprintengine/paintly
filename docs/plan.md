# Plan for Paintly

Status: stage 1 and the paintings are built. Stage 2 is next.

## What it is for

In painting, the "value" of a colour is how light or dark it is. Values are hard
to judge by eye, because the colour itself is distracting. Paintly runs on a
phone. It shows the values in a scene, turns a photo into layers to paint, and
helps the painter to mix paint to the right value.

## How we would build it

Paintly would be a web app that opens in the phone's browser. There is no app
store and no server. It would be written in TypeScript, built with Vite, and use
the browser's canvas to process images. It needs no AI.

A native app would have more control over the camera, such as locking the
exposure. We would only move to one if stage 2 shows that the web app cannot
measure paint well enough.

## Stage 1: a photo becomes a painting plan

The painter takes a photo or chooses one. They can then:

- see it in grayscale, grouped into 5 values, with a contour around each area
  and a number on it
- change how many values there are, from 3 to 9
- tap anywhere to see the value at that point
- step through the layers in painting order
- switch between the original photo and the values

How the image is processed:

1. Shrink the photo to a workable size and convert each pixel to perceived
   lightness (CIE L*). A plain average of red, green and blue would be wrong,
   because yellow looks much lighter than blue.
2. Smooth away texture while keeping the edges.
3. Group the lightness into the chosen number of values.
4. Merge tiny areas into their neighbours, so that the result can be painted.
5. Trace the contours, and put each number at the roomiest point of its area.

The order of the layers depends on the paint:

- **Lightest first**, for watercolour. Each layer covers its own value and
  everything darker, because later washes go on top. The lightest value can be
  left as bare paper.
- **Darkest first**, which is common for oil and acrylic. Each layer covers only
  its own areas.

Stage 1 is done when a painter can go from a photo to a finished painting using
only the layers on the screen.

## Stage 2: match mixed paint to a value

The painter puts a dab of paint beside a piece of white paper, in the same light,
and points the camera at both. They tap the paper and then the paint. The app
shows the value of the paint, and says whether it needs to be lighter or darker
to match the layer that they chose.

The white paper is needed because phone cameras change their brightness
automatically. Without it, the same paint can give a different number each time.
The paint and the paper must be in the same picture.

Limits that the app cannot remove:

- Shadows and the shine on wet paint change the reading.
- Many paints change value as they dry, so a dry test dab is more reliable.
- Phones process their pictures, so the result is a guide and not a measurement.
- No paint is as bright as a light source. The values in a photo must be fitted
  to the range between white paper and the darkest paint before they are compared.

We test this first with a small experiment: photograph the same printed gray
patches in several kinds of light. The stage goes ahead if each patch stays
within one step on a 10-step scale. If it does not, we try adding a gray card as
a second reference, and then consider a native app.

## Stage 3: live camera

The grayscale values appear over the live camera picture. The painter can freeze
the picture to get the contours and the layers from stage 1.

This comes last because contours flicker when the hand moves, and a still picture
is easier to paint from. The live view may show the values without contours if
the contours are not steady enough.

## Paintings and prints

The app also paints the photo itself, in oil, thick oil, palette knife or
watercolour. It lays down brush strokes that follow the shapes in the photo, from
the widest brush to the finest. It uses no AI, so a painting costs nothing to make.

People can make a style of their own. Sliders change the strokes and the colours,
and a style can be kept on the device and used on another photo.

The painting is free, and it can be saved at A3 size and printed anywhere. A print
on canvas or paper can also be ordered in the app. Prints go in a basket, where each
one can still be changed. Stripe takes one payment, Prodigi prints everything and
posts it in the UK, and the customer sees what they bought and an order number. This
works with pretend payments, and the real shop is not open yet.

Before real orders are taken, a print has to be ordered and looked at, the prices
have to be agreed, and the site needs its own address, contact details and terms.

## Testing

- Automated tests use generated images whose values are known.
- Each stage is tried on a real phone, and then by a painter on a real painting.

## Left out for now

Accounts, saving to the cloud, sharing, and recipes for mixing particular paints.

## Pushback on the original idea

| Original idea | Concern | Proposal |
| --- | --- | --- |
| Start from the live camera | Contours flicker, and a still is easier to paint from | Photos first, live last |
| Match paint with the camera | Automatic brightness makes readings drift | Use white paper as a reference |
| Paint the lightest layer first | This depends on the paint | Offer both orders |

## Decided

- **Watercolour comes first, and the app should work for every paint.** The
  layers start in the lightest-first order. The concern was that this order does
  not suit oil and acrylic, so the painter can switch to darkest first.
- **1 is the lightest value.** The concern was that some painters count the other
  way. We start with this and change it if it feels wrong in use.
- **It is a web app, and photos come first.** The concern was that a browser has
  less control over the camera, which could make paint matching less accurate.
  The experiment in stage 2 tests that before the matching is built.
- **It is hosted on Cloudflare**, as plain files with no server code. The
  alternative was GitHub Pages, which would have been just as simple. Both give
  the secure (HTTPS) address that the live camera needs.
- **Paintings are free, and Prodigi prints them.** The concerns were that many
  apps already do this, and that a free print file gives people no reason to buy
  the print from us. It is cheap to build and useful to have anyway. Orders are
  placed by hand first, so that the print quality is known before the shop opens.
- **Photos may leave the phone.** An earlier version of this plan ruled that out,
  but it was never a requirement, and ordering a print needs it.
- **Prints are sold in the app**, at about twice what they cost to make and
  deliver. The concern was that a small markup would not cover card fees and
  reprints.
- **There is no database.** Stripe keeps the orders. The concern was that a
  payment could be taken without a print being ordered, so Stripe repeats the
  message until Prodigi has the order, and Prodigi never prints the same payment
  twice.
- **There is a basket.** The concerns were that most people buy one painting, so a
  basket could slow them down, and that it does not follow them to another device.
  It opens as soon as a painting is added, with the button to pay beside it.
