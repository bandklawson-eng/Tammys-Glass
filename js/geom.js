/*
 * Geometry core.
 *
 * Every design, whether it comes from a formula or a photo, is first a loose
 * bag of lines. This file turns that bag into a proper map: all crossings are
 * found, dead-end lines are removed, and every enclosed area becomes one piece.
 * Because neighbours are built from the same lines, pieces can never overlap
 * or leave holes.
 *
 * All coordinates are inches, x to the right, y down.
 */
(function (root) {
  'use strict';
  const SG = (root.SG = root.SG || {});
  const EPS = 1e-4; // points closer than this are the same point

  // ---------------------------------------------------------------- basics

  function area(pts) {
    let s = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      s += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
    }
    return s / 2;
  }

  function perimeter(pts) {
    let s = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      s += Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]);
    }
    return s;
  }

  function bbox(pts) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) {
      if (p[0] < x0) x0 = p[0];
      if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1];
      if (p[1] > y1) y1 = p[1];
    }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  }

  function inside(pts, x, y) {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }

  function segDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const l = dx * dx + dy * dy;
    let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(px - ax - t * dx, py - ay - t * dy);
  }

  /** Distance to the outline: positive inside, negative outside. */
  function signedDist(pts, x, y) {
    let d = Infinity;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const e = segDist(x, y, pts[i][0], pts[i][1], pts[j][0], pts[j][1]);
      if (e < d) d = e;
    }
    return inside(pts, x, y) ? d : -d;
  }

  function hull(points) {
    const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 4) return p;
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) {
      while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
      lo.push(q);
    }
    for (let i = p.length - 1; i >= 0; i--) {
      const q = p[i];
      while (up.length > 1 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
      up.push(q);
    }
    lo.pop();
    up.pop();
    return lo.concat(up);
  }

  /** Centre and radius of the largest circle that fits inside a polygon. */
  function innerCircle(pts, precision) {
    const eps = precision || 0.002;
    const b = bbox(pts);
    const size = Math.min(b.w, b.h);
    if (!(size > 0)) return { x: b.x0, y: b.y0, r: 0 };
    let h = size / 2;
    const heap = [];
    const push = (x, y, hh) => {
      const d = signedDist(pts, x, y);
      const c = { x, y, h: hh, d, max: d + hh * Math.SQRT2 };
      let i = heap.length;
      heap.push(c);
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (heap[p].max >= c.max) break;
        heap[i] = heap[p];
        i = p;
      }
      heap[i] = c;
      return c;
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        let i = 0;
        for (;;) {
          let k = 2 * i + 1;
          if (k >= heap.length) break;
          if (k + 1 < heap.length && heap[k + 1].max > heap[k].max) k++;
          if (heap[k].max <= last.max) break;
          heap[i] = heap[k];
          i = k;
        }
        heap[i] = last;
      }
      return top;
    };
    // area centroid is usually an excellent first guess
    let cx = 0, cy = 0, a = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const f = pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
      cx += (pts[j][0] + pts[i][0]) * f;
      cy += (pts[j][1] + pts[i][1]) * f;
      a += f * 3;
    }
    let best = { x: b.x0 + b.w / 2, y: b.y0 + b.h / 2 };
    best.d = signedDist(pts, best.x, best.y);
    if (Math.abs(a) > 1e-12) {
      const d = signedDist(pts, cx / a, cy / a);
      if (d > best.d) best = { x: cx / a, y: cy / a, d };
    }
    for (let x = b.x0; x < b.x1; x += size) {
      for (let y = b.y0; y < b.y1; y += size) push(x + h, y + h, h);
    }
    let guard = 0;
    while (heap.length && guard++ < 4000) {
      const c = pop();
      if (c.max - best.d <= eps) break;
      if (c.d > best.d) best = c;
      h = c.h / 2;
      push(c.x - h, c.y - h, h);
      push(c.x + h, c.y - h, h);
      push(c.x - h, c.y + h, h);
      push(c.x + h, c.y + h, h);
    }
    return { x: best.x, y: best.y, r: Math.max(0, best.d) };
  }

  // -------------------------------------------------- offsetting (Clipper)

  const SCALE = 1e5;
  /** Grow (d > 0) or shrink (d < 0) a polygon. Returns polygons, largest first. */
  function offset(pts, d, round) {
    const C = root.ClipperLib;
    let path = pts.map((p) => ({ X: Math.round(p[0] * SCALE), Y: Math.round(p[1] * SCALE) }));
    if (!C.Clipper.Orientation(path)) path = path.reverse();
    const co = new C.ClipperOffset(2.5, 0.001 * SCALE);
    co.AddPath(path, round ? C.JoinType.jtRound : C.JoinType.jtMiter, C.EndType.etClosedPolygon);
    const out = new C.Paths();
    co.Execute(out, d * SCALE);
    return out
      .map((q) => q.map((p) => [p.X / SCALE, p.Y / SCALE]))
      .filter((q) => q.length > 2)
      .sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)));
  }

  function intersectArea(a, b) {
    const C = root.ClipperLib;
    const conv = (pts) => pts.map((p) => ({ X: Math.round(p[0] * SCALE), Y: Math.round(p[1] * SCALE) }));
    const c = new C.Clipper();
    c.AddPath(conv(a), C.PolyType.ptSubject, true);
    c.AddPath(conv(b), C.PolyType.ptClip, true);
    const out = new C.Paths();
    c.Execute(C.ClipType.ctIntersection, out, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
    let s = 0;
    for (const q of out) s += C.Clipper.Area(q);
    return Math.abs(s) / SCALE / SCALE;
  }

  // ------------------------------------------------------------ line soup -> map

  class VertexPool {
    constructor() {
      this.x = [];
      this.y = [];
      this.map = new Map();
    }
    key(ix, iy) {
      return (ix + 4194304) * 16777216 + (iy + 4194304);
    }
    add(x, y) {
      const c = 2 * EPS;
      const ix = Math.floor(x / c), iy = Math.floor(y / c);
      for (let i = ix - 1; i <= ix + 1; i++) {
        for (let j = iy - 1; j <= iy + 1; j++) {
          const l = this.map.get(this.key(i, j));
          if (l) for (const v of l) if (Math.hypot(this.x[v] - x, this.y[v] - y) < EPS) return v;
        }
      }
      const id = this.x.length;
      this.x.push(x);
      this.y.push(y);
      const k = this.key(ix, iy);
      const l = this.map.get(k);
      if (l) l.push(id);
      else this.map.set(k, [id]);
      return id;
    }
  }

  /** Split all segments [[x1,y1,x2,y2], ...] wherever they touch or cross. */
  function planarize(segs) {
    let pool, edges;
    for (let pass = 0; pass < 8; pass++) {
      const n = segs.length;
      let total = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const s of segs) {
        total += Math.hypot(s[2] - s[0], s[3] - s[1]);
        x0 = Math.min(x0, s[0], s[2]);
        x1 = Math.max(x1, s[0], s[2]);
        y0 = Math.min(y0, s[1], s[3]);
        y1 = Math.max(y1, s[1], s[3]);
      }
      const cell = Math.max((total / Math.max(1, n)) * 1.2, Math.max(x1 - x0, y1 - y0) / 400, 0.01);
      const cols = Math.ceil((x1 - x0) / cell) + 3;
      const grid = new Map();
      const pad = 2 * EPS;
      for (let i = 0; i < n; i++) {
        let [ax, ay, bx, by] = segs[i];
        if (ax > bx) [ax, ay, bx, by] = [bx, by, ax, ay];
        const c0 = Math.floor((ax - pad - x0) / cell), c1 = Math.floor((bx + pad - x0) / cell);
        for (let c = c0; c <= c1; c++) {
          let ya, yb;
          if (bx - ax < 1e-9) {
            ya = Math.min(ay, by);
            yb = Math.max(ay, by);
          } else {
            const u = Math.max(ax, Math.min(bx, x0 + c * cell - pad));
            const v = Math.max(ax, Math.min(bx, x0 + (c + 1) * cell + pad));
            const yu = ay + ((by - ay) * (u - ax)) / (bx - ax);
            const yv = ay + ((by - ay) * (v - ax)) / (bx - ax);
            ya = Math.min(yu, yv);
            yb = Math.max(yu, yv);
          }
          const r0 = Math.floor((ya - pad - y0) / cell), r1 = Math.floor((yb + pad - y0) / cell);
          for (let r = r0; r <= r1; r++) {
            const k = (r + 1) * cols + c + 1;
            const l = grid.get(k);
            if (l) l.push(i);
            else grid.set(k, [i]);
          }
        }
      }
      const cuts = new Array(n).fill(null);
      let found = 0;
      const addCut = (i, t, x, y) => {
        (cuts[i] || (cuts[i] = [])).push([t, x, y]);
        found++;
      };
      // a segment end lying on the body of another segment
      const touch = (i, x, y) => {
        const s = segs[i];
        const dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy;
        if (l2 < EPS * EPS) return;
        const t = ((x - s[0]) * dx + (y - s[1]) * dy) / l2;
        if (t <= 0 || t >= 1) return;
        if (Math.hypot(x - s[0], y - s[1]) < EPS || Math.hypot(x - s[2], y - s[3]) < EPS) return;
        if (Math.hypot(x - s[0] - t * dx, y - s[1] - t * dy) < EPS) addCut(i, t, x, y);
      };
      for (const l of grid.values()) {
        for (let a = 0; a < l.length; a++) {
          const s = segs[l[a]];
          for (let b = a + 1; b < l.length; b++) {
            const q = segs[l[b]];
            if (
              Math.max(s[0], s[2]) + EPS < Math.min(q[0], q[2]) || Math.max(q[0], q[2]) + EPS < Math.min(s[0], s[2]) ||
              Math.max(s[1], s[3]) + EPS < Math.min(q[1], q[3]) || Math.max(q[1], q[3]) + EPS < Math.min(s[1], s[3])
            ) continue;
            touch(l[a], q[0], q[1]);
            touch(l[a], q[2], q[3]);
            touch(l[b], s[0], s[1]);
            touch(l[b], s[2], s[3]);
            const rx = s[2] - s[0], ry = s[3] - s[1], ux = q[2] - q[0], uy = q[3] - q[1];
            const den = rx * uy - ry * ux;
            if (Math.abs(den) < 1e-14) continue;
            const t = ((q[0] - s[0]) * uy - (q[1] - s[1]) * ux) / den;
            const u = ((q[0] - s[0]) * ry - (q[1] - s[1]) * rx) / den;
            if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
            const x = s[0] + t * rx, y = s[1] + t * ry;
            const nearS = Math.min(Math.hypot(x - s[0], y - s[1]), Math.hypot(x - s[2], y - s[3])) < EPS;
            const nearQ = Math.min(Math.hypot(x - q[0], y - q[1]), Math.hypot(x - q[2], y - q[3])) < EPS;
            if (!nearS) addCut(l[a], t, x, y);
            if (!nearQ) addCut(l[b], u, x, y);
          }
        }
      }
      pool = new VertexPool();
      edges = [];
      const seen = new Set();
      for (let i = 0; i < n; i++) {
        const s = segs[i];
        const chain = [pool.add(s[0], s[1])];
        if (cuts[i]) {
          cuts[i].sort((p, q) => p[0] - q[0]);
          for (const c of cuts[i]) chain.push(pool.add(c[1], c[2]));
        }
        chain.push(pool.add(s[2], s[3]));
        for (let k = 1; k < chain.length; k++) {
          const a = Math.min(chain[k - 1], chain[k]), b = Math.max(chain[k - 1], chain[k]);
          if (a === b) continue;
          const key = a * 67108864 + b;
          if (seen.has(key)) continue;
          seen.add(key);
          edges.push([a, b]);
        }
      }
      if (!found) break;
      segs = edges.map(([a, b]) => [pool.x[a], pool.y[a], pool.x[b], pool.y[b]]);
    }
    return { x: pool.x, y: pool.y, edges };
  }

  /** Remove lines that dead-end inside a piece. */
  function prune(map) {
    const deg = new Int32Array(map.x.length);
    const at = new Map();
    map.edges.forEach(([a, b], i) => {
      deg[a]++;
      deg[b]++;
      for (const v of [a, b]) {
        const l = at.get(v);
        if (l) l.push(i);
        else at.set(v, [i]);
      }
    });
    const dead = new Uint8Array(map.edges.length);
    const stack = [];
    for (let v = 0; v < deg.length; v++) if (deg[v] === 1) stack.push(v);
    while (stack.length) {
      const v = stack.pop();
      if (deg[v] !== 1) continue;
      for (const e of at.get(v)) {
        if (dead[e]) continue;
        dead[e] = 1;
        const [a, b] = map.edges[e];
        deg[a]--;
        deg[b]--;
        const w = a === v ? b : a;
        if (deg[w] === 1) stack.push(w);
      }
    }
    map.edges = map.edges.filter((_, i) => !dead[i]);
    return map;
  }

  /** Walk around every enclosed area. */
  function faces(map) {
    const { x, y, edges } = map;
    const nh = edges.length * 2;
    const from = (h) => edges[h >> 1][h & 1];
    const to = (h) => edges[h >> 1][1 - (h & 1)];
    const out = new Array(x.length);
    for (let h = 0; h < nh; h++) {
      const v = from(h);
      (out[v] || (out[v] = [])).push(h);
    }
    const pos = new Int32Array(nh);
    const ang = new Float64Array(nh);
    for (let h = 0; h < nh; h++) ang[h] = Math.atan2(y[to(h)] - y[from(h)], x[to(h)] - x[from(h)]);
    for (const l of out) {
      if (!l) continue;
      l.sort((a, b) => ang[a] - ang[b]);
      l.forEach((h, i) => (pos[h] = i));
    }
    const faceOf = new Int32Array(nh).fill(-1);
    const list = [], outer = [];
    for (let h0 = 0; h0 < nh; h0++) {
      if (faceOf[h0] !== -1) continue;
      const hs = [];
      let h = h0;
      do {
        hs.push(h);
        faceOf[h] = -2;
        const l = out[to(h)];
        h = l[(pos[h ^ 1] - 1 + l.length) % l.length];
      } while (h !== h0);
      const pts = hs.map((k) => [x[from(k)], y[from(k)]]);
      const a = area(pts);
      const f = { half: hs, verts: hs.map(from), pts, area: a };
      if (a > 0) {
        f.id = list.length;
        for (const k of hs) faceOf[k] = f.id;
        list.push(f);
      } else outer.push(f);
    }
    return { faces: list, outer, faceOf };
  }

  /** Where does a ray first meet a line that `skip` does not reject? */
  function castRay(map, px, py, dx, dy, skip) {
    let best = Infinity;
    for (const [a, b] of map.edges) {
      if (skip && skip(a, b)) continue;
      const ax = map.x[a], ay = map.y[a], ex = map.x[b] - ax, ey = map.y[b] - ay;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((ax - px) * ey - (ay - py) * ex) / den;
      const u = ((ax - px) * dy - (ay - py) * dx) / den;
      if (t > 5 * EPS && t < best && u >= -1e-9 && u <= 1 + 1e-9) best = t;
    }
    return best < Infinity ? [px + dx * best, py + dy * best] : null;
  }

  /**
   * A ring cannot be cut from glass, so any piece that fully surrounds another
   * gets break lines running from the inner piece out to its edge.
   */
  function bridgeIslands(map) {
    for (let guard = 0; guard < 30; guard++) {
      const f = faces(map);
      const extra = [];
      if (f.outer.length > 1) {
        // the component with the biggest outline is the panel itself
        const sorted = f.outer.slice().sort((a, b) => a.area - b.area);
        const parent = Array.from({ length: map.x.length }, (_, i) => i);
        const find = (i) => {
          while (parent[i] !== i) i = parent[i] = parent[parent[i]];
          return i;
        };
        for (const [a, b] of map.edges) parent[find(a)] = find(b);
        for (const o of sorted.slice(1)) {
          const comp = find(o.verts[0]);
          let l = o.verts[0], r = l;
          for (const v of o.verts) {
            if (map.x[v] < map.x[l]) l = v;
            if (map.x[v] > map.x[r]) r = v;
          }
          const skip = (a) => find(a) === comp;
          for (const [v, d] of [[l, -1], [r, 1]]) {
            const hit = castRay(map, map.x[v], map.y[v], d, 0, skip);
            if (hit) extra.push([map.x[v], map.y[v], hit[0], hit[1]]);
          }
        }
      } else {
        // a piece that wraps an island joined to its edge at a single point
        for (const face of f.faces) {
          const seen = new Map();
          for (let i = 0; i < face.verts.length; i++) {
            const v = face.verts[i];
            if (seen.has(v)) {
              const sub = face.verts.slice(seen.get(v) + 1, i);
              const rest = face.verts.slice(i + 1).concat(face.verts.slice(0, seen.get(v)));
              // the island is the loop that winds the other way
              const A = area([v, ...sub].map((k) => [map.x[k], map.y[k]]));
              const isl = A < 0 ? sub : rest;
              let far = isl[0], fd = -1;
              for (const k of isl) {
                const d = Math.hypot(map.x[k] - map.x[v], map.y[k] - map.y[v]);
                if (d > fd) {
                  fd = d;
                  far = k;
                }
              }
              if (fd > EPS) {
                const dx = (map.x[far] - map.x[v]) / fd, dy = (map.y[far] - map.y[v]) / fd;
                const hit = castRay(map, map.x[far], map.y[far], dx, dy, (a, b) => a === far || b === far);
                if (hit) extra.push([map.x[far], map.y[far], hit[0], hit[1]]);
              }
              break;
            }
            seen.set(v, i);
          }
        }
      }
      if (!extra.length) return map;
      const before = map.edges.length;
      map = prune(planarize(toSegs(map).concat(extra)));
      if (map.edges.length <= before) return map;
    }
    return map;
  }

  function toSegs(map) {
    return map.edges.map(([a, b]) => [map.x[a], map.y[a], map.x[b], map.y[b]]);
  }

  function polySegs(lines) {
    const out = [];
    for (const l of lines) {
      const pts = l.pts || l;
      for (let i = 1; i < pts.length; i++) out.push([pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]]);
      if (l.closed && pts.length > 2) {
        const a = pts[pts.length - 1], b = pts[0];
        out.push([a[0], a[1], b[0], b[1]]);
      }
    }
    return out;
  }

  /** Keep only the lines inside an outline, plus the outline itself. */
  function clipTo(segs, outline) {
    const b = bbox(outline);
    const near = segs.filter(
      (s) =>
        Math.max(s[0], s[2]) >= b.x0 - EPS && Math.min(s[0], s[2]) <= b.x1 + EPS &&
        Math.max(s[1], s[3]) >= b.y0 - EPS && Math.min(s[1], s[3]) <= b.y1 + EPS
    );
    const map = planarize(near.concat(polySegs([{ pts: outline, closed: true }])));
    map.edges = map.edges.filter(
      ([p, q]) => signedDist(outline, (map.x[p] + map.x[q]) / 2, (map.y[p] + map.y[q]) / 2) > -3 * EPS
    );
    return map;
  }

  /** Points along an arc, close enough that the flat bits are under 0.002 in. */
  function arc(cx, cy, r, a0, a1) {
    const step = r > 0.01 ? Math.min(0.35, 2 * Math.sqrt((2 * 0.0015) / r)) : 0.35;
    const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / step));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
    return pts;
  }

  /** Points along any curve f(u), u from 0 to 1. */
  function curve(f, n) {
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push(f(i / n));
    return pts;
  }

  function simplify(pts, tol) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let m = -1, d = tol;
      for (let i = a + 1; i < b; i++) {
        const e = segDist(pts[i][0], pts[i][1], pts[a][0], pts[a][1], pts[b][0], pts[b][1]);
        if (e > d) {
          d = e;
          m = i;
        }
      }
      if (m > 0) {
        keep[m] = 1;
        stack.push([a, m], [m, b]);
      }
    }
    return pts.filter((_, i) => keep[i]);
  }

  /** Voronoi cells (areas closest to each point), clipped to a box. */
  function voronoi(sites, box) {
    const n = sites.length;
    const cell = Math.sqrt(((box.x1 - box.x0) * (box.y1 - box.y0)) / Math.max(1, n)) * 1.4;
    const grid = new Map();
    const gx = (x) => Math.floor((x - box.x0) / cell), gy = (y) => Math.floor((y - box.y0) / cell);
    sites.forEach((s, i) => {
      const k = gx(s[0]) + ',' + gy(s[1]);
      const l = grid.get(k);
      if (l) l.push(i);
      else grid.set(k, [i]);
    });
    const span = Math.ceil(Math.max(box.x1 - box.x0, box.y1 - box.y0) / cell) + 2;
    return sites.map((s, i) => {
      let poly = [[box.x0, box.y0], [box.x1, box.y0], [box.x1, box.y1], [box.x0, box.y1]];
      const cx = gx(s[0]), cy = gy(s[1]);
      for (let ring = 0; ring <= span; ring++) {
        let far = 0;
        for (const p of poly) far = Math.max(far, Math.hypot(p[0] - s[0], p[1] - s[1]));
        if ((ring - 1) * cell > 2 * far) break;
        const near = [];
        for (let a = cx - ring; a <= cx + ring; a++) {
          for (let b = cy - ring; b <= cy + ring; b++) {
            if (Math.max(Math.abs(a - cx), Math.abs(b - cy)) !== ring) continue;
            const l = grid.get(a + ',' + b);
            if (l) for (const j of l) if (j !== i) near.push(j);
          }
        }
        near.sort((p, q) => Math.hypot(sites[p][0] - s[0], sites[p][1] - s[1]) - Math.hypot(sites[q][0] - s[0], sites[q][1] - s[1]));
        for (const j of near) {
          const q = sites[j];
          const nx = q[0] - s[0], ny = q[1] - s[1];
          if (nx * nx + ny * ny < 1e-12) continue;
          const c = (q[0] * q[0] + q[1] * q[1] - s[0] * s[0] - s[1] * s[1]) / 2;
          const res = [];
          for (let k = 0; k < poly.length; k++) {
            const A = poly[k], B = poly[(k + 1) % poly.length];
            const da = c - A[0] * nx - A[1] * ny, db = c - B[0] * nx - B[1] * ny;
            if (da >= 0) res.push(A);
            if (da >= 0 !== db >= 0) {
              const t = da / (da - db);
              res.push([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t]);
            }
          }
          poly = res;
          if (poly.length < 3) break;
        }
        if (poly.length < 3) break;
      }
      return poly;
    });
  }

  /** Repeatable random numbers, so a design always comes back the same. */
  function rng(seed) {
    let a = (seed * 2654435761) >>> 0 || 1;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  SG.geom = {
    EPS, area, perimeter, bbox, inside, segDist, signedDist, hull, innerCircle, offset, intersectArea,
    planarize, prune, faces, bridgeIslands, toSegs, polySegs, clipTo, castRay, arc, curve, simplify, voronoi, rng,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
