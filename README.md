# Tammy's Glass

Design a stained glass panel in your web browser, then print everything you need to build it.

- Start from **your own photo** or one of **14 mathematical patterns** (rose window, Penrose tiling, sunflower spiral, kaleidoscope and more).
- Set the **finished size**, the **number of glass colors**, and the **smallest piece you are willing to cut and solder**.
- See the finished glass before you cut anything.
- Works for **copper foil** and **lead came**. The gap for the foil or lead is already taken off the paper shapes.

## Open it

Use it online: **https://bandklawson-eng.github.io/tammys-glass/**

Or keep a copy on your computer, with nothing to install:

1. On the GitHub page, press **Code**, then **Download ZIP**.
2. Unzip it and double-click `index.html`.

Photos stay on your computer. Nothing is uploaded.

## Print-outs

All three are PDFs, drawn to scale.

| Button | What you get |
| --- | --- |
| Paper shapes | Every piece at cutting size, numbered and grouped by glass color. A piece too big for the paper is split over sheets with join marks. |
| Full-size layout | The whole panel at real size to build on, tiled over pages with overlap and targets, or on a plotter roll. |
| Assembly guide | Picture, glass shopping list, numbered map, and step-by-step pictures of which piece goes where. |

**Before cutting glass:** print at 100% or "Actual size", not "Fit to page", and check that the ruler on the page measures exactly 3 inches.

## How the smallest-piece setting works

A circle as wide as your setting must fit inside every piece, measured on the shape you cut. Anything smaller is joined to its neighbor. The page also counts pieces with deep inside curves, which are harder to cut, and can highlight them.

## Saving

**Save** downloads a file holding the design, the photo and the exact cutting lines. **Open** brings it back with the same pieces and numbers, so you can reprint one sheet halfway through a build.

## For developers

Plain HTML, CSS and JavaScript with no build step.

| File | Job |
| --- | --- |
| `js/geom.js` | Turns lines into pieces that fit together exactly |
| `js/patterns.js` | The mathematical patterns |
| `js/photo.js` | Photo to cutting lines |
| `js/design.js` | Smallest-piece rule, colors, building order |
| `js/pdf.js`, `js/print.js` | PDF writer and the three print-outs |
| `js/render.js`, `js/app.js` | Preview and page controls |
| `lib/clipper.js` | [Clipper](http://www.angusj.com) polygon library, Boost Software License 1.0 |

Run the checks with Node 20 or later: `node --test tests/*.test.cjs`
