/* Colour maths, glass names and ready-made palettes. */
(function (root) {
  'use strict';
  const SG = (root.SG = root.SG || {});

  function hexToRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(c) {
    return '#' + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
  }
  const lin = new Float64Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    lin[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  function rgbToLab(r, g, b) {
    const R = lin[r < 0 ? 0 : r > 255 ? 255 : Math.round(r)];
    const G = lin[g < 0 ? 0 : g > 255 ? 255 : Math.round(g)];
    const B = lin[b < 0 ? 0 : b > 255 ? 255 : Math.round(b)];
    const x = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.95047);
    const y = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
    const z = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  function labToRgb(L, a, b) {
    const y = (L + 16) / 116, x = a / 500 + y, z = y - b / 200;
    const g = (t) => (t * t * t > 0.008856 ? t * t * t : (t - 16 / 116) / 7.787);
    const X = 0.95047 * g(x), Y = g(y), Z = 1.08883 * g(z);
    const c = [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z];
    return c.map((v) => {
      v = Math.max(0, Math.min(1, v));
      return 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
    });
  }
  const hexToLab = (h) => rgbToLab(...hexToRgb(h));
  const labToHex = (l) => rgbToHex(labToRgb(l[0], l[1], l[2]));
  const dist2 = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

  /** Black or white, whichever reads better on a colour. */
  function ink(hex) {
    const [r, g, b] = hexToRgb(hex);
    return 0.2126 * lin[r] + 0.7152 * lin[g] + 0.0722 * lin[b] > 0.2 ? '#111111' : '#ffffff';
  }
  function mix(hex, other, t) {
    const a = hexToRgb(hex), b = hexToRgb(other);
    return rgbToHex(a.map((v, i) => v + (b[i] - v) * t));
  }

  const NAMES = [
    ['Clear', '#f4f8f8'], ['Opal White', '#ece9e0'], ['Ivory', '#efe3c2'], ['Champagne', '#e6cfa2'],
    ['Pale Amber', '#f0c66c'], ['Lemon Yellow', '#f7e04b'], ['Golden Yellow', '#f2b51d'], ['Amber', '#d98a17'],
    ['Dark Amber', '#a4600f'], ['Honey', '#c98f3f'], ['Peach', '#f3b08c'], ['Coral', '#ee7b5e'],
    ['Orange', '#ea6a1f'], ['Burnt Orange', '#b84a16'], ['Cherry Red', '#c8202c'], ['Ruby Red', '#8f1024'],
    ['Garnet', '#5c1220'], ['Rose Pink', '#e58aa0'], ['Cranberry Pink', '#c8417a'], ['Magenta', '#a3227c'],
    ['Lilac', '#c3aede'], ['Violet', '#7a4fb0'], ['Deep Purple', '#43236f'], ['Plum', '#5e2f55'],
    ['Pale Blue', '#b5d4ea'], ['Sky Blue', '#6fb1e0'], ['Medium Blue', '#2f72c0'], ['Cobalt Blue', '#143a9b'],
    ['Navy Blue', '#13224f'], ['Steel Blue', '#5b7c99'], ['Aqua', '#8fd8d8'], ['Turquoise', '#27a6b0'],
    ['Teal', '#0f6b73'], ['Seafoam', '#a9dcc0'], ['Mint Green', '#74c79a'], ['Emerald Green', '#0f8a50'],
    ['Forest Green', '#1a4d2e'], ['Olive Green', '#74782c'], ['Moss Green', '#4f5b2a'], ['Lime Green', '#a5cc3c'],
    ['Spring Green', '#5fae3f'], ['Sage Green', '#9bab87'], ['Light Brown', '#a98056'], ['Medium Brown', '#7a5230'],
    ['Dark Brown', '#452c1c'], ['Tan', '#cdb08a'], ['Dusty Rose', '#b98482'], ['Pale Gray', '#c4c8cb'],
    ['Medium Gray', '#8a8f94'], ['Slate Gray', '#565e68'], ['Charcoal', '#33373d'], ['Black', '#141416'],
  ].map(([name, hex]) => ({ name, hex, lab: hexToLab(hex) }));

  function nameFor(hex) {
    const l = hexToLab(hex);
    let best = NAMES[0], d = Infinity;
    for (const n of NAMES) {
      const e = dist2(l, n.lab);
      if (e < d) {
        d = e;
        best = n;
      }
    }
    return best.name;
  }

  const PALETTES = {
    cathedral: { label: 'Cathedral', colors: ['#143a9b', '#c8202c', '#f2b51d', '#0f8a50', '#7a4fb0', '#6fb1e0', '#ece9e0', '#ea6a1f'] },
    ocean: { label: 'Ocean', colors: ['#0f6b73', '#8fd8d8', '#143a9b', '#ece9e0', '#27a6b0', '#6fb1e0', '#a9dcc0', '#13224f'] },
    sunset: { label: 'Sunset', colors: ['#f2b51d', '#c8202c', '#ea6a1f', '#7a4fb0', '#f3b08c', '#c8417a', '#43236f', '#f7e04b'] },
    garden: { label: 'Garden', colors: ['#5fae3f', '#c8417a', '#f7e04b', '#1a4d2e', '#e58aa0', '#a5cc3c', '#c3aede', '#ece9e0'] },
    prairie: { label: 'Prairie', colors: ['#d98a17', '#efe3c2', '#74782c', '#a4600f', '#1a4d2e', '#f0c66c', '#b84a16', '#9bab87'] },
    winter: { label: 'Winter', colors: ['#b5d4ea', '#ece9e0', '#2f72c0', '#c3aede', '#5b7c99', '#8fd8d8', '#13224f', '#c4c8cb'] },
    jewel: { label: 'Jewel box', colors: ['#8f1024', '#0f8a50', '#43236f', '#f2b51d', '#143a9b', '#a3227c', '#0f6b73', '#d98a17'] },
    pastel: { label: 'Soft pastels', colors: ['#f3b08c', '#a9dcc0', '#c3aede', '#efe3c2', '#b5d4ea', '#e58aa0', '#f0c66c', '#74c79a'] },
    smoke: { label: 'Smoke and clear', colors: ['#c4c8cb', '#33373d', '#f4f8f8', '#8a8f94', '#565e68', '#ece9e0', '#cdb08a', '#141416'] },
  };

  /** A palette stretched to any number of colours; extras are lighter or darker versions. */
  function paletteColors(id, n) {
    const base = (PALETTES[id] || PALETTES.cathedral).colors;
    const out = [];
    for (let i = 0; i < n; i++) {
      const l = hexToLab(base[i % base.length]);
      const round = Math.floor(i / base.length);
      if (round) {
        const light = l[0] < 55 ? 1 : -1;
        l[0] = Math.max(8, Math.min(96, l[0] + light * 19 * round));
        l[1] *= 0.92;
        l[2] *= 0.92;
      }
      out.push(labToHex(l));
    }
    return out;
  }

  function withNames(hexes) {
    const used = {};
    return hexes.map((hex, i) => {
      let name = nameFor(hex);
      used[name] = (used[name] || 0) + 1;
      if (used[name] > 1) name += ' ' + used[name];
      return { code: String.fromCharCode(65 + i), hex, name };
    });
  }

  /** Group weighted Lab colours into exactly n clusters (when enough differ). */
  function kmeans(labs, weights, n) {
    const m = labs.length;
    n = Math.min(n, m);
    const c = [];
    let first = 0;
    for (let i = 1; i < m; i++) if (weights[i] > weights[first]) first = i;
    c.push(labs[first].slice());
    const near = labs.map((l) => dist2(l, c[0]));
    while (c.length < n) {
      let bi = -1, bs = 0;
      for (let i = 0; i < m; i++) {
        const s = near[i] * Math.sqrt(weights[i]);
        if (s > bs) {
          bs = s;
          bi = i;
        }
      }
      if (bi < 0) break; // fewer distinct colours than asked for
      c.push(labs[bi].slice());
      for (let i = 0; i < m; i++) near[i] = Math.min(near[i], dist2(labs[i], c[c.length - 1]));
    }
    const own = new Int32Array(m);
    for (let it = 0; it < 40; it++) {
      let moved = it === 0;
      const sum = c.map(() => [0, 0, 0, 0, 0]);
      for (let i = 0; i < m; i++) {
        let b = 0, d = Infinity;
        for (let k = 0; k < c.length; k++) {
          const e = dist2(labs[i], c[k]);
          if (e < d) {
            d = e;
            b = k;
          }
        }
        if (own[i] !== b) moved = true;
        own[i] = b;
        near[i] = d;
        const s = sum[b], w = weights[i];
        s[0] += labs[i][0] * w;
        s[1] += labs[i][1] * w;
        s[2] += labs[i][2] * w;
        s[3] += w;
        s[4]++;
      }
      // an emptied cluster restarts at the worst-matched colour
      for (let k = 0; k < c.length; k++) {
        if (sum[k][4]) c[k] = [sum[k][0] / sum[k][3], sum[k][1] / sum[k][3], sum[k][2] / sum[k][3]];
        else {
          let w = -1;
          for (let i = 0; i < m; i++) if (sum[own[i]][4] > 1 && near[i] > 0 && (w < 0 || near[i] > near[w])) w = i;
          if (w >= 0) {
            sum[own[w]][4]--;
            own[w] = k;
            near[w] = 0;
            sum[k][4] = 1;
            c[k] = labs[w].slice();
            moved = true;
          }
        }
      }
      if (!moved) break;
    }
    // most-used colour first
    const tot = c.map((_, k) => {
      let s = 0;
      for (let i = 0; i < m; i++) if (own[i] === k) s += weights[i];
      return s;
    });
    const order = c.map((_, k) => k).filter((k) => tot[k] > 0).sort((a, b) => tot[b] - tot[a]);
    const back = [];
    order.forEach((k, i) => (back[k] = i));
    return { centers: order.map((k) => c[k]), own: Array.from(own, (k) => back[k]) };
  }

  SG.colors = {
    hexToRgb, rgbToHex, rgbToLab, labToRgb, hexToLab, labToHex, dist2, ink, mix, nameFor,
    PALETTES, paletteColors, withNames, kmeans, MAX: 24,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
