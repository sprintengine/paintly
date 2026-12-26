# Plan for Paintly

Status: stage 1 is built. Stage 2 is next.

## What it is for

In painting, the "value" of a colour is how light or dark it is. Values are hard
to judge by eye, because the colour itself is distracting. Paintly runs on a
phone. It shows the values in a scene, turns a photo into layers to paint, and
helps the painter to mix paint to the right value.

## How we would build it

Paintly would be a web app that opens in the phone's browser. There is no app
store and no server, and photos never leave the phone. It would be written in
TypeScript, built with Vite, and use the browser's canvas to process images. It
needs no AI.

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
