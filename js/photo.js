/*
 * Photo to stained glass.
 *
 * 1. The photo is broken into many small patches that hug its colour edges.
 * 2. Neighbouring patches of similar colour are joined, a pair at a time, as
 *    long as the result is still a shape that could be cut from glass.
 * 3. The patch outlines are traced and smoothed into clean cutting lines.
 */
(function (root) {
  'use strict';
  const SG = (root.SG = root.SG || {});
  const G = SG.geom, C = SG.colors;

  /** Pixels per inch to work at for a given panel. */
  function resolution(w, h, need) {
    const cell = Math.max(1.05 * need, Math.sqrt((w * h) / 3200));
    const side = Math.max(w, h);
    return { cell, ppi: Math.max(300 / side, Math.min(9 / cell, 820 / side)) };
  }

  function toLab(img) {
    const n = img.width * img.height;
    const lab = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const l = C.rgbToLab(img.data[i * 4], img.data[i * 4 + 1], img.data[i * 4 + 2]);
      lab[i * 3] = l[0];
      lab[i * 3 + 1] = l[1];
      lab[i * 3 + 2] = l[2];
    }
    return lab;
  }

  /** Smooth away photo noise but keep strong edges sharp. */
  function denoise(lab, W, H) {
    const out = new Float32Array(lab.length);
    const R = 2;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 3;
        const l = lab[o], a = lab[o + 1], b = lab[o + 2];
        let sl = 0, sa = 0, sb = 0, sw = 0;
        for (let j = Math.max(0, y - R); j <= Math.min(H - 1, y + R); j++) {
          for (let i = Math.max(0, x - R); i <= Math.min(W - 1, x + R); i++) {
            const q = (j * W + i) * 3;
            const d = (lab[q] - l) ** 2 + (lab[q + 1] - a) ** 2 + (lab[q + 2] - b) ** 2;
            const w = 1 / (1 + d / 120);
            sl += lab[q] * w;
            sa += lab[q + 1] * w;
            sb += lab[q + 2] * w;
            sw += w;
          }
        }
        out[o] = sl / sw;
        out[o + 1] = sa / sw;
        out[o + 2] = sb / sw;
      }
    }
    return out;
  }

  /** SLIC superpixels: k-means on colour and position together. */
  function patches(lab, W, H, S, compact) {
    const seeds = [];
    const rowH = S * 0.866;
    const rows = Math.max(1, Math.round(H / rowH)), cols = Math.max(1, Math.round(W / S));
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        let x = ((i + (j % 2 ? 0.75 : 0.25)) * W) / cols, y = ((j + 0.5) * H) / rows;
        x = Math.min(W - 1, Math.max(0, Math.round(x)));
        y = Math.min(H - 1, Math.max(0, Math.round(y)));
        const o = (y * W + x) * 3;
        seeds.push([lab[o], lab[o + 1], lab[o + 2], x, y]);
      }
    }
    const label = new Int32Array(W * H).fill(-1);
    const dist = new Float32Array(W * H);
    const k = (compact / S) ** 2;
    const reach = Math.ceil(S * 1.3);
    for (let it = 0; it < 8; it++) {
      dist.fill(Infinity);
      for (let s = 0; s < seeds.length; s++) {
        const [l, a, b, cx, cy] = seeds[s];
        const x0 = Math.max(0, Math.floor(cx - reach)), x1 = Math.min(W - 1, Math.ceil(cx + reach));
        const y0 = Math.max(0, Math.floor(cy - reach)), y1 = Math.min(H - 1, Math.ceil(cy + reach));
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            const i = y * W + x, o = i * 3;
            const d = (lab[o] - l) ** 2 + (lab[o + 1] - a) ** 2 + (lab[o + 2] - b) ** 2 + k * ((x - cx) ** 2 + (y - cy) ** 2);
            if (d < dist[i]) {
              dist[i] = d;
              label[i] = s;
            }
          }
        }
      }
      const acc = seeds.map(() => [0, 0, 0, 0, 0, 0]);
      for (let y = 0, i = 0; y < H; y++) {
        for (let x = 0; x < W; x++, i++) {
          const s = label[i];
          if (s < 0) continue;
          const c = acc[s], o = i * 3;
          c[0] += lab[o];
          c[1] += lab[o + 1];
          c[2] += lab[o + 2];
          c[3] += x;
          c[4] += y;
          c[5]++;
        }
      }
      acc.forEach((c, s) => {
        if (c[5]) seeds[s] = [c[0] / c[5], c[1] / c[5], c[2] / c[5], c[3] / c[5], c[4] / c[5]];
      });
    }
    return connect(label, W, H, (S * S) / 4);
  }

  /** Give every connected blob its own number and absorb crumbs into a neighbour. */
  function connect(label, W, H, least) {
    const out = new Int32Array(W * H).fill(-1);
    const stack = [];
    let next = 0;
    for (let i0 = 0; i0 < W * H; i0++) {
      if (out[i0] >= 0) continue;
      const l = label[i0];
      const blob = [i0];
      out[i0] = next;
      stack.push(i0);
      const touch = new Map();
      while (stack.length) {
        const i = stack.pop(), x = i % W, y = (i / W) | 0;
        for (const [j, ok] of [[i - 1, x > 0], [i + 1, x < W - 1], [i - W, y > 0], [i + W, y < H - 1]]) {
          if (!ok) continue;
          if (out[j] === -1 && label[j] === l) {
            out[j] = next;
            blob.push(j);
            stack.push(j);
          } else if (out[j] >= 0 && out[j] !== next) touch.set(out[j], (touch.get(out[j]) || 0) + 1);
        }
      }
      if (blob.length < least && touch.size) {
        let best = -1, n = 0;
        for (const [k, v] of touch) if (v > n) [best, n] = [k, v];
        for (const i of blob) out[i] = best;
      } else next++;
    }
    return { label: out, count: next };
  }

  /** Join similar neighbours until about `target` pieces are left. */
  function join(lab, seg, W, H, target, tiny) {
    const n = seg.count, L = seg.label;
    const reg = Array.from({ length: n }, () => ({ n: 0, c: [0, 0, 0], pts: [], nb: new Map(), v: 0, alive: true }));
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i++) {
        const r = reg[L[i]], o = i * 3;
        r.n++;
        r.c[0] += lab[o];
        r.c[1] += lab[o + 1];
        r.c[2] += lab[o + 2];
        const edgeL = x === 0 || L[i - 1] !== L[i], edgeR = x === W - 1 || L[i + 1] !== L[i];
        if (edgeL) r.pts.push([x, y], [x, y + 1]);
        if (edgeR) r.pts.push([x + 1, y], [x + 1, y + 1]);
        for (const j of [x < W - 1 ? i + 1 : -1, y < H - 1 ? i + W : -1]) {
          if (j < 0 || L[j] === L[i]) continue;
          const a = L[i], b = L[j];
          reg[a].nb.set(b, (reg[a].nb.get(b) || 0) + 1);
          reg[b].nb.set(a, (reg[b].nb.get(a) || 0) + 1);
        }
      }
    }
    for (const r of reg) {
      r.c = r.c.map((v) => v / r.n);
      r.pts = G.hull(r.pts);
    }
    const mean = (W * H) / target;
    const maxArea = mean * 7;
    const maxSpan = Math.max(Math.max(W, H) * 0.42, 3 * Math.sqrt(mean));
    const cost = (a, b, need) => {
      const A = reg[a], B = reg[b], m = A.n + B.n;
      if (m > maxArea) return Infinity;
      const h = G.hull(A.pts.concat(B.pts));
      const box = G.bbox(h);
      if (Math.max(box.w, box.h) > maxSpan) return Infinity;
      const solid = m / Math.abs(G.area(h));
      if (solid < need) return Infinity;
      const dc = C.dist2(A.c, B.c);
      const size = (A.n * B.n) / m / mean;
      // patches too small to be a piece of glass get joined early
      const rush = Math.min(A.n, B.n) < tiny ? 0.25 : 1;
      return rush * size * (dc + 14) * (1 + 6 * Math.max(0, 0.95 - solid));
    };
    const parent = Array.from({ length: n }, (_, i) => i);
    let left = n;
    for (const need of [0.84, 0.76]) {
      const heap = [];
      const push = (e) => {
        let i = heap.length;
        heap.push(e);
        while (i > 0 && heap[(i - 1) >> 1][0] > e[0]) {
          heap[i] = heap[(i - 1) >> 1];
          i = (i - 1) >> 1;
        }
        heap[i] = e;
      };
      const pop = () => {
        const top = heap[0], last = heap.pop();
        if (heap.length) {
          let i = 0;
          for (;;) {
            let k = 2 * i + 1;
            if (k >= heap.length) break;
            if (k + 1 < heap.length && heap[k + 1][0] < heap[k][0]) k++;
            if (heap[k][0] >= last[0]) break;
            heap[i] = heap[k];
            i = k;
          }
          heap[i] = last;
        }
        return top;
      };
      const offer = (a, b) => {
        const w = cost(a, b, need);
        if (w < Infinity) push([w, a, b, reg[a].v, reg[b].v]);
      };
      reg.forEach((r, a) => r.alive && r.nb.forEach((_, b) => a < b && offer(a, b)));
      while (left > target && heap.length) {
        const [, a, b, va, vb] = pop();
        const A = reg[a], B = reg[b];
        if (!A.alive || !B.alive || A.v !== va || B.v !== vb) continue;
        A.c = A.c.map((v, i) => (v * A.n + B.c[i] * B.n) / (A.n + B.n));
        A.n += B.n;
        A.pts = G.hull(A.pts.concat(B.pts));
        A.v++;
        B.alive = false;
        parent[b] = a;
        left--;
        B.nb.forEach((len, k) => {
          reg[k].nb.delete(b);
          if (k === a) return;
          A.nb.set(k, (A.nb.get(k) || 0) + len);
          reg[k].nb.set(a, (reg[k].nb.get(a) || 0) + len);
        });
        A.nb.delete(b);
        A.nb.forEach((_, k) => offer(a, k));
      }
      if (left <= target) break;
    }
    const find = (i) => {
      while (parent[i] !== i) i = parent[i] = parent[parent[i]];
      return i;
    };
    for (let i = 0; i < L.length; i++) L[i] = find(L[i]);
    return L;
  }

  /** Round off ragged borders: each pixel joins whichever patch surrounds it most. */
  function settle(L, W, H, radius, rounds) {
    const count = new Int32Array(L.reduce((m, v) => Math.max(m, v), 0) + 1);
    const disc = [];
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) if (x * x + y * y <= radius * radius + 1) disc.push([x, y]);
    for (let it = 0; it < rounds; it++) {
      const out = L.slice();
      for (let y = 0, i = 0; y < H; y++) {
        for (let x = 0; x < W; x++, i++) {
          const me = L[i];
          // deep inside a patch nothing can change
          if (
            L[y * W + Math.max(0, x - radius)] === me && L[y * W + Math.min(W - 1, x + radius)] === me &&
            L[Math.max(0, y - radius) * W + x] === me && L[Math.min(H - 1, y + radius) * W + x] === me
          ) continue;
          const seen = [];
          for (const [dx, dy] of disc) {
            // off the edge, mirror back in, so borders meet the panel edge squarely
            let a = x + dx, b = y + dy;
            if (a < 0) a = -a - 1;
            if (b < 0) b = -b - 1;
            if (a >= W) a = 2 * W - 1 - a;
            if (b >= H) b = 2 * H - 1 - b;
            if (a < 0 || b < 0 || a >= W || b >= H) continue;
            const l = L[b * W + a];
            if (count[l]++ === 0) seen.push(l);
          }
          let best = me;
          for (const l of seen) if (count[l] > count[best]) best = l;
          for (const l of seen) count[l] = 0;
          out[i] = best;
        }
      }
      L = out;
    }
    return L;
  }

  /** Follow the borders between patches and turn them into smooth lines. */
  function trace(L, W, H, S, style) {
    const V = (x, y) => y * (W + 1) + x;
    const adj = new Map();
    const link = (a, b) => {
      for (const [p, q] of [[a, b], [b, a]]) {
        const l = adj.get(p);
        if (l) l.push(q);
        else adj.set(p, [q]);
      }
    };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (x < W - 1 && L[i] !== L[i + 1]) link(V(x + 1, y), V(x + 1, y + 1));
        if (y < H - 1 && L[i] !== L[i + W]) link(V(x, y + 1), V(x + 1, y + 1));
      }
    }
    // smooth the whole net at once so junctions settle into natural angles
    const ids = Array.from(adj.keys());
    const index = new Map(ids.map((v, i) => [v, i]));
    let X = new Float64Array(ids.length), Y = new Float64Array(ids.length);
    ids.forEach((v, i) => {
      X[i] = v % (W + 1);
      Y[i] = (v / (W + 1)) | 0;
    });
    const side = ids.map((v) => {
      const x = v % (W + 1), y = (v / (W + 1)) | 0;
      return (x === 0 || x === W ? 1 : 0) | (y === 0 || y === H ? 2 : 0);
    });
    const nb = ids.map((v) => adj.get(v).map((q) => index.get(q)));
    const rounds = Math.round(10 + S * 3);
    for (let it = 0; it < rounds; it++) {
      const nx = new Float64Array(ids.length), ny = new Float64Array(ids.length);
      for (let i = 0; i < ids.length; i++) {
        let sx = 0, sy = 0;
        for (const j of nb[i]) {
          sx += X[j];
          sy += Y[j];
        }
        const k = nb[i].length;
        nx[i] = side[i] & 1 ? X[i] : X[i] * 0.5 + (sx / k) * 0.5;
        ny[i] = side[i] & 2 ? Y[i] : Y[i] * 0.5 + (sy / k) * 0.5;
      }
      X = nx;
      Y = ny;
    }
    const isNode = (i) => nb[i].length !== 2;
    const used = new Set();
    const ek = (a, b) => (a < b ? a * 67108864 + b : b * 67108864 + a);
    const chains = [];
    const walk = (i, j) => {
      const c = [i, j];
      used.add(ek(i, j));
      while (!isNode(j) && j !== c[0]) {
        const k = nb[j][0] === c[c.length - 2] ? nb[j][1] : nb[j][0];
        if (used.has(ek(j, k))) break;
        used.add(ek(j, k));
        c.push(k);
        j = k;
      }
      return c;
    };
    for (let i = 0; i < ids.length; i++) if (isNode(i)) for (const j of nb[i]) if (!used.has(ek(i, j))) chains.push(walk(i, j));
    for (let i = 0; i < ids.length; i++) for (const j of nb[i]) if (!used.has(ek(i, j))) chains.push(walk(i, j));

    const tol = style === 'straight' ? Math.max(0.9, S * 0.17) : Math.max(0.5, S * 0.06);
    return chains.map((c) => {
      const pts = c.map((i) => [X[i], Y[i]]);
      const loop = c[0] === c[c.length - 1];
      let s;
      if (loop) {
        const m = pts.length >> 1;
        s = G.simplify(pts.slice(0, m + 1), tol).concat(G.simplify(pts.slice(m), tol).slice(1));
      } else s = G.simplify(pts, tol);
      // a line that meets the panel edge runs just past it, so it always connects
      const ext = (i) => [
        X[i] + (side[i] & 1 ? (X[i] ? 0.5 : -0.5) : 0),
        Y[i] + (side[i] & 2 ? (Y[i] ? 0.5 : -0.5) : 0),
      ];
      const line = style === 'straight' ? s : flow(s, loop);
      if (side[c[0]]) line.unshift(ext(c[0]));
      if (side[c[c.length - 1]]) line.push(ext(c[c.length - 1]));
      return line;
    });
  }

  /** A flowing curve through points, keeping true corners as corners. */
  function flow(p, loop) {
    if (p.length < 3) return p;
    const n = p.length;
    const sharp = (i) => {
      if (i === 0 || i === n - 1) return !loop;
      const a = Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0]);
      const b = Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0]);
      let d = Math.abs(a - b);
      if (d > Math.PI) d = 2 * Math.PI - d;
      return d > 1.15;
    };
    const at = (i) => (loop ? p[(i + (n - 1)) % (n - 1)] : p[Math.max(0, Math.min(n - 1, i))]);
    const out = [p[0]];
    for (let i = 0; i < n - 1; i++) {
      const b = p[i], c = p[i + 1];
      const a = sharp(i) ? b : at(i - 1), d = sharp(i + 1) ? c : at(i + 2);
      const len = Math.hypot(c[0] - b[0], c[1] - b[1]);
      // tangents limited by this span's length, so curves never loop back
      const tan = (u, v, w) => {
        const tx = w[0] - u[0], ty = w[1] - u[1], l = Math.hypot(tx, ty) || 1;
        return [(tx / l) * len, (ty / l) * len];
      };
      const m0 = tan(a, b, c), m1 = tan(b, c, d);
      const steps = Math.max(2, Math.min(14, Math.ceil(len / 1.2)));
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, t2 = t * t, t3 = t2 * t;
        const h0 = 2 * t3 - 3 * t2 + 1, h1 = t3 - 2 * t2 + t, h2 = -2 * t3 + 3 * t2, h3 = t3 - t2;
        out.push([h0 * b[0] + h1 * m0[0] + h2 * c[0] + h3 * m1[0], h0 * b[1] + h1 * m0[1] + h2 * c[1] + h3 * m1[1]]);
      }
    }
    return out;
  }

  /** Average colour of the photo under a polygon given in pixels. */
  function colorUnder(lab, W, H, pts) {
    const b = G.bbox(pts);
    let l = 0, a = 0, c = 0, n = 0;
    const y0 = Math.max(0, Math.floor(b.y0)), y1 = Math.min(H - 1, Math.ceil(b.y1));
    for (let y = y0; y <= y1; y++) {
      const yc = y + 0.5;
      const xs = [];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const p = pts[i], q = pts[j];
        if (p[1] > yc !== q[1] > yc) xs.push(((q[0] - p[0]) * (yc - p[1])) / (q[1] - p[1]) + p[0]);
      }
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(W - 1, xs[k + 1] - 0.5); x++) {
          const o = (y * W + x) * 3;
          l += lab[o];
          a += lab[o + 1];
          c += lab[o + 2];
          n++;
        }
      }
    }
    if (!n) {
      const x = Math.max(0, Math.min(W - 1, Math.floor((b.x0 + b.x1) / 2)));
      const y = Math.max(0, Math.min(H - 1, Math.floor((b.y0 + b.y1) / 2)));
      const o = (y * W + x) * 3;
      return { lab: [lab[o], lab[o + 1], lab[o + 2]], n: 1 };
    }
    return { lab: [l / n, a / n, c / n], n };
  }

  /**
   * img: {data, width, height} already cropped to the design area.
   * box: where that area sits, in inches.
   */
  function photoSource(img, box, need, opt) {
    const W = img.width, H = img.height;
    const px = W / box.w, py = H / box.h;
    const lab = denoise(toLab(img), W, H);
    const cell = resolution(box.w, box.h, need).cell;
    const S = Math.max(4, cell * px);
    // the patches do not depend on how many pieces are wanted, so keep them
    const first = patches(lab, W, H, S, 40 - 30 * opt.follow);
    const tiny = (need * px) ** 2 * 1.15;
    const linesFor = (count) => {
      let L = join(lab, { label: first.label.slice(), count: first.count }, W, H, Math.max(1, count), tiny);
      L = settle(L, W, H, Math.max(2, Math.round(S * 0.55)), 5);
      L = connect(L, W, H, tiny / 3).label;
      const size = Math.min(S * 2, Math.sqrt((W * H) / count));
      return trace(L, W, H, size, opt.style).map((l) => l.map((p) => [box.x0 + p[0] / px, box.y0 + p[1] / py]));
    };
    return {
      linesFor,
      most: first.count,
      colorOf: (pts) => colorUnder(lab, W, H, pts.map((p) => [(p[0] - box.x0) * px, (p[1] - box.y0) * py])),
    };
  }

  SG.photo = { resolution, photoSource };
})(typeof globalThis !== 'undefined' ? globalThis : this);
