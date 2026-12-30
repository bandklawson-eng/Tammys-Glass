/*
 * Mathematical patterns.
 *
 * Each pattern draws its lines and says which family a piece belongs to
 * (star, cross, petal...). `size` is the typical piece size in inches.
 * `fit` is how many times the smallest allowed piece `size` must be for that
 * pattern's own smallest shape to still be large enough.
 *
 * ctx: { W, H, cx, cy, R, size, sym, twist, seed, rand }
 */
(function (root) {
  'use strict';
  const SG = (root.SG = root.SG || {});
  const G = SG.geom;
  const TAU = Math.PI * 2;

  /** Turn a list of shapes {pts, k} into lines plus a "which family" lookup. */
  function fromTiles(tiles, families) {
    const box = tiles.map((t) => G.bbox(t.pts));
    return {
      lines: tiles.map((t) => ({ pts: t.pts, closed: true })),
      families,
      family(x, y) {
        for (let i = 0; i < tiles.length; i++) {
          const b = box[i];
          if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
          if (G.inside(tiles[i].pts, x, y)) return tiles[i].k;
        }
        return 0;
      },
    };
  }

  const polar = (c, r, a) => [c.cx + r * Math.cos(a), c.cy + r * Math.sin(a)];

  /** A circle whose corners land exactly where `n` spokes meet it. */
  function circle(c, r, n, phase) {
    const per = Math.max(2, Math.ceil(TAU / n / Math.min(0.35, 2 * Math.sqrt(0.003 / r))));
    const pts = [];
    for (let i = 0; i < n * per; i++) pts.push(polar(c, r, (phase || 0) + (i * TAU) / (n * per)));
    return { pts, closed: true };
  }

  /** How many equal slices keep pieces near `size` at radius r, as base x 2^k. */
  function slices(base, r, size) {
    let n = base;
    while ((TAU * r) / (n * 2) >= size * 0.95) n *= 2;
    return n;
  }

  /**
   * Rings around a centre, each cut into slices. Slice counts only ever double
   * outward, so lines stay continuous.
   */
  function ringed(c, r0, base, opt) {
    const phase = opt.phase || 0, grow = opt.grow || 1.12;
    const reach = c.R * 1.02;
    const turn = (r) => c.twist * 0.48 * Math.log(r / r0);
    const lines = [], rings = [];
    let r = r0, n = base;
    for (let i = 0; r < reach; i++) {
      let r2 = r + c.size * Math.pow(grow, i);
      if (reach - r2 < c.size * 0.6) r2 = reach + c.size;
      n = Math.max(n, slices(base, r, c.size));
      lines.push(circle(c, r, n, phase + turn(r)));
      const from = r, to = r2;
      for (let k = 0; k < n; k++) {
        const a = (k * TAU) / n + phase;
        lines.push(c.twist
          ? G.curve((u) => polar(c, from + (to - from) * u, a + turn(from + (to - from) * u)), 16)
          : [polar(c, from, a), polar(c, to, a)]);
      }
      rings.push([r, r2]);
      r = r2;
    }
    return { lines, rings };
  }

  function rotated(c, deg, tiles) {
    const a = (deg * Math.PI) / 180, s = Math.sin(a), k = Math.cos(a);
    return tiles.map((t) => ({
      k: t.k,
      pts: t.pts.map(([x, y]) => [c.cx + (x - c.cx) * k - (y - c.cy) * s, c.cy + (x - c.cx) * s + (y - c.cy) * k]),
    }));
  }

  /** Even point spacing by repeatedly moving each point to its cell's middle. */
  function relax(sites, box, rounds, amount) {
    for (let i = 0; i < rounds; i++) {
      const cells = G.voronoi(sites, box);
      sites = sites.map((s, j) => {
        const p = cells[j];
        if (p.length < 3) return s;
        let x = 0, y = 0, a = 0;
        for (let m = 0, q = p.length - 1; m < p.length; q = m++) {
          const f = p[q][0] * p[m][1] - p[m][0] * p[q][1];
          x += (p[q][0] + p[m][0]) * f;
          y += (p[q][1] + p[m][1]) * f;
          a += 3 * f;
        }
        return Math.abs(a) < 1e-9 ? s : [s[0] + (x / a - s[0]) * amount, s[1] + (y / a - s[1]) * amount];
      });
    }
    return sites;
  }

  const PATTERNS = {
    rose: {
      label: 'Rose window', hint: 'Pointed petals inside rings, like a cathedral window.',
      sym: [5, 16, 8], symLabel: 'Petals', fit: 1.25, size: 1.6,
      make(c) {
        const half = Math.min(c.W, c.H) / 2;
        const n = c.sym;
        const s = c.size;
        const w = Math.PI / n;
        // the centre must be wide enough that the petals' feet are cuttable
        const r0 = Math.max(s * 0.7, (c.need * 1.25) / (2 * Math.sin(w)));
        const r1 = Math.max(r0 + s * 2.2, half * 0.66);
        const rm = r0 + (r1 - r0) * 0.52;
        const lines = [circle(c, r0, n * 2, -Math.PI / 2)];
        const cuts = Math.max(1, Math.round((rm - r0) / (s * 1.7)));
        for (let i = 0; i < n; i++) {
          const a = i * 2 * w - Math.PI / 2;
          lines.push([polar(c, r0, a + w), polar(c, rm, a + w)]);
          for (const d of [-1, 1]) {
            const p = polar(c, rm, a + d * w), q = polar(c, r1, a);
            const len = Math.hypot(p[0] - q[0], p[1] - q[1]) * 0.55;
            const dir = a + d * w - d * 0.5;
            const m = [p[0] + Math.cos(dir) * len, p[1] + Math.sin(dir) * len];
            lines.push(G.curve((u) => [
              (1 - u) ** 2 * p[0] + 2 * u * (1 - u) * m[0] + u * u * q[0],
              (1 - u) ** 2 * p[1] + 2 * u * (1 - u) * m[1] + u * u * q[1],
            ], 24));
          }
          for (let k = 1; k <= cuts; k++) {
            const r = r0 + ((rm - r0) * k) / (cuts + (cuts === 1 ? 0.35 : 0));
            lines.push([polar(c, r, a - w), polar(c, r, a + w)]);
          }
        }
        const rest = ringed(Object.assign({}, c, { twist: 0 }), r1, n * 2, { phase: -Math.PI / 2, grow: 1.05 });
        return {
          lines: lines.concat(rest.lines), families: 4,
          family(x, y) {
            const r = Math.hypot(x - c.cx, y - c.cy);
            if (r < r0) return 0;
            if (r > r1) {
              const k = rest.rings.findIndex((q) => r < q[1]);
              return k % 2 ? 1 : 3;
            }
            let a = (Math.atan2(y - c.cy, x - c.cx) + Math.PI / 2) / (2 * w);
            a = Math.abs(a - Math.round(a)) * 2; // 0 on a petal's middle, 1 between petals
            if (r < rm) return r < r0 + (rm - r0) / (cuts + 0.35) ? 2 : 1;
            return a < 1 - (r - rm) / (r1 - rm) ? 1 : 2;
          },
        };
      },
    },

    sunburst: {
      label: 'Sunburst', hint: 'Rays and rings from the center. Add swirl to make them turn.',
      sym: [6, 32, 12], symLabel: 'Rays', twist: true, fit: 1.2, size: 1.8,
      make(c) {
        const r0 = Math.max(c.size * 0.8, (c.need * c.sym * 1.2) / TAU);
        const g = ringed(c, r0, c.sym, { phase: -Math.PI / 2 });
        return {
          lines: g.lines, families: 2,
          family(x, y) {
            const r = Math.hypot(x - c.cx, y - c.cy);
            if (r < r0) return 0;
            const a = Math.atan2(y - c.cy, x - c.cx) + Math.PI / 2 - c.twist * 0.48 * Math.log(r / r0) + TAU;
            const ring = g.rings.findIndex((q) => r < q[1]);
            return (((Math.floor((a / TAU) * c.sym + 1e-6) + ring) % 2) + 2) % 2;
          },
        };
      },
    },

    sunrise: {
      label: 'Sunrise', hint: 'A low sun with rays spreading across the panel.',
      sym: [8, 40, 20], symLabel: 'Rays', fit: 1.2, size: 2,
      make(c) {
        const d = Object.assign({}, c, { cy: c.H * 0.86, twist: 0 });
        d.R = Math.hypot(c.W / 2, d.cy);
        const r0 = Math.max(c.size * 1.2, (c.need * c.sym * 1.2) / TAU, Math.min(c.W, c.H) * 0.16);
        const g = ringed(d, r0, c.sym, { grow: 1.25 });
        return {
          lines: g.lines, families: 2, center: [d.cx, d.cy],
          family(x, y) {
            const r = Math.hypot(x - d.cx, y - d.cy);
            if (r < r0) return 0;
            const a = Math.atan2(y - d.cy, x - d.cx);
            return ((Math.floor((a / TAU) * c.sym + 1e-6) % 2) + 2) % 2;
          },
        };
      },
    },

    sunflower: {
      label: 'Sunflower spiral', hint: 'The golden-angle spiral that sunflower seeds follow.',
      fit: 1.15, size: 1.5, rot: true,
      make(c) {
        const k = c.size / 1.72;
        const n = Math.ceil(((c.R + c.size * 2) / k) ** 2);
        const turn = Math.PI * (3 - Math.sqrt(5));
        const pts = [];
        const rot = (c.rot * Math.PI) / 180;
        for (let i = 0; i < n; i++) {
          const p = polar(c, k * Math.sqrt(i + 0.6), i * turn + rot);
          if (p[0] > -2 * c.size && p[0] < c.W + 2 * c.size && p[1] > -2 * c.size && p[1] < c.H + 2 * c.size) pts.push(p.concat(i));
        }
        const m = 3 * c.size;
        const cells = G.voronoi(pts, { x0: -m, y0: -m, x1: c.W + m, y1: c.H + m });
        // colour along the visible spiral arms: 21 of them, or 8 when there are few pieces
        const few = (c.W * c.H) / (c.size * c.size) < 60;
        const arm = few ? (i) => (((i % 8) * 5) % 8) % 2 : (i) => (((i % 21) * 13) % 21) % 3;
        return fromTiles(cells.map((q, i) => ({ pts: q, k: arm(pts[i][2]) })).filter((t) => t.pts.length > 2), few ? 2 : 3);
      },
    },

    galaxy: {
      label: 'Spiral galaxy', hint: 'Two sets of curves winding opposite ways, growing outward.',
      sym: [6, 24, 12], symLabel: 'Arms', fit: 1.35, size: 1.4,
      make(c) {
        const n = c.sym;
        const r0 = Math.max(c.size * 0.7, (Math.max(c.need * 2.5, c.size * 0.7) * n) / TAU);
        const top = Math.log((c.R * 1.03) / r0);
        const lines = [circle(c, r0, n)];
        const steps = Math.max(30, Math.round(top * 60));
        for (let i = 0; i < n; i++) {
          for (const [b, d] of [[0.75, 1], [-1.15, 1]]) {
            lines.push(G.curve((u) => polar(c, r0 * Math.exp(top * u), (i * TAU) / n + b * top * u * d), steps));
          }
        }
        return {
          lines, families: 3,
          family(x, y) {
            const r = Math.hypot(x - c.cx, y - c.cy);
            if (r < r0) return 0;
            const a = Math.atan2(y - c.cy, x - c.cx), l = Math.log(r / r0);
            const p = Math.floor(((a - 0.75 * l) / TAU) * n), q = Math.floor(((a + 1.15 * l) / TAU) * n);
            return (((q - p) % 3) + 3) % 3;
          },
        };
      },
    },

    kaleidoscope: {
      label: 'Kaleidoscope', hint: 'Random shapes mirrored around the center. Shuffle for a new one.',
      sym: [3, 12, 6], symLabel: 'Mirrors', seed: true, fit: 1.6, size: 1.8,
      make(c) {
        const n = c.sym, w = Math.PI / n;
        const reach = c.R + c.size;
        const count = Math.max(4, Math.round((w / 2) * reach * reach / (c.size * c.size)));
        let pts = [[c.cx, c.cy]];
        for (let i = 0; i < count; i++) {
          let a = c.rand() * w;
          const r = Math.sqrt(c.rand()) * reach;
          // points near a mirror sit on it, so no thin slivers form along it
          const near = (0.42 * c.size) / Math.max(r, 0.01);
          if (a < near) a = 0;
          else if (w - a < near) a = w;
          if (r < c.size * 0.6) continue;
          for (let k = 0; k < n; k++) {
            pts.push(polar(c, r, k * 2 * w + a - Math.PI / 2));
            if (a > 0 && a < w) pts.push(polar(c, r, k * 2 * w - a - Math.PI / 2));
          }
        }
        const clean = [];
        for (const p of pts) if (!clean.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < c.size * 0.25)) clean.push(p);
        const m = reach * 1.2;
        const box = { x0: c.cx - m, y0: c.cy - m, x1: c.cx + m, y1: c.cy + m };
        pts = relax(clean, box, 5, 0.8);
        const cells = G.voronoi(pts, box);
        const kinds = pts.map((p) => {
          const r = Math.hypot(p[0] - c.cx, p[1] - c.cy);
          let a = (Math.atan2(p[1] - c.cy, p[0] - c.cx) + Math.PI / 2) / (2 * w);
          a = Math.abs(a - Math.round(a));
          return Math.round(r / (c.size * 0.55)) * 7 + Math.round(a * 8);
        });
        return fromTiles(cells.map((q, i) => ({ pts: q, k: kinds[i] % 4 })).filter((t) => t.pts.length > 2), 4);
      },
    },

    penrose: {
      label: 'Penrose tiling', hint: 'Two diamonds that cover any area without ever repeating.',
      fit: 1.78, size: 2, rot: true,
      make(c) {
        const phi = (1 + Math.sqrt(5)) / 2;
        let k = 0;
        while (c.size * Math.pow(phi, k) < (c.R * 1.08) / Math.cos(Math.PI / 10)) k++;
        const r0 = c.size * Math.pow(phi, k);
        // [thin?, A, B, C] half-diamonds as in the classic "deflation" construction
        let tri = [];
        const rot = (c.rot * Math.PI) / 180;
        for (let i = 0; i < 10; i++) {
          const a = ((2 * i - 1) * Math.PI) / 10 + rot, b = ((2 * i + 1) * Math.PI) / 10 + rot;
          const p = [r0 * Math.cos(a), r0 * Math.sin(a)], q = [r0 * Math.cos(b), r0 * Math.sin(b)];
          tri.push(i % 2 ? [0, [0, 0], q, p] : [0, [0, 0], p, q]);
        }
        const at = (a, b) => [a[0] + (b[0] - a[0]) / phi, a[1] + (b[1] - a[1]) / phi];
        const lim = c.R + r0;
        for (let i = 0; i < k; i++) {
          const next = [];
          for (const [t, A, B, C] of tri) {
            if (t === 0) {
              const P = at(A, B);
              next.push([0, C, P, B], [1, P, C, A]);
            } else {
              const Q = at(B, A), R = at(B, C);
              next.push([1, R, C, A], [1, Q, R, B], [0, R, Q, A]);
            }
          }
          const reach = c.R + r0 / Math.pow(phi, i);
          tri = next.filter(([, A]) => Math.hypot(A[0], A[1]) < Math.min(lim, reach + c.size));
        }
        // pair the halves: the missing side is B-C
        const tiles = [];
        const seen = new Set();
        for (const [t, A, B, C] of tri) {
          const mx = (B[0] + C[0]) / 2, my = (B[1] + C[1]) / 2;
          const key = Math.round(mx * 5000) + ',' + Math.round(my * 5000);
          if (seen.has(key)) continue;
          seen.add(key);
          const D = [2 * mx - A[0], 2 * my - A[1]];
          tiles.push({ k: t, pts: [A, B, D, C].map((p) => [p[0] + c.cx, p[1] + c.cy]) });
        }
        const m = c.size * 1.5;
        return fromTiles(tiles.filter((t) => t.pts.some((p) => p[0] > -m && p[0] < c.W + m && p[1] > -m && p[1] < c.H + m)), 2);
      },
    },

    stars: {
      label: 'Stars and crosses', hint: 'Eight-pointed stars, a classic of Islamic tilework.',
      fit: 8.9, size: 5, big: true, rot: true,
      make(c) {
        const p = c.rot % 90 ? c.size : fitCount(c, c.size);
        const R = p / 2, ri = (R * Math.cos(Math.PI / 4)) / Math.cos(Math.PI / 8);
        const tiles = [];
        const reach = Math.ceil((c.R * 1.5) / p) + 1;
        const off = [c.rot % 90 ? 0 : (Math.round(c.W / p) % 2 ? 0 : 0.5), c.rot % 90 ? 0 : (Math.round(c.H / p) % 2 ? 0 : 0.5)];
        for (let i = -reach; i <= reach; i++) {
          for (let j = -reach; j <= reach; j++) {
            const x = c.cx + (i + off[0]) * p, y = c.cy + (j + off[1]) * p;
            const tip = (k) => [x + R * Math.cos((k * TAU) / 8), y + R * Math.sin((k * TAU) / 8)];
            const inn = (k) => [x + ri * Math.cos(((k + 0.5) * TAU) / 8), y + ri * Math.sin(((k + 0.5) * TAU) / 8)];
            const o = [];
            for (let k = 0; k < 8; k++) {
              o.push(inn(k));
              tiles.push({ k: 1, pts: [inn(k), tip(k + 1), inn(k + 1)] });
            }
            tiles.push({ k: 0, pts: o });
            const X = x + p / 2, Y = y + p / 2, h = p / 2 - R * Math.SQRT1_2;
            tiles.push({ k: 3, pts: [[X - h, Y - h], [X + h, Y - h], [X + h, Y + h], [X - h, Y + h]] });
            const q = p / 2 - ri * Math.sin(Math.PI / 8);
            for (const [ux, uy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
              const P = (u, v) => [X + ux * u - uy * v, Y + uy * u + ux * v];
              tiles.push({ k: 2, pts: [P(h, -h), P(h, h), P(q, h), P(p / 2, 0), P(q, -h)] });
            }
          }
        }
        return fromTiles(near(c, rotated(c, c.rot, tiles)), 4);
      },
    },

    honeycomb: {
      label: 'Honeycomb', hint: 'Six-sided cells in three interlocking color groups.',
      fit: 1.05, size: 1.8, rot: true,
      make(c) {
        const w = c.rot ? c.size : fitCount(c, c.size);
        const a = w / Math.sqrt(3);
        const tiles = [];
        const reach = Math.ceil((c.R * 1.3) / w) + 2;
        for (let j = -reach; j <= reach; j++) {
          for (let i = -reach; i <= reach; i++) {
            const x = (i + ((j % 2) + 2) % 2 / 2) * w + c.cx, y = j * 1.5 * a + c.cy;
            const pts = [];
            for (let k = 0; k < 6; k++) pts.push([x + a * Math.sin((k * TAU) / 6), y + a * Math.cos((k * TAU) / 6)]);
            const q = i - Math.floor(j / 2);
            tiles.push({ k: (((q - j) % 3) + 3) % 3, pts });
          }
        }
        return fromTiles(near(c, rotated(c, c.rot, tiles)), 3);
      },
    },

    blocks: {
      label: 'Tumbling blocks', hint: 'Diamonds that read as stacked cubes.',
      fit: 1.22, size: 2, rot: true,
      make(c) {
        const w = c.rot ? c.size * 1.732 : fitCount(c, c.size * 1.732);
        const a = w / Math.sqrt(3);
        const tiles = [];
        const reach = Math.ceil((c.R * 1.3) / w) + 2;
        for (let j = -reach; j <= reach; j++) {
          for (let i = -reach; i <= reach; i++) {
            const x = (i + ((j % 2) + 2) % 2 / 2) * w + c.cx, y = j * 1.5 * a + c.cy;
            const v = (k) => [x + a * Math.sin((k * TAU) / 6), y + a * Math.cos((k * TAU) / 6)];
            for (let t = 0; t < 3; t++) tiles.push({ k: t, pts: [[x, y], v(2 * t), v(2 * t + 1), v(2 * t + 2)] });
          }
        }
        return fromTiles(near(c, rotated(c, c.rot, tiles)), 3);
      },
    },

    diamonds: {
      label: 'Diamond lattice', hint: 'The traditional leaded cottage window.',
      fit: 1.3, size: 2, rot: true,
      make(c) {
        const w = c.rot ? c.size : c.W / whole(c, c.W, c.size);
        const h0 = w * 1.5;
        const h = c.rot ? h0 : c.H / whole(c, c.H, h0);
        const tiles = [];
        const reach = Math.ceil((c.R * 1.5) / Math.min(w, h)) + 2;
        const ox = c.rot ? c.cx : 0, oy = c.rot ? c.cy : 0;
        const nx = c.rot ? reach : Math.ceil(c.W / w) * 2 + 2, ny = c.rot ? reach * 2 : Math.ceil(c.H / h) * 2 + 2;
        for (let j = -ny; j <= ny; j++) {
          for (let i = -nx; i <= nx; i++) {
            const x = ox + (i + (((j % 2) + 2) % 2) / 2) * w, y = oy + (j * h) / 2;
            tiles.push({ k: ((j % 2) + 2) % 2, pts: [[x, y - h / 2], [x + w / 2, y], [x, y + h / 2], [x - w / 2, y]] });
          }
        }
        return fromTiles(near(c, rotated(c, c.rot, tiles)), 2);
      },
    },

    scales: {
      label: 'Fish scales', hint: 'Overlapping rounded rows, like a mermaid tail or slate roof.',
      fit: 2.1, size: 2,
      make(c) {
        const w = c.W / whole(c, c.W, c.size) / 2;
        const h = w * 0.62;
        const r = (w * w + h * h) / (2 * h);
        const half = Math.asin(w / r);
        const lines = [];
        const rows = Math.ceil(c.H / h) + 2;
        const steps = 2 * Math.max(6, Math.ceil(half / (2 * Math.sqrt(0.003 / r))));
        for (let j = -1; j <= rows; j++) {
          const y = c.H - j * h;
          for (let i = -1; i <= Math.ceil(c.W / w) + 1; i++) {
            if (((i + j) % 2 + 2) % 2) continue;
            const x = i * w;
            // from cusp to cusp over the top
            lines.push(G.curve((u) => {
              const a = -half + 2 * half * u;
              return [x + r * Math.sin(a), y + (r - h) - r * Math.cos(a)];
            }, steps));
          }
        }
        return {
          lines, families: 1, sweep: 'y',
          family: () => 0,
          level(x, y) {
            // the row of arcs directly above this point
            let row = 0, gap = Infinity;
            const j0 = Math.floor((c.H - y) / h);
            for (let j = j0 - 1; j <= j0 + 2; j++) {
              const i = Math.round((x / w + j) / 2) * 2 - j;
              const d = x - i * w;
              const top = c.H - j * h + (r - h) - Math.sqrt(Math.max(0, r * r - d * d));
              if (top <= y && y - top < gap) {
                gap = y - top;
                row = -j;
              }
            }
            return row;
          },
        };
      },
    },

    waves: {
      label: 'Waves', hint: 'Rolling sine curves cut into staggered lengths.',
      wave: true, seed: true, fit: 1.35, size: 1.5,
      make(c) {
        const rows = whole(c, c.H, c.size);
        const h = c.H / rows;
        const wl = Math.max(c.size * 5, c.W / 1.5);
        const A = Math.min(c.wave * h * 1.1, wl * 0.13);
        const drift = 0.32 + 0.25 * c.rand();
        const ph = c.rand() * TAU;
        const f = (j, x) => j * h + A * Math.sin((x / wl) * TAU + ph + j * drift);
        const lines = [];
        const lo = -Math.ceil(A / h) - 1, hi = rows + Math.ceil(A / h) + 1;
        const n = Math.ceil(c.W / 0.12);
        for (let j = lo; j <= hi; j++) {
          lines.push(G.curve((u) => [-0.2 + (c.W + 0.4) * u, f(j, -0.2 + (c.W + 0.4) * u)], n));
          if (j === hi) continue;
          const step = c.size * 2.3;
          const m = Math.max(1, Math.round(c.W / step));
          const s = c.W / m;
          const off = ((((j % 2) + 2) % 2) * 0.5 + 0.25) * s + (c.rand() - 0.5) * s * 0.25;
          for (let i = -1; i <= m; i++) {
            const x = i * s + off;
            const lean = (c.rand() - 0.5) * h * 0.5;
            const p = [x, f(j, x)], q = [x + lean, f(j + 1, x + lean)];
            // run a little past both curves; the overshoot is trimmed off
            const ex = (q[0] - p[0]) * 0.01, ey = (q[1] - p[1]) * 0.01;
            lines.push([[p[0] - ex, p[1] - ey], [q[0] + ex, q[1] + ey]]);
          }
        }
        return {
          lines, families: 1, sweep: 'y',
          family: () => 0,
          level(x, y) {
            for (let j = lo; j < hi; j++) if (y < f(j + 1, x)) return j;
            return hi;
          },
        };
      },
    },

    crackle: {
      label: 'Crackle', hint: 'Natural cells, like dried mud or a giraffe. Shuffle for a new one.',
      seed: true, fit: 1.5, size: 1.7,
      make(c) {
        const n = Math.max(2, Math.round((c.W * c.H) / (c.size * c.size)));
        const box = { x0: 0, y0: 0, x1: c.W, y1: c.H };
        let pts = [];
        for (let i = 0; i < n; i++) pts.push([c.rand() * c.W, c.rand() * c.H]);
        pts = relax(pts, box, 6, 0.9);
        const kinds = pts.map(() => Math.floor(c.rand() * 3));
        const cells = G.voronoi(pts, { x0: -1, y0: -1, x1: c.W + 1, y1: c.H + 1 });
        return fromTiles(cells.map((q, i) => ({ pts: q, k: kinds[i] })).filter((t) => t.pts.length > 2), 3);
      },
    },
  };

  /**
   * How many tiles of width w to fit across a length. Rounds to the nearest
   * whole number, but never shrinks a tile below the smallest-piece limit.
   */
  function whole(c, length, w) {
    const n = Math.round(length / w);
    return Math.max(1, length / n < (w * c.least) / c.size - 1e-9 ? Math.floor(length / w + 1e-9) : n);
  }
  const fitCount = (c, w) => c.W / whole(c, c.W, w);

  function near(c, tiles) {
    return tiles.filter((t) => t.pts.some((p) => p[0] > -1 && p[0] < c.W + 1 && p[1] > -1 && p[1] < c.H + 1) || G.inside(t.pts, c.cx, c.cy));
  }

  SG.patterns = PATTERNS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
