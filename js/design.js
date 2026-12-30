/*
 * Turns the settings into a finished, buildable design.
 *
 * The smallest-piece rule: a circle as wide as the chosen size must fit inside
 * every piece of glass, measured on the shape as it will actually be cut.
 * Anything smaller is joined to a neighbour until every piece passes.
 */
(function (root) {
  'use strict';
  const SG = (root.SG = root.SG || {});
  const G = SG.geom, C = SG.colors;

  const METHODS = {
    // gap: space between two pieces of glass. edge: finished edge to glass. line: what you see.
    foil: { label: 'Copper foil', gap: 1 / 32, edge: 1 / 32, line: 1 / 8 },
    lead: { label: 'Lead came', gap: 1 / 16, edge: 5 / 32, line: 1 / 4 },
  };
  const MAX_PIECES = 2500;

  function defaults() {
    return {
      v: 1, name: 'My stained glass', W: 12, H: 16, shape: 'rect',
      method: 'foil', gap: METHODS.foil.gap, edge: METHODS.foil.edge, line: METHODS.foil.line,
      minPiece: 0.5, border: 0,
      source: 'pattern',
      pattern: { id: 'rose', size: 1.6, sym: 8, rot: 0, twist: 0, wave: 0.6, seed: 1 },
      photo: { zoom: 1, x: 0.5, y: 0.5, turn: 0, pieces: 150, follow: 0.7, style: 'curved', bright: 0, contrast: 0.1, sat: 0.25 },
      nColors: 6, palette: 'cathedral', layout: 'pattern', custom: {}, paint: [],
      print: { paper: 'letter', roll: 24, tint: true, tips: true },
    };
  }

  /** The finished outside shape, in inches from the top left corner. */
  function outline(shape, W, H) {
    if (shape === 'oval') {
      const n = 4 * Math.ceil(Math.PI / 4 / Math.sqrt(0.003 / Math.max(W, H)) / 2 + 12);
      const pts = [];
      for (let i = 0; i < n; i++) {
        const a = (i * 2 * Math.PI) / n;
        pts.push([W / 2 + (W / 2) * Math.cos(a), H / 2 + (H / 2) * Math.sin(a)]);
      }
      return pts;
    }
    if (shape === 'arch') {
      const r = W / 2, k = Math.min(1, H / 2 / r); // a flatter top when the panel is wide
      const top = G.arc(0, 0, r, Math.PI, 2 * Math.PI).map((p) => [r + p[0], r * k + p[1] * k]);
      return [[0, H], ...top, [W, H]];
    }
    return [[0, 0], [W, 0], [W, H], [0, H]];
  }

  // ------------------------------------------------------------ piece clean-up

  function pockets(pts) {
    // how deeply the outline curves inward, compared with the opening
    const h = G.hull(pts);
    const on = new Set(h.map((p) => p[0] + ',' + p[1]));
    const start = pts.findIndex((p) => on.has(p[0] + ',' + p[1]));
    let worst = null, run = [], from = pts[start], notches = 0;
    for (let k = 1; k <= pts.length; k++) {
      const p = pts[(start + k) % pts.length];
      if (!on.has(p[0] + ',' + p[1])) {
        run.push(p);
        continue;
      }
      if (run.length) {
        const mouth = Math.hypot(p[0] - from[0], p[1] - from[1]);
        let deep = 0;
        for (const q of run) {
          const d = G.segDist(q[0], q[1], from[0], from[1], p[0], p[1]);
          const ratio = d / Math.max(mouth, 1e-6);
          if (!worst || d * ratio > worst.d * worst.ratio) worst = { d, ratio, at: q };
          if (ratio > 0.2) deep = Math.max(deep, d);
        }
        if (deep > 0.14) notches++;
      }
      run = [];
      from = p;
    }
    return { worst, notches, corner: innerCorner(pts), solid: Math.abs(G.area(pts)) / Math.max(1e-9, Math.abs(G.area(h))) };
  }

  /** The outline with tiny steps removed, so a gentle curve does not look like corners. */
  function plain(pts, tol) {
    if (pts.length <= 8) return pts;
    const half = pts.length >> 1;
    return G.simplify(pts.slice(0, half + 1), tol).concat(G.simplify(pts.slice(half).concat([pts[0]]), tol).slice(1, -1));
  }
  /** How sharply the outline turns inward at each corner, in radians. */
  function inwardTurns(pts, leg, fn) {
    const s = plain(pts, 0.012);
    for (let i = 0; i < s.length; i++) {
      const a = s[(i + s.length - 1) % s.length], b = s[i], c = s[(i + 1) % s.length];
      const u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
      if (Math.min(Math.hypot(u[0], u[1]), Math.hypot(v[0], v[1])) < leg) continue;
      const t = -Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
      if (t > 0) fn(t, b);
    }
  }
  /** An L-shaped inside corner cannot be scored and broken by hand. */
  function innerCorner(pts) {
    let best = null, most = 1.15;
    inwardTurns(pts, 0.3, (t, at) => {
      if (t > most) {
        most = t;
        best = at;
      }
    });
    return best;
  }

  const isHard = (k) => !!(k.solid < 0.74 || k.notches > 2 || k.corner || (k.worst && k.worst.d > 0.14 && k.worst.ratio > 0.42));

  /** Best straight cut that turns one awkward piece into two easy ones. */
  function splitLine(pts, need) {
    const k = pockets(pts);
    if (!isHard(k) || !k.worst) return null;
    const p = k.corner || k.worst.at;
    const per = G.perimeter(pts);
    const targets = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const n = Math.max(1, Math.round(l / (per / 70)));
      for (let j = 0; j < n; j++) targets.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n, i]);
    }
    const pi = pts.indexOf(p);
    const cands = [];
    for (const t of targets) {
      const len = Math.hypot(t[0] - p[0], t[1] - p[1]);
      if (len < need) continue;
      if (!G.inside(pts, p[0] + (t[0] - p[0]) * 0.02, p[1] + (t[1] - p[1]) * 0.02)) continue;
      let hit = false;
      for (let i = 0; i < pts.length && !hit; i++) {
        if (i === pi || (i + 1) % pts.length === pi) continue;
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const d1 = (t[0] - p[0]) * (a[1] - p[1]) - (t[1] - p[1]) * (a[0] - p[0]);
        const d2 = (t[0] - p[0]) * (b[1] - p[1]) - (t[1] - p[1]) * (b[0] - p[0]);
        if (d1 > 0 === d2 > 0) continue;
        const u = ((a[0] - p[0]) * (b[1] - a[1]) - (a[1] - p[1]) * (b[0] - a[0])) /
          ((t[0] - p[0]) * (b[1] - a[1]) - (t[1] - p[1]) * (b[0] - a[0]));
        if (u > 1e-6 && u < 1 - 1e-6) hit = true;
      }
      if (hit) continue;
      const A = [], B = [];
      for (let i = pi; ; i = (i + 1) % pts.length) {
        A.push(pts[i]);
        if (i === t[2]) break;
      }
      A.push([t[0], t[1]]);
      B.push([t[0], t[1]]);
      for (let i = (t[2] + 1) % pts.length; ; i = (i + 1) % pts.length) {
        B.push(pts[i]);
        if (i === pi) break;
      }
      if (A.length < 3 || B.length < 3) continue;
      const round = (q) => (4 * Math.PI * Math.abs(G.area(q))) / G.perimeter(q) ** 2;
      const ka = pockets(A), kb = pockets(B);
      const score = Math.min(ka.solid, kb.solid) + 0.6 * Math.min(round(A), round(B)) - (isHard(ka) ? 0.15 : 0) - (isHard(kb) ? 0.15 : 0);
      cands.push({ t, A, B, score });
    }
    cands.sort((a, b) => b.score - a.score);
    for (const c of cands.slice(0, 14)) {
      if (G.innerCircle(c.A, 0.01).r > need / 2 && G.innerCircle(c.B, 0.01).r > need / 2) return [p[0], p[1], c.t[0], c.t[1]];
    }
    return null;
  }

  /** Join every piece that breaks the smallest-piece rule to its best neighbour. */
  function absorb(map, need, gap, info, cache) {
    for (let round = 0; round < 200; round++) {
      const f = G.faces(map);
      const list = f.faces;
      if (list.length < 2) return { map, f };
      const small = [];
      for (const q of list) {
        const key = q.area.toFixed(7) + '|' + q.pts.length + '|' + q.pts.reduce((s, p) => s + p[0] * 3 + p[1] * 7, 0).toFixed(5);
        let c = cache.get(key);
        if (!c) {
          c = G.innerCircle(q.pts, 0.002);
          c.info = info(q.pts, c);
          cache.set(key, c);
        }
        q.c = c;
        if (c.r * 2 < need) small.push(q);
      }
      if (!small.length) return { map, f };
      small.sort((a, b) => a.c.r - b.c.r || a.area - b.area);
      const role = new Map();
      const kill = new Set();
      for (const q of small) {
        if (role.has(q.id)) continue;
        const n = q.half.length;
        const shared = new Map();
        let prev = f.faceOf[q.half[n - 1] ^ 1];
        for (const h of q.half) {
          const o = f.faceOf[h ^ 1];
          const e = map.edges[h >> 1];
          const len = Math.hypot(map.x[e[0]] - map.x[e[1]], map.y[e[0]] - map.y[e[1]]);
          if (o >= 0 && o !== q.id) {
            const s = shared.get(o) || { len: 0, runs: 0 };
            s.len += len;
            if (o !== prev) s.runs++;
            shared.set(o, s);
          }
          prev = o;
        }
        const per = G.perimeter(q.pts);
        let best = null, bs = -Infinity;
        for (const [o, s] of shared) {
          if (role.get(o) === 'gone') continue;
          const t = list[o];
          const hull = Math.abs(G.area(G.hull(q.pts.concat(t.pts))));
          let score = 2 * ((q.area + t.area) / hull) + s.len / per;
          if (s.runs > 1 && s.len < per * 0.98) score -= 3;
          if (q.c.info.zone !== t.c.info.zone) score -= 2;
          if (s.len < gap * 1.7) score -= 4; // joined only at a neck too thin to exist
          if (q.c.info.lab && t.c.info.lab) score -= Math.sqrt(C.dist2(q.c.info.lab, t.c.info.lab)) / 40;
          if (score > bs + 1e-9) {
            bs = score;
            best = o;
          }
        }
        if (best === null) continue;
        role.set(q.id, 'gone');
        role.set(best, 'keep');
        for (const h of q.half) if (f.faceOf[h ^ 1] === best) kill.add(h >> 1);
      }
      if (!kill.size) return { map, f };
      map.edges = map.edges.filter((_, i) => !kill.has(i));
      map = G.bridgeIslands(G.prune(map));
    }
    return { map, f: G.faces(map) };
  }

  /**
   * If taking off the gap would make a piece fall apart at a narrow neck, find
   * the shortest line across that neck so the two sides become separate pieces.
   */
  function neckLine(pts, gap) {
    const parts = G.offset(pts, -gap / 2);
    if (parts.length < 2 || Math.abs(G.area(parts[1])) < 0.004) return null;
    const a = G.innerCircle(parts[0], 0.01), b = G.innerCircle(parts[1], 0.01);
    const n = pts.length;
    let best = null, bd = gap * 1.6;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      for (let j = 0; j < n; j++) {
        if (j === i || (j + 1) % n === i) continue;
        const u = pts[j], v = pts[(j + 1) % n];
        const dx = v[0] - u[0], dy = v[1] - u[1];
        const t = Math.max(0, Math.min(1, ((p[0] - u[0]) * dx + (p[1] - u[1]) * dy) / (dx * dx + dy * dy || 1)));
        const q = [u[0] + dx * t, u[1] + dy * t];
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (d >= bd || d < 1e-3) continue;
        const side = [];
        for (let k = i; ; k = (k + 1) % n) {
          side.push(pts[k]);
          if (k === j) break;
        }
        side.push(q);
        if (side.length > 2 && G.inside(side, a.x, a.y) !== G.inside(side, b.x, b.y)) {
          bd = d;
          best = [p[0], p[1], q[0], q[1]];
        }
      }
    }
    return best;
  }

  /** Count tight inside corners, the kind a glass cutter cannot follow. */
  function insideCorners(pts) {
    let n = 0;
    inwardTurns(pts, 0.05, (t) => t > 0.85 && n++);
    return n;
  }

  /**
   * Trimming at the panel edge can leave a piece with a small step in it and a
   * leftover scrap sitting in the step. Joining the two gives one clean shape.
   */
  function tidy(map, f, need) {
    const kill = new Set(), busy = new Set();
    for (const a of f.faces) {
      if (busy.has(a.id)) continue;
      const ca = insideCorners(a.pts);
      if (!ca) continue;
      const near = new Set(a.half.map((h) => f.faceOf[h ^ 1]));
      let best = null, gain = 0;
      for (const o of near) {
        if (o < 0 || o === a.id || busy.has(o)) continue;
        const b = f.faces[o];
        if (b.c.r * 2 > need * 1.9 || b.c.info.zone !== a.c.info.zone) continue;
        const shared = a.half.filter((h) => f.faceOf[h ^ 1] === o).map((h) => h >> 1);
        const drop = new Set(shared);
        const edges = Array.from(new Set(a.half.concat(b.half).map((h) => h >> 1))).filter((e) => !drop.has(e)).map((e) => map.edges[e]);
        const u = G.faces(G.prune({ x: map.x, y: map.y, edges }));
        if (u.faces.length !== 1 || u.outer.length !== 1) continue;
        const less = ca + insideCorners(b.pts) - insideCorners(u.faces[0].pts);
        const solid = pockets(u.faces[0].pts).solid - pockets(a.pts).solid;
        if (less > 0 && solid > -0.01 && less + solid > gain) {
          gain = less + solid;
          best = { o, shared };
        }
      }
      if (best) {
        busy.add(a.id).add(best.o);
        best.shared.forEach((e) => kill.add(e));
      }
    }
    if (!kill.size) return null;
    return G.prune({ x: map.x, y: map.y, edges: map.edges.filter((_, i) => !kill.has(i)) });
  }

  // ------------------------------------------------------------ border frame

  function borderLines(domain, inner, shape, width) {
    const lines = [];
    const spacing = width * 3;
    if (shape === 'rect') {
      const d = G.bbox(domain), n = G.bbox(inner);
      for (const x of [n.x0, n.x1]) lines.push([[x, d.y0], [x, n.y0]], [[x, n.y1], [x, d.y1]]);
      for (const y of [n.y0, n.y1]) lines.push([[d.x0, y], [n.x0, y]], [[n.x1, y], [d.x1, y]]);
      const kx = Math.max(1, Math.round(n.w / spacing)), ky = Math.max(1, Math.round(n.h / spacing));
      for (let i = 1; i < kx; i++) {
        const x = n.x0 + (n.w * i) / kx;
        lines.push([[x, d.y0], [x, n.y0]], [[x, n.y1], [x, d.y1]]);
      }
      for (let i = 1; i < ky; i++) {
        const y = n.y0 + (n.h * i) / ky;
        lines.push([[d.x0, y], [n.x0, y]], [[n.x1, y], [d.x1, y]]);
      }
      return lines;
    }
    // an arch has two square corners at the bottom; the rest is one long run
    let ring = inner;
    const n = G.bbox(inner);
    if (shape === 'arch') {
      const at = (x) => inner.findIndex((p) => Math.abs(p[0] - x) < 0.01 && Math.abs(p[1] - n.y1) < 0.01);
      const l = at(n.x0), r = at(n.x1);
      const far = width * 3;
      lines.push([[n.x0, n.y1], [n.x0 - far, n.y1]], [[n.x0, n.y1], [n.x0, n.y1 + far]]);
      lines.push([[n.x1, n.y1], [n.x1 + far, n.y1]], [[n.x1, n.y1], [n.x1, n.y1 + far]]);
      const k = Math.max(1, Math.round(n.w / spacing));
      for (let i = 1; i < k; i++) lines.push([[n.x0 + (n.w * i) / k, n.y1], [n.x0 + (n.w * i) / k, n.y1 + far]]);
      // walk from one corner to the other over the top
      const walk = (i, j, d) => {
        const out = [];
        for (let q = i; ; q = (q + d + inner.length) % inner.length) {
          out.push(inner[q]);
          if (q === j) return out;
        }
      };
      ring = [walk(l, r, 1), walk(l, r, -1)].sort((p, q) => q.length - p.length)[0];
    } else ring = inner.concat([inner[0]]);
    let per = 0;
    for (let i = 1; i < ring.length; i++) per += Math.hypot(ring[i][0] - ring[i - 1][0], ring[i][1] - ring[i - 1][1]);
    const count = Math.max(shape === 'arch' ? 3 : 4, Math.round(per / spacing));
    let acc = 0, next = shape === 'arch' ? per / count : per / count / 2;
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (next <= acc + l && next < per - 0.01 && l > 0) {
        const t = (next - acc) / l;
        const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
        let nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;
        if (G.inside(inner, x + nx * 0.01, y + ny * 0.01)) [nx, ny] = [-nx, -ny];
        lines.push([[x - nx * 0.004, y - ny * 0.004], [x + nx * width * 1.6, y + ny * width * 1.6]]);
        next += per / count;
      }
      acc += l;
    }
    return lines;
  }

  // ------------------------------------------------------------ building order

  /** Group pieces into small neighbourhoods, starting from the lower left corner. */
  function buildOrder(pieces, H) {
    const n = pieces.length;
    const per = Math.max(6, Math.min(24, Math.ceil(n / 40)));
    const rank = pieces.map((p) => p.cx + (H - p.cy));
    const done = new Uint8Array(n);
    const steps = [];
    let left = n;
    const edge = new Set();
    while (left) {
      const step = [];
      const near = new Set();
      let seed = -1;
      const pool = edge.size ? edge : pieces.keys();
      for (const i of pool) if (!done[i] && (seed < 0 || rank[i] < rank[seed] - 1e-6)) seed = i;
      const take = (i) => {
        done[i] = 1;
        left--;
        step.push(i);
        edge.delete(i);
        near.delete(i);
        for (const j of pieces[i].nb) if (!done[j]) {
          near.add(j);
          edge.add(j);
        }
      };
      take(seed);
      while (step.length < per && left) {
        // anything now boxed in on all sides comes first
        let pick = -1, best = Infinity;
        const pool2 = near.size ? near : edge;
        if (!pool2.size) break;
        for (const j of pool2) {
          let open = 0;
          for (const k of pieces[j].nb) if (!done[k]) open++;
          const d = Math.hypot(pieces[j].cx - pieces[seed].cx, pieces[j].cy - pieces[seed].cy);
          const s = d + 0.35 * (rank[j] - rank[seed]) - (open ? 0 : 1000);
          if (s < best) {
            best = s;
            pick = j;
          }
        }
        if (pick < 0) break;
        take(pick);
      }
      steps.push(step);
    }
    // fold a tiny leftover step into the one before it
    for (let i = steps.length - 1; i > 0; i--) {
      if (steps[i].length <= 2 && steps[i - 1].length + steps[i].length <= per + 3) {
        steps[i - 1].push(...steps[i]);
        steps.splice(i, 1);
      }
    }
    return steps;
  }

  // ------------------------------------------------------------ colours

  function assignPattern(pieces, st, gen, W, H) {
    const N = st.nColors;
    const body = pieces.filter((p) => !p.border);
    const mid = (gen && gen.center) || [W / 2, H / 2];
    let level;
    const layout = st.layout;
    if (layout === 'sweep' || (layout === 'pattern' && gen && gen.sweep === 'y')) {
      level = (p) => (layout === 'pattern' && gen.level ? gen.level(p.cx, p.cy) : p.cy);
    } else level = (p) => Math.hypot(p.cx - mid[0], p.cy - mid[1]);
    // pieces at the same distance share a rank, which keeps the design symmetrical
    const vals = body.map((p) => ({ p, v: level(p) })).sort((a, b) => a.v - b.v);
    const span = vals.length ? vals[vals.length - 1].v - vals[0].v : 0;
    let start = 0;
    vals.forEach((q, i) => {
      if (i && q.v - vals[i - 1].v > Math.max(0.02, span * 0.004)) start = i;
      q.t = start / vals.length;
    });
    const rand = G.rng(st.pattern.seed * 31 + 7);
    const fam = layout === 'pattern' && gen ? gen.families : 1;
    for (const q of vals) {
      if (layout === 'random') {
        q.p.color = Math.floor(rand() * N);
        continue;
      }
      const k = fam > 1 ? ((gen.family(q.p.cx, q.p.cy) % fam) + fam) % fam : 0;
      const mine = [];
      for (let i = 0; i < N; i++) if (i % fam === k % Math.min(fam, N)) mine.push(i);
      const list = mine.length ? mine : [k % N];
      q.p.color = list[Math.min(list.length - 1, Math.floor(q.t * list.length))];
    }
    for (const p of pieces) if (p.border) p.color = p.border === 'corner' ? 0 : N - 1;
    // make sure every glass colour he bought gets used
    for (let guard = 0; guard < N; guard++) {
      const count = new Array(N).fill(0);
      pieces.forEach((p) => count[p.color]++);
      const miss = count.indexOf(0);
      if (miss < 0) break;
      const big = count.indexOf(Math.max(...body.reduce((c, p) => (c[p.color]++, c), new Array(N).fill(0))));
      const bodyCount = new Array(N).fill(0);
      body.forEach((p) => bodyCount[p.color]++);
      const from = big >= 0 && bodyCount[big] > 1 ? big : bodyCount.indexOf(Math.max(...bodyCount));
      if (bodyCount[from] < 2) break;
      const group = vals.filter((q) => q.p.color === from);
      let cut = group.length >> 1;
      while (cut < group.length && cut > 0 && group[cut].t === group[cut - 1].t) cut++;
      if (cut >= group.length) cut = group.length >> 1;
      for (const q of group.slice(cut)) q.p.color = miss;
    }
  }

  // ------------------------------------------------------------ main entry

  /**
   * photo: function(widthPx, heightPx, box) returning the cropped picture, or null.
   * saved: lines kept in a project file (see `keep`). Using them means a design
   * reopens with exactly the pieces that were printed, whatever changes later.
   */
  function build(st, photo, saved) {
    const notes = [];
    const { W, H } = st;
    const gap = st.gap;
    const out = outline(st.shape, W, H);
    const inset = st.edge - gap / 2;
    const domain = Math.abs(inset) < 1e-6 ? out : G.offset(out, -inset)[0];
    if (!domain) throw new Error('The edge allowance is larger than the panel.');
    // the smallest circle that must fit in the drawn shape so the cut piece passes
    const need = st.minPiece + gap + 0.006;
    const dbox = G.bbox(domain);
    const dArea = Math.abs(G.area(domain));

    let border = st.border;
    let inner = null;
    if (border > 0) {
      if (border < need + 0.02) {
        border = need + 0.02;
        notes.push(`The border was widened to ${SG.fmt(border)} in so its pieces meet your smallest-piece setting.`);
      }
      const q = G.offset(domain, -border);
      const room = q.length === 1 ? G.innerCircle(q[0], 0.01).r * 2 : 0;
      if (room > need * 1.5) inner = q[0];
      else notes.push('The border was left out because the panel is too small for one this wide.');
    }
    const field = inner || domain;

    let gen, sample = null, want = 0, isPhoto = false;
    if (st.source === 'photo' && photo) {
      const box = G.bbox(field);
      const room = Math.floor(Math.abs(G.area(field)) / (need * need * 1.55));
      const pieces = Math.max(2, Math.min(st.photo.pieces, room, MAX_PIECES));
      if (pieces < st.photo.pieces) notes.push(`Only about ${pieces} pieces fit at your smallest-piece size.`);
      isPhoto = true;
      if (!saved) {
        const res = SG.photo.resolution(box.w, box.h, need);
        const img = photo(Math.max(8, Math.round(box.w * res.ppi)), Math.max(8, Math.round(box.h * res.ppi)), box);
        gen = SG.photo.photoSource(img, box, need, { follow: st.photo.follow, style: st.photo.style });
        want = pieces;
        sample = gen.colorOf;
      }
    } else {
      const P = SG.patterns[st.pattern.id] || SG.patterns.rose;
      const least = need * P.fit;
      const cap = Math.sqrt(dArea / MAX_PIECES);
      let size = Math.max(st.pattern.size, least, cap);
      if (size > st.pattern.size * 1.01) {
        notes.push(size === cap
          ? `Piece size was raised to ${SG.fmt(size)} in to keep the design under ${MAX_PIECES} pieces.`
          : `Piece size was raised to ${SG.fmt(size)} in, the smallest this pattern allows with your smallest-piece setting.`);
      }
      const sym = P.sym ? Math.max(P.sym[0], Math.min(P.sym[1], Math.round(st.pattern.sym))) : 0;
      gen = P.make({
        W, H, cx: W / 2, cy: H / 2, R: Math.hypot(W, H) / 2, size, sym, need, least,
        rot: P.rot ? st.pattern.rot : 0, twist: P.twist ? st.pattern.twist : 0, wave: st.pattern.wave,
        seed: st.pattern.seed, rand: G.rng(st.pattern.seed + 101),
      });
    }

    const zone = (x, y) => (inner && !G.inside(inner, x, y) ? 'border' : 'body');
    const info = (pts, c) => {
      const z = zone(c.x, c.y);
      return { zone: z, lab: sample && z === 'body' ? sample(pts).lab : null };
    };
    const solve = (lines) => {
      let map = G.clipTo(G.polySegs(lines), field);
      if (inner) map = G.clipTo(G.toSegs(map).concat(G.polySegs(borderLines(domain, inner, st.shape, border))), domain);
      map = G.bridgeIslands(G.prune(map));
      const cache = new Map();
      let r = absorb(map, need, gap, info, cache);
      for (let pass = 0; pass < 3; pass++) {
        const t = tidy(r.map, r.f, need);
        if (!t) break;
        r = absorb(t, need, gap, info, cache);
      }
      for (let pass = 0; pass < 4; pass++) {
        const extra = [];
        for (const q of r.f.faces) {
          const s = neckLine(q.pts, gap) || splitLine(q.pts, need);
          if (s) extra.push(s);
        }
        if (!extra.length) break;
        map = G.prune(G.planarize(G.toSegs(r.map).concat(extra)));
        r = absorb(G.bridgeIslands(map), need, gap, info, cache);
      }
      for (const q of r.f.faces) {
        if (q.c) continue; // a panel that ends up as one piece is never measured above
        q.c = G.innerCircle(q.pts, 0.002);
        q.c.info = info(q.pts, q.c);
      }
      return r;
    };

    let res;
    if (saved) {
      const map = { x: saved.x, y: saved.y, edges: saved.edges };
      const f = G.faces(map);
      if (f.outer.length !== 1 || (isPhoto && saved.labs.length !== f.faces.length)) throw new Error('The saved lines are damaged.');
      f.faces.forEach((q, i) => {
        const c = G.innerCircle(q.pts, 0.002);
        q.c = { info: { zone: zone(c.x, c.y), lab: isPhoto ? saved.labs[i] : null } };
      });
      res = { map, f };
    } else if (want) {
      // joining small pieces lowers the count, so aim higher until it lands close
      let aim = want, best = Infinity;
      for (let i = 0; i < 4; i++) {
        const r = solve(gen.linesFor(aim));
        const got = r.f.faces.filter((q) => q.c.info.zone === 'body').length;
        if (Math.abs(got - want) < best) {
          best = Math.abs(got - want);
          res = r;
        }
        if (best <= want * 0.08 || (got < want && aim >= gen.most)) break;
        aim = Math.max(1, Math.min(gen.most, Math.round((aim * want) / Math.max(1, got))));
      }
    } else res = solve(gen.lines);

    const { f } = res;
    const pieces = f.faces.map((q) => {
      const cut = G.offset(q.pts, -gap / 2)[0] || q.pts;
      const c = G.innerCircle(cut, 0.002);
      const b = G.bbox(cut);
      const nb = new Set();
      for (const h of q.half) {
        const o = f.faceOf[h ^ 1];
        if (o >= 0 && o !== q.id) nb.add(o);
      }
      const k = pockets(cut);
      const z = q.c.info;
      return {
        poly: q.pts, cut, area: Math.abs(G.area(cut)), cx: c.x, cy: c.y, r: c.r, box: b, nb: Array.from(nb),
        hard: isHard(k), lab: z.lab, border: z.zone === 'border' ? 'strip' : '', color: 0,
      };
    });
    if (inner && st.shape !== 'oval') {
      const n = G.bbox(inner);
      for (const p of pieces) if (p.border && (p.cx < n.x0 || p.cx > n.x1) && ((st.shape === 'rect' && p.cy < n.y0) || p.cy > n.y1)) p.border = 'corner';
    }

    const steps = buildOrder(pieces, H);
    const order = steps.flat();
    const renum = new Array(pieces.length);
    order.forEach((i, k) => (renum[i] = k));
    const list = order.map((i, k) => {
      const p = pieces[i];
      p.num = k + 1;
      p.nb = p.nb.map((j) => renum[j]);
      return p;
    });
    steps.forEach((s, k) => s.forEach((i) => (pieces[i].step = k + 1)));

    const design = {
      W, H, outline: out, domain, pieces: list, steps: steps.map((s) => s.map((i) => renum[i])),
      gap, edge: st.edge, line: st.line, method: st.method, minPiece: st.minPiece, notes, gen, isPhoto,
      keep: { x: res.map.x, y: res.map.y, edges: res.map.edges, labs: f.faces.map((q) => q.c.info.lab) },
    };
    // length of the lines between pieces, and around the outside
    let innerLen = 0;
    for (let e = 0; e < res.map.edges.length; e++) {
      const [a, b] = res.map.edges[e];
      if (f.faceOf[2 * e] >= 0 && f.faceOf[2 * e + 1] >= 0) innerLen += Math.hypot(res.map.x[a] - res.map.x[b], res.map.y[a] - res.map.y[b]);
    }
    design.innerLen = innerLen;
    design.outerLen = G.perimeter(out);
    design.foilLen = list.reduce((s, p) => s + G.perimeter(p.cut), 0);
    design.smallest = list.reduce((m, p) => Math.min(m, p.r * 2), Infinity);
    design.hard = list.filter((p) => p.hard).length;
    if (design.smallest < st.minPiece) notes.push('The panel itself is smaller than your smallest-piece setting.');
    recolor(design, st);
    return design;
  }

  /** Choose the glass for every piece. Fast, so colour changes never redraw the lines. */
  function recolor(design, st) {
    const pieces = design.pieces;
    let hexes;
    const N = st.nColors;
    if (design.isPhoto) {
      const body = pieces.filter((p) => p.lab);
      if (st.palette === 'photo') {
        const k = C.kmeans(body.map((p) => p.lab), body.map((p) => p.area), N);
        hexes = k.centers.map(C.labToHex);
        body.forEach((p, i) => (p.color = k.own[i]));
        while (hexes.length < N) hexes.push(C.paletteColors('cathedral', N)[hexes.length]);
      } else {
        hexes = C.paletteColors(st.palette, N);
        const labs = hexes.map(C.hexToLab);
        for (const p of body) {
          let d = Infinity;
          labs.forEach((l, i) => {
            const e = 1.6 * (l[0] - p.lab[0]) ** 2 + (l[1] - p.lab[1]) ** 2 + (l[2] - p.lab[2]) ** 2;
            if (e < d) {
              d = e;
              p.color = i;
            }
          });
        }
      }
      // the frame uses the two darkest glasses
      const dark = hexes.map((h, i) => [C.hexToLab(h)[0], i]).sort((a, b) => a[0] - b[0]).map((q) => q[1]);
      for (const p of pieces) if (!p.lab) p.color = p.border === 'corner' && N > 1 ? dark[1] : dark[0];
    } else {
      hexes = C.paletteColors(st.palette === 'photo' ? 'cathedral' : st.palette, N);
      assignPattern(pieces, st, design.gen, design.W, design.H);
    }
    for (const m of st.paint) {
      if (m.c >= N) continue;
      const p = pieces.find((q) => m.x >= q.box.x0 && m.x <= q.box.x1 && m.y >= q.box.y0 && m.y <= q.box.y1 && G.inside(q.cut, m.x, m.y));
      if (p) p.color = m.c;
    }
    const colors = C.withNames(hexes);
    colors.forEach((c, i) => {
      const u = st.custom[i];
      if (u) {
        if (u.hex) {
          c.hex = u.hex;
          c.name = C.nameFor(u.hex);
        }
        if (u.name) c.name = u.name;
      }
      c.count = 0;
      c.area = 0;
    });
    for (const p of pieces) {
      colors[p.color].count++;
      colors[p.color].area += p.area;
    }
    for (const p of pieces) p.label = p.num + colors[p.color].code;
    design.colors = colors;
    return design;
  }

  // ------------------------------------------------------------ inches as text

  function parseInches(text) {
    const s = String(text).trim().replace(/["”″]|in(ches)?\.?$/gi, '').replace(/-/g, ' ').trim();
    const m = s.match(/^(?:(\d*\.?\d+|\d+\.)\s*)?(?:(\d+)\s*\/\s*(\d+))?$/);
    // "1/2" must not read as 1 followed by nothing
    const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
    if (frac) return +frac[2] ? +frac[1] / +frac[2] : NaN;
    if (!m || (m[1] === undefined && m[2] === undefined)) return NaN;
    if (m[2] !== undefined && !/\s/.test(s)) return NaN;
    if (m[3] !== undefined && !+m[3]) return NaN;
    return (m[1] ? +m[1] : 0) + (m[2] ? +m[2] / +m[3] : 0);
  }

  /** 1.5 -> "1 1/2"; falls back to decimals when it is not a ruler fraction. */
  function fmt(v, coarse) {
    const den = coarse || 32;
    const k = Math.round(v * den);
    if (!coarse && Math.abs(k / den - v) > 0.0006) return String(Math.round(v * 100) / 100);
    const whole = Math.floor(k / den);
    let n = k - whole * den, d = den;
    if (!n) return String(whole);
    while (n % 2 === 0) {
      n /= 2;
      d /= 2;
    }
    return (whole ? whole + ' ' : '') + n + '/' + d;
  }

  Object.assign(SG, { METHODS, MAX_PIECES, defaults, outline, build, recolor, parseInches, fmt });
})(typeof globalThis !== 'undefined' ? globalThis : this);
