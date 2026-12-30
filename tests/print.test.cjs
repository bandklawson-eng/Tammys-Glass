/* Opens the finished PDFs and measures what is actually drawn in them. */
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const SG = require('./load.cjs');
const G = SG.geom;

/** Page sizes in inches and the drawing commands of every page and form. */
async function read(pdf) {
  const raw = Buffer.from(await pdf.bytes()).toString('latin1');
  const boxes = [...raw.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map((m) => [m[1] / 72, m[2] / 72]);
  const streams = [...raw.matchAll(/\/Length (\d+) >>\nstream\n/g)].map((m) =>
    zlib.inflateSync(Buffer.from(raw.substr(m.index + m[0].length, +m[1]), 'latin1')).toString('latin1'));
  const start = +raw.match(/startxref\n(\d+)/)[1];
  assert.equal(raw.substr(start, 4), 'xref');
  assert.match(raw, /\/PrintScaling \/None/);
  return { boxes, streams, pages: streams.filter((s) => s.startsWith('q 72 0 0 -72 0 ')) };
}
/** Closed outlines drawn at true size (72 points to the inch, no other scaling). */
const outlines = (s) => [...s.matchAll(/^([-\d. ]+ m(?: [-\d. ]+ l)+) h$/gm)].map((m) =>
  m[1].split(/ [ml] ?/).filter(Boolean).map((t) => t.trim().split(' ').map(Number)));

function design(over, pat, print) {
  const st = SG.defaults();
  Object.assign(st, over);
  Object.assign(st.pattern, pat);
  Object.assign(st.print, print);
  return [SG.build(st), st];
}

for (const paper of ['letter', 'a3', 'roll']) {
  test(`paper shapes are exactly cutting size (${paper})`, async () => {
    const [d, st] = design({ W: 20, H: 15 }, { id: 'kaleidoscope', size: 2 }, { paper });
    const { pages, boxes, streams } = await read(SG.print.shapes(d, st));
    if (paper === 'letter') assert.deepEqual(boxes[0], [8.5, 11]);
    if (paper === 'roll') assert.equal(boxes[0][0], st.print.roll);
    const key = (pts) => {
      const b = G.bbox(pts);
      return [Math.min(b.w, b.h), Math.max(b.w, b.h), Math.abs(G.area(pts))];
    };
    const drawn = streams.flatMap(outlines).map(key);
    assert.equal(drawn.length, d.pieces.length);
    for (const p of d.pieces) {
      const k = key(p.cut);
      const i = drawn.findIndex((q) => q.every((v, j) => Math.abs(v - k[j]) < 0.001));
      assert.ok(i >= 0, `piece ${p.num} is not printed at its own size`);
      drawn.splice(i, 1);
    }
    for (const s of pages) assert.ok(s.includes('Actual size'));
  });
}

test('the layout covers the whole panel, tiled or on a roll', async () => {
  for (const print of [{ paper: 'letter' }, { paper: 'roll', roll: 24 }, { paper: 'roll', roll: 60 }]) {
    const [d, st] = design({ W: 50, H: 31 }, { id: 'sunburst', size: 4 }, print);
    const n = SG.print.summary(d, st);
    const { boxes } = await read(SG.print.layout(d, st));
    assert.equal(boxes.length, n.pages + (n.pages > 1 ? 1 : 0));
    if (print.paper === 'letter') assert.ok(n.nx * 7.7 - (n.nx - 1) * 0.5 >= 50.1 || n.ny * 7.7 - (n.ny - 1) * 0.5 >= 31.1);
    if (print.roll === 60) assert.equal(n.pages, 1);
  }
});

test('the guide places every piece once', async () => {
  const [d, st] = design({ name: 'Porch (north) \\ 1' }, { id: 'waves', size: 1 });
  const { pages } = await read(SG.print.guide(d, st));
  const text = pages.join('\n');
  for (const p of d.pieces) assert.ok(text.includes(`(${p.label})`), `piece ${p.label} missing`);
  assert.equal([...text.matchAll(/\(Step \d+ of \d+\)/g)].length, d.steps.length);
});
