/*
 * Checks the promises the page makes, over many settings:
 *   - no piece of glass is smaller than the chosen smallest piece
 *   - pieces fill the panel exactly, never overlap, and keep the chosen gap
 *   - the glass plus edge allowance equals the finished size
 *   - the chosen number of colours is used, and every piece gets one number and one step
 * Run: node --test tests/*.test.cjs
 */
const test = require('node:test');
const assert = require('node:assert');
const SG = require('./load.cjs');
const G = SG.geom;

/** Widest circle check written separately from the app's own search. */
function clearance(poly, x, y) {
  let d = Infinity, odd = false;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
    const L = (bx - ax) ** 2 + (by - ay) ** 2 || 1e-18;
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L));
    d = Math.min(d, Math.hypot(ax + t * (bx - ax) - x, ay + t * (by - ay) - y));
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) odd = !odd;
  }
  return odd ? d : -d;
}

function check(d, st, name) {
  const small = d.pieces.filter((p) => 2 * clearance(p.cut, p.cx, p.cy) < st.minPiece);
  assert.equal(small.length, 0, `${name}: ${small.length} pieces under ${st.minPiece} in`);
  const total = d.pieces.reduce((s, p) => s + Math.abs(G.area(p.poly)), 0);
  assert.ok(Math.abs(total - Math.abs(G.area(d.domain))) < 1e-3, `${name}: pieces do not fill the panel`);
  const all = G.bbox(d.pieces.flatMap((p) => p.cut));
  const tol = 0.004;
  if (st.shape !== 'arch') {
    assert.ok(Math.abs(all.x0 - st.edge) < tol && Math.abs(all.y0 - st.edge) < tol, `${name}: left/top edge ${all.x0} ${all.y0}`);
    assert.ok(Math.abs(all.x1 - (st.W - st.edge)) < tol && Math.abs(all.y1 - (st.H - st.edge)) < tol, `${name}: finished size`);
  }
  d.pieces.forEach((p, i) => {
    assert.equal(p.num, i + 1);
    // the cut shape is one solid shape, not several joined at a pinch
    const parts = G.offset(p.poly, -st.gap / 2);
    assert.ok(parts.slice(1).every((q) => Math.abs(G.area(q)) < 0.01), `${name}: piece ${p.num} falls apart`);
    assert.equal(new Set(p.poly.map(String)).size, p.poly.length, `${name}: piece ${p.num} wraps around another`);
    // grow by just under half the gap, with round corners: neighbours still must not touch
    const grown = st.gap > 0.004 ? G.offset(p.cut, st.gap / 2 - 0.001, true)[0] : p.cut;
    for (const j of p.nb) {
      if (j <= i) continue;
      const o = d.pieces[j];
      const g2 = st.gap > 0.004 ? G.offset(o.cut, st.gap / 2 - 0.001, true)[0] : o.cut;
      assert.ok(G.intersectArea(grown, g2) < 1e-4, `${name}: ${p.num} and ${o.num} are closer than the gap`);
    }
  });
  const steps = d.steps.flat();
  assert.equal(steps.length, d.pieces.length);
  assert.equal(new Set(steps).size, d.pieces.length);
  const used = d.colors.filter((c) => c.count).length;
  if (d.pieces.length >= st.nColors * 3) assert.equal(used, st.nColors, `${name}: uses ${used} of ${st.nColors} colors`);
}

const CASES = [
  {},
  { W: 8, H: 8, minPiece: 0.25, nColors: 2 },
  { W: 24, H: 36, minPiece: 0.75, nColors: 9 },
  { W: 36, H: 12, minPiece: 1.5, nColors: 4, method: 'lead' },
  { W: 14, H: 14, shape: 'oval', minPiece: 0.5, nColors: 5 },
  { W: 11.375, H: 20.5, shape: 'arch', minPiece: 0.625, nColors: 7, border: 1 },
  { W: 20, H: 16, minPiece: 0.4, nColors: 12, border: 1.25, method: 'lead' },
  { W: 18, H: 13, shape: 'oval', border: 1, minPiece: 0.5, nColors: 24, gap: 0 },
  { W: 6, H: 9, minPiece: 1, nColors: 3 },
];
const EXTRA = [{}, { size: 0.5 }, { size: 3.3, rot: 17, twist: 0.7, wave: 1.5, seed: 9 }];

for (const id of Object.keys(SG.patterns)) {
  test(`pattern: ${id}`, () => {
    CASES.forEach((c, i) => {
      EXTRA.forEach((x, j) => {
        const st = SG.defaults();
        const P = SG.patterns[id];
        Object.assign(st, SG.METHODS[c.method || 'foil'], c);
        Object.assign(st.pattern, { id, size: P.size, sym: P.sym ? P.sym[j] : 8 }, x);
        check(SG.build(st), st, `${id} case ${i}.${j}`);
      });
    });
  });
}

/** A made-up photo: sky, sun, hills and a striped sail. */
function scene(w, h) {
  const data = new Uint8ClampedArray(w * h * 4);
  const rand = G.rng(3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w, v = y / h;
      let c = [120 + 90 * v, 170 + 40 * v, 235];
      if (Math.hypot(u - 0.72, (v - 0.25) * (h / w)) < 0.13) c = [250, 205, 60];
      if (v > 0.55 + 0.09 * Math.sin(u * 7)) c = [60, 130, 70];
      if (v > 0.78 + 0.05 * Math.cos(u * 9)) c = [25, 60, 110];
      if (v > 0.3 && v < 0.75 && Math.abs(u - 0.35) < (v - 0.3) * 0.5) c = Math.floor(v * 18) % 2 ? [200, 40, 45] : [240, 235, 220];
      const n = (rand() - 0.5) * 26, o = (y * w + x) * 4;
      data[o] = c[0] + n;
      data[o + 1] = c[1] + n;
      data[o + 2] = c[2] + n;
      data[o + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

[
  { c: {}, n: 120 },
  { c: { W: 24, H: 18, minPiece: 0.375, nColors: 14 }, n: 500 },
  { c: { W: 16, H: 20, minPiece: 0.75, shape: 'oval', border: 1, method: 'lead' }, n: 90, style: 'straight' },
  { c: { W: 30, H: 12, minPiece: 1.5, shape: 'arch', nColors: 3 }, n: 40 },
  { c: { W: 10, H: 8, minPiece: 0.25, nColors: 8 }, n: 1000 },
  { c: { W: 60, H: 40, minPiece: 1, nColors: 10 }, n: 800 },
].forEach(({ c, n, style }, i) => {
  test(`photo ${i + 1}`, () => {
    const st = SG.defaults();
    Object.assign(st, SG.METHODS[c.method || 'foil'], c, { source: 'photo', palette: 'photo' });
    st.photo.pieces = n;
    if (style) st.photo.style = style;
    const d = SG.build(st, scene);
    check(d, st, `photo ${i + 1}`);
    if (!d.notes.length) assert.ok(Math.abs(d.pieces.length - n) < n * 0.35, `asked for ${n} pieces, got ${d.pieces.length}`);
  });
});

test('hand-painted pieces keep their colour', () => {
  const st = SG.defaults();
  const d = SG.build(st);
  const p = d.pieces[7];
  const c = (p.color + 1) % st.nColors;
  st.paint.push({ x: p.cx, y: p.cy, c });
  assert.equal(SG.build(st).pieces[7].color, c);
});

test('inches can be typed as fractions', () => {
  const ok = { '10.5': 10.5, '10 1/2': 10.5, '1/2': 0.5, '3/8"': 0.375, '12 in': 12, '12-1/4': 12.25, '.75': 0.75, '7.': 7 };
  for (const [t, v] of Object.entries(ok)) assert.equal(SG.parseInches(t), v, t);
  for (const t of ['', 'abc', '1/0', '1 2', '5 1/0', '--']) assert.ok(isNaN(SG.parseInches(t)), t);
  assert.equal(SG.fmt(10.5), '10 1/2');
  assert.equal(SG.fmt(1 / 32), '1/32');
  assert.equal(SG.fmt(0.3), '0.3');
});
