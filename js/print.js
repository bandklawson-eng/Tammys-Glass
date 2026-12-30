/*
 * The three print-outs:
 *   shapes()  - every piece at cut size, grouped by glass colour, to cut out
 *   layout()  - the whole panel at full size, to build on top of
 *   guide()   - colour key, numbered map and step-by-step assembly pictures
 */
(function (root) {
  'use strict';
  const SG = (root.SG = root.SG || {});
  const G = SG.geom, C = SG.colors;
  const PT = 1 / 72;
  const HEAD = 0.34, FOOT = 0.5, OVERLAP = 0.5, MAX_LENGTH = 180;

  const PAPERS = {
    letter: { label: 'Letter, 8 1/2 x 11 in', w: 8.5, h: 11 },
    legal: { label: 'Legal, 8 1/2 x 14 in', w: 8.5, h: 14 },
    tabloid: { label: 'Tabloid, 11 x 17 in', w: 11, h: 17 },
    a4: { label: 'A4, 210 x 297 mm', w: 210 / 25.4, h: 297 / 25.4 },
    a3: { label: 'A3, 297 x 420 mm', w: 297 / 25.4, h: 420 / 25.4 },
    roll: { label: 'Plotter roll', roll: true },
  };

  function paperFor(st) {
    const p = PAPERS[st.print.paper] || PAPERS.letter;
    if (p.roll) return { roll: true, w: st.print.roll, h: MAX_LENGTH, margin: 0.5 };
    return { w: p.w, h: p.h, margin: 0.4 };
  }

  const size2 = (p) => `${SG.fmt(Math.ceil(p.box.w * 8 - 0.02) / 8)} x ${SG.fmt(Math.ceil(p.box.h * 8 - 0.02) / 8)}`;
  const tint = (hex) => C.mix(hex, '#ffffff', 0.72);
  const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;

  /** The biggest text that stays inside a circle, up to `cap`. */
  function fitText(s, r, cap, bold) {
    return Math.min(cap, (1.84 * r) / Math.hypot(SG.textWidth(s, 1, bold), 0.72));
  }

  /** Number and glass letter in a piece, plus the glass name when there is room. */
  function label(g, p, x, y, d, turned) {
    const s = fitText(p.label, p.r, 20 * PT, true);
    const name = d.colors[p.color].name;
    const ns = 7 * PT;
    const at = (dx, dy) => (turned ? [x - dy, y + dx] : [x + dx, y + dy]);
    const roomy = p.r > 0.34 && Math.hypot(SG.textWidth(name, ns) / 2, s * 0.36 + 0.15) < p.r * 0.95;
    const up = roomy ? 0.05 : 0;
    const a = at(-SG.textWidth(p.label, s, true) / 2, s * 0.36 - up);
    text(g, p.label, a, s, true, turned);
    if (roomy) text(g, name, at(-SG.textWidth(name, ns) / 2, s * 0.36 - up + 0.14), ns, false, turned);
  }
  function text(g, s, at, size, bold, turned) {
    if (!turned) return g.text(s, at[0], at[1], size, { bold });
    // reading direction points down the page
    g.save().translate(at[0], at[1]).turn();
    g.text(s, 0, 0, size, { bold });
    g.restore();
  }

  /** Ruler and reminder at the bottom of every to-scale page. */
  function footer(g, paper, note) {
    const y = g.h - paper.margin - 0.2, x = paper.margin;
    const len = 3;
    g.line([[x, y], [x + len, y]], { stroke: '#111111', lw: 0.012 });
    for (let i = 0; i <= len * 4; i++) g.line([[x + i / 4, y], [x + i / 4, y - (i % 4 ? 0.05 : 0.11)]], { stroke: '#111111', lw: 0.008 });
    for (let i = 0; i <= len; i++) g.text(String(i), x + i, y + 0.11, 7 * PT, { align: 0.5 });
    g.text('This ruler must measure exactly 3 inches. If not, print at 100% or "Actual size".', x + len + 0.2, y - 0.03, 6.5 * PT);
    if (note) g.text(note, x + len + 0.2, y + 0.1, 6.5 * PT, { color: '#555555' });
  }
  function header(g, paper, left, right) {
    g.text(left, paper.margin, paper.margin + 0.14, 10 * PT, { bold: true });
    g.text(right, g.w - paper.margin, paper.margin + 0.14, 9 * PT, { align: 1 });
  }

  // ------------------------------------------------------------ paper shapes

  function shapes(d, st) {
    const pdf = new SG.Pdf(st.name + ' - paper shapes');
    const paper = paperFor(st);
    const BW = paper.w - 2 * paper.margin, BH = paper.h - 2 * paper.margin - HEAD - FOOT;
    const GAP = 0.14, BAR = 0.34;
    const pages = [];
    let page = null, y = 0;
    const open = () => {
      page = { items: [], bars: [], h: 0 };
      pages.push(page);
      y = 0;
    };
    const oversize = [];
    d.colors.forEach((col, ci) => {
      const list = [];
      for (const p of d.pieces) {
        if (p.color !== ci) continue;
        const w = p.box.w + 0.02, h = p.box.h + 0.02, room = BH - BAR;
        if (w <= BW && h <= room) list.push({ p, w, h, turned: false });
        else if (h <= BW && w <= room) list.push({ p, w: h, h: w, turned: true });
        else oversize.push(p);
      }
      if (!list.length) return;
      list.sort((a, b) => b.h - a.h || b.w - a.w || a.p.num - b.p.num);
      let started = false, x = 0, rowH = 0;
      const bar = () => {
        page.bars.push({ y, ci, more: started });
        y += BAR;
        started = true;
      };
      if (!page || y + BAR + list[0].h > BH) open();
      bar();
      for (const it of list) {
        if (x > 0 && x + it.w > BW) {
          y += rowH + GAP;
          x = 0;
          rowH = 0;
        }
        if (y + it.h > BH) {
          open();
          bar();
          x = 0;
          rowH = 0;
        }
        page.items.push(Object.assign(it, { x, y }));
        x += it.w + GAP;
        rowH = Math.max(rowH, it.h);
        page.h = Math.max(page.h, y + it.h);
      }
      y += rowH + 0.2;
    });
    // tile layouts of single large pieces, counted first so page numbers are right
    const parts = oversize.map((p) => ({ p, plan: plan(paper, p.box.w + 0.1, p.box.h + 0.1) }));
    const total = pages.length + parts.reduce((s, q) => s + q.plan.pages, 0);
    pages.forEach((pg, k) => {
      const h = paper.roll ? pg.h + 2 * paper.margin + HEAD + FOOT : paper.h;
      const g = pdf.page(paper.w, h);
      header(g, paper, `${st.name}: paper shapes`, `Page ${k + 1} of ${total}`);
      const ox = paper.margin, oy = paper.margin + HEAD;
      for (const b of pg.bars) {
        const c = d.colors[b.ci];
        g.rect(ox, oy + b.y, BW, 0.24, { fill: '#eeeeee' });
        g.rect(ox + 0.04, oy + b.y + 0.04, 0.3, 0.16, { fill: c.hex, stroke: '#111111', lw: 0.006 });
        g.text(`${c.code}  ${c.name}`, ox + 0.42, oy + b.y + 0.165, 10 * PT, { bold: true });
        g.text(b.more ? 'continued' : plural(c.count, 'piece'), ox + BW - 0.06, oy + b.y + 0.165, 8.5 * PT, { align: 1 });
      }
      for (const it of pg.items) {
        const { p, turned } = it;
        const map = turned
          ? (q) => [ox + it.x + 0.01 + p.box.y1 - q[1], oy + it.y + 0.01 + q[0] - p.box.x0]
          : (q) => [ox + it.x + 0.01 + q[0] - p.box.x0, oy + it.y + 0.01 + q[1] - p.box.y0];
        g.poly(p.cut.map(map), { stroke: '#000000', lw: 0.007, fill: st.print.tint ? tint(d.colors[p.color].hex) : null });
        const c = map([p.cx, p.cy]);
        label(g, p, c[0], c[1], d, turned);
      }
      footer(g, paper, 'Cut on the line. A shape is the right way up when its number reads upright.');
    });
    let k = pages.length;
    for (const { p, plan: pl } of parts) {
      const f = pdf.form(p.box.x0 - 0.05, p.box.y0 - 0.05, p.box.w + 0.1, p.box.h + 0.1);
      f.poly(p.cut, { stroke: '#000000', lw: 0.007, fill: st.print.tint ? tint(d.colors[p.color].hex) : null });
      label(f, p, p.cx, p.cy, d, false);
      const c = d.colors[p.color];
      k = tiles(pdf, paper, pl, f, `${st.name}: piece ${p.label} ${c.name}`, k, total);
    }
    return pdf;
  }

  // ------------------------------------------------------------ tiling

  /** Work out how many sheets cover an area w x h, and which way round. */
  function plan(paper, w, h) {
    const options = [];
    const count = (len, room) => (len <= room + 1e-6 ? 1 : Math.ceil((len - OVERLAP - 1e-6) / (room - OVERLAP)));
    const trim = 2 * paper.margin;
    if (paper.roll) {
      for (const turned of [false, true]) {
        const [a, b] = turned ? [h, w] : [w, h];
        const bw = paper.w - trim, bh = paper.h - trim - HEAD - FOOT;
        const nx = count(a, bw), ny = count(b, bh);
        options.push({ turned, w: a, h: b, bw, bh, pw: paper.w, ph: paper.h, nx, ny, pages: nx * ny, cost: nx * b + (turned ? 0.01 : 0) });
      }
    } else {
      for (const land of [false, true]) {
        const pw = land ? paper.h : paper.w, ph = land ? paper.w : paper.h;
        const bw = pw - trim, bh = ph - trim - HEAD - FOOT;
        const nx = count(w, bw), ny = count(h, bh);
        options.push({ turned: false, w, h, bw, bh, pw, ph, nx, ny, pages: nx * ny, cost: nx * ny + (land ? 0.01 : 0) });
      }
    }
    options.sort((a, b) => a.cost - b.cost);
    return options[0];
  }

  /** Print a drawing across as many sheets as it needs, with join marks. */
  function tiles(pdf, paper, pl, form, title, first, total) {
    const { nx, ny, bw, bh, turned } = pl;
    const [x0, y0, , y1] = form.box;
    const sx = bw - OVERLAP, sy = bh - OVERLAP;
    let k = first;
    for (let r = 0; r < ny; r++) {
      for (let c = 0; c < nx; c++) {
        const w = Math.min(bw, pl.w - c * sx), h = Math.min(bh, pl.h - r * sy);
        const ph = paper.roll ? h + 2 * paper.margin + HEAD + FOOT : pl.ph;
        const g = pdf.page(pl.pw, ph);
        k++;
        const where = nx * ny > 1 ? `Row ${r + 1}, column ${c + 1}   |   ` : '';
        header(g, paper, title, `${where}Page ${k} of ${total}`);
        const ox = paper.margin, oy = paper.margin + HEAD;
        g.save().clipRect(ox, oy, w, h).translate(ox - c * sx, oy - r * sy);
        g.save();
        if (turned) g.translate(y1 - y0, 0).turn();
        g.translate(-x0, -y0).use(form).restore();
        // join lines sit in the middle of each overlap, in the same place on both sheets
        const st = { stroke: '#2b6cb0', lw: 0.008 };
        for (let i = 1; i < nx; i++) {
          const x = i * sx + OVERLAP / 2;
          g.line([[x, 0], [x, pl.h]], Object.assign({ dash: [0.12, 0.08] }, st));
          for (let j = 0; j < ny; j++) for (const t of [0.22, 0.78]) target(g, x, j * sy + Math.min(bh, pl.h - j * sy) * t, st);
        }
        for (let j = 1; j < ny; j++) {
          const y = j * sy + OVERLAP / 2;
          g.line([[0, y], [pl.w, y]], Object.assign({ dash: [0.12, 0.08] }, st));
          for (let i = 0; i < nx; i++) for (const t of [0.22, 0.78]) target(g, i * sx + Math.min(bw, pl.w - i * sx) * t, y, st);
        }
        g.restore();
        footer(g, paper, nx * ny > 1 ? 'Cut one sheet along the blue dashed line, then lay it on the next so the targets match.' : '');
      }
    }
    return k;
  }
  function target(g, x, y, st) {
    g.circle(x, y, 0.09, st);
    g.line([[x - 0.15, y], [x + 0.15, y]], st);
    g.line([[x, y - 0.15], [x, y + 0.15]], st);
  }

  // ------------------------------------------------------------ full-size layout

  function layout(d, st) {
    const pdf = new SG.Pdf(st.name + ' - full-size layout');
    const paper = paperFor(st);
    const pad = 0.05;
    const f = pdf.form(-pad, -pad, d.W + 2 * pad, d.H + 2 * pad);
    f.poly(d.outline, { stroke: '#000000', lw: 0.014 });
    for (const p of d.pieces) {
      f.poly(p.cut, { stroke: '#000000', lw: 0.007, fill: st.print.tint ? tint(d.colors[p.color].hex) : null });
      label(f, p, p.cx, p.cy, d, false);
    }
    const pl = plan(paper, d.W + 2 * pad, d.H + 2 * pad);
    const many = pl.pages > 1;
    const total = pl.pages + (many ? 1 : 0);
    if (many) {
      const w = paper.roll ? Math.max(8.5, Math.min(paper.w, 11)) : paper.w, h = paper.roll ? 11 : paper.h;
      const g = pdf.page(w, h);
      const x = paper.margin, bw = w - 2 * paper.margin;
      header(g, paper, `${st.name}: how the sheets join`, `Page 1 of ${total}`);
      let y = paper.margin + HEAD + 0.15;
      y = g.wrap(`${pl.ny} ${pl.ny === 1 ? 'row' : 'rows'} of ${plural(pl.nx, 'sheet')} make the full ${SG.fmt(d.W)} x ${SG.fmt(d.H)} inch panel.`, x, y, 11 * PT, bw);
      y = g.wrap('1. Print at 100% or "Actual size" and check the ruler on any sheet.', x, y + 0.08, 10 * PT, bw);
      y = g.wrap('2. Neighboring sheets overlap by half an inch. Cut one of them along the blue dashed line.', x, y + 0.03, 10 * PT, bw);
      y = g.wrap('3. Lay the cut edge on the matching dashed line of the next sheet, line up the round targets, and tape.', x, y + 0.03, 10 * PT, bw);
      y += 0.15;
      const k = Math.min(bw / pl.w, (h - y - paper.margin) / pl.h);
      g.save().translate(x + (bw - pl.w * k) / 2, y).scale(k);
      g.save();
      if (pl.turned) g.translate(d.H + 2 * pad, 0).turn();
      g.translate(pad, pad).use(f).restore();
      for (let r = 0; r < pl.ny; r++) {
        for (let c = 0; c < pl.nx; c++) {
          const sx = pl.bw - OVERLAP, sy = pl.bh - OVERLAP;
          const x0 = c ? c * sx + OVERLAP / 2 : 0, y0 = r ? r * sy + OVERLAP / 2 : 0;
          const x1 = c < pl.nx - 1 ? (c + 1) * sx + OVERLAP / 2 : pl.w, y1 = r < pl.ny - 1 ? (r + 1) * sy + OVERLAP / 2 : pl.h;
          g.rect(x0, y0, x1 - x0, y1 - y0, { stroke: '#2b6cb0', lw: 0.02 / k });
          const t = 'Page ' + (r * pl.nx + c + 2);
          const s = Math.min(0.2 / k, (y1 - y0) * 0.3, ((x1 - x0) * 0.75) / SG.textWidth(t, 1, true));
          const tw = SG.textWidth(t, s, true);
          g.rect((x0 + x1) / 2 - tw * 0.6, (y0 + y1) / 2 - s * 0.75, tw * 1.2, s * 1.5, { fill: '#ffffff', stroke: '#2b6cb0', lw: 0.01 / k });
          g.text(t, (x0 + x1) / 2, (y0 + y1) / 2 + s * 0.36, s, { bold: true, align: 0.5, color: '#2b6cb0' });
        }
      }
      g.restore();
    }
    tiles(pdf, paper, pl, f, `${st.name}: full-size layout`, many ? 1 : 0, total);
    return pdf;
  }

  // ------------------------------------------------------------ assembly guide

  const FOIL = [
    'Check the scale. Print the paper shapes and measure the ruler on one page. It must be exactly 3 inches.',
    'Cut out the paper shapes on the line and glue each one to its glass. The letter is the glass color. Keep every number facing up.',
    'Score and break the glass around each shape, then grind it until it matches the paper.',
    'Lay the pieces on the full-size layout, following the steps in this guide. Fix any piece that crosses its line before going on.',
    'Wrap the edge of every piece in copper foil, centered, and rub it down flat.',
    'Put the pieces back on the layout, pin them so nothing shifts, brush on flux and tack each corner with solder.',
    'Run a smooth bead of solder along every seam. Turn the panel over and do the back.',
    'Frame the outside edge with zinc or lead came, add hangers, then wash off all the flux.',
  ];
  const LEAD = [
    'Check the scale. Print the paper shapes and measure the ruler on one page. It must be exactly 3 inches.',
    'Cut out the paper shapes on the line and glue each one to its glass. The letter is the glass color. Keep every number facing up.',
    'Score and break the glass around each shape, then smooth it until it matches the paper.',
    'Tape the full-size layout to a flat board and nail two wood strips along the lower left corner to hold it square.',
    'Stretch the lead, lay the two border cames against the strips, and start with step 1 in the corner.',
    'Work outward in step order. Slide each piece into its came, cut the next came to length, and hold everything with horseshoe nails.',
    'When the last border came is on, check that the panel is square and matches the printed outline. Flux and solder every joint, both sides.',
    'Brush glazing cement under the leads on both sides, clean with whiting, and let it cure flat before hanging.',
  ];

  function guide(d, st) {
    const pdf = new SG.Pdf(st.name + ' - assembly guide');
    const metric = /^a/.test(st.print.paper);
    const PW = metric ? PAPERS.a4.w : 8.5, PH = metric ? PAPERS.a4.h : 11;
    const M = 0.5, BW = PW - 2 * M, BH = PH - 2 * M;
    const pages = [];
    const newPage = (title) => {
      const g = pdf.page(PW, PH);
      pages.push(g);
      g.text(title, M, M + 0.2, 16 * PT, { bold: true });
      return g;
    };
    const slim = d.pieces.map((p) => {
      const half = p.poly.length >> 1;
      const s = p.poly.length > 12
        ? G.simplify(p.poly.slice(0, half + 1), 0.004).concat(G.simplify(p.poly.slice(half).concat([p.poly[0]]), 0.004).slice(1, -1))
        : p.poly;
      return s.length > 2 ? s : p.poly;
    });
    const lines = pdf.form(-0.1, -0.1, d.W + 0.2, d.H + 0.2); // outlines; colour and width come from the page
    for (const s of slim) lines.path(s).op('S');
    lines.path(d.outline).op('S');
    const stepFill = d.steps.map((s) => {
      const f = pdf.form(-0.1, -0.1, d.W + 0.2, d.H + 0.2); // fill colour comes from the page
      for (const i of s) f.path(slim[i]).op('f');
      return f;
    });
    const place = (g, x, y, w, h) => {
      const k = Math.min(w / d.W, h / d.H);
      const ox = x + (w - d.W * k) / 2, oy = y + (h - d.H * k) / 2;
      g.save().translate(ox, oy).scale(k);
      return k;
    };
    const outlineWork = (g, k, lw) => g.style({ stroke: '#222222', lw: lw / k }).use(lines);

    // ---- cover
    let g = newPage(st.name);
    g.text(
      `${SG.fmt(d.W)} x ${SG.fmt(d.H)} in finished   |   ${plural(d.pieces.length, 'piece')}   |   ${plural(d.colors.filter((c) => c.count).length, 'glass color')}   |   ${SG.METHODS[d.method].label}`,
      M, M + 0.45, 10 * PT, { color: '#444444' }
    );
    let k = place(g, M, M + 0.65, BW, BH - 0.7);
    g.poly(d.outline, { fill: '#222222' });
    d.pieces.forEach((p, i) => g.poly(slim[i], { fill: d.colors[p.color].hex, stroke: '#222222', lw: d.line }));
    g.restore();

    // ---- colour key and shopping list
    g = newPage('Glass and supplies');
    let y = M + 0.55;
    g.text('Glass to buy includes 40% extra for cutting and breakage.', M, y, 9.5 * PT, { color: '#444444' });
    y += 0.2;
    for (const c of d.colors) {
      const nums = d.pieces.filter((p) => d.colors[p.color] === c).map((p) => p.num);
      const text = nums.length ? 'Pieces ' + ranges(nums) : 'Not used in this design';
      const rows = Math.ceil(SG.textWidth(text, 8 * PT) / (BW - 0.9)) + 1;
      if (y + 0.32 + rows * 0.15 > PH - M) {
        g = newPage('Glass and supplies, continued');
        y = M + 0.5;
      }
      g.rect(M, y, 0.6, 0.38, { fill: c.hex, stroke: '#111111', lw: 0.01 });
      g.text(c.code, M + 0.3, y + 0.25, 14 * PT, { bold: true, align: 0.5, color: C.ink(c.hex) });
      g.text(c.name, M + 0.75, y + 0.13, 11 * PT, { bold: true });
      const ft = Math.max(0.25, Math.ceil(((c.area * 1.4) / 144) * 4) / 4);
      if (nums.length) g.text(`${plural(nums.length, 'piece')}, buy ${SG.fmt(ft)} sq ft`, M + BW, y + 0.13, 10 * PT, { align: 1 });
      y = Math.max(y + 0.5, g.wrap(text, M + 0.75, y + 0.3, 8 * PT, BW - 0.9, { color: '#333333' }) + 0.08);
    }
    if (y > PH - M - 0.8) {
      g = newPage('Glass and supplies, continued');
      y = M + 0.5;
    }
    y += 0.25;
    const feet = (v) => plural(Math.ceil(v / 12), 'foot').replace('foots', 'feet');
    g.text('Other supplies', M, y, 11 * PT, { bold: true });
    y += 0.2;
    y = d.method === 'foil'
      ? g.wrap(`Copper foil: about ${feet(d.foilLen * 1.1)}, including 10% extra. Edge came or frame: about ${feet(d.outerLen * 1.1)}.`, M, y, 10 * PT, BW)
      : g.wrap(`Lead came between pieces: about ${feet(d.innerLen * 1.15)}. Border came: about ${feet(d.outerLen * 1.1)}. Both include a little extra.`, M, y, 10 * PT, BW);
    g.wrap(`Layout gap between pieces of glass: ${SG.fmt(d.gap)} in. Finished edge to glass: ${SG.fmt(d.edge)} in.`, M, y + 0.02, 10 * PT, BW);

    // ---- instructions
    g = newPage('How to build it');
    y = M + 0.65;
    (d.method === 'foil' ? FOIL : LEAD).forEach((s, i) => {
      g.circle(M + 0.16, y - 0.05, 0.15, { fill: '#222222' });
      g.text(String(i + 1), M + 0.16, y, 11 * PT, { bold: true, align: 0.5, color: '#ffffff' });
      y = g.wrap(s, M + 0.5, y, 11 * PT, BW - 0.5) + 0.17;
    });
    g.wrap('Wear eye protection when cutting and grinding. Solder with fresh air, and wash your hands after handling lead or solder.', M, y + 0.1, 10 * PT, BW, { color: '#444444' });

    // ---- numbered map, split into sections until the numbers are readable
    const mapH = BH - 0.6;
    const fit = Math.min(BW / d.W, mapH / d.H);
    const tight = d.pieces.reduce((m, p) => Math.min(m, fitText(p.label, p.r, 1, true)), Infinity);
    const zoom = Math.max(1, (5 * PT) / (tight * fit));
    const drawMap = (g2, kk, box) => {
      d.pieces.forEach((p, i) => {
        if (box && (p.box.x1 < box.x0 || p.box.x0 > box.x1 || p.box.y1 < box.y0 || p.box.y0 > box.y1)) return;
        g2.poly(slim[i], { fill: tint(d.colors[p.color].hex), stroke: '#222222', lw: 0.01 / kk });
        const s = fitText(p.label, p.r, (12 * PT) / kk, true);
        if (s * kk > 2.6 * PT) g2.text(p.label, p.cx, p.cy + s * 0.36, s, { bold: true, align: 0.5 });
      });
      g2.poly(d.outline, { stroke: '#222222', lw: 0.02 / kk });
    };
    g = newPage('Numbered map');
    g.text('Number is the building order. Letter is the glass color.', M, M + 0.42, 9.5 * PT, { color: '#444444' });
    k = place(g, M, M + 0.6, BW, mapH);
    drawMap(g, k);
    const split = Math.min(6, Math.ceil(zoom - 0.02));
    if (split > 1) {
      // sections shaped to fill the page
      const secW = d.W / split, secH = Math.min(d.H, (secW * mapH) / BW);
      const ny = Math.ceil(d.H / secH - 0.01);
      const hh = d.H / ny;
      const name = (r, c) => String.fromCharCode(65 + r) + (c + 1);
      for (let r = 0; r < ny; r++) for (let c = 0; c < split; c++) {
        g.rect(c * secW, r * hh, secW, hh, { stroke: '#c53030', lw: 0.02 / k });
        g.text(name(r, c), c * secW + 0.08 / k, r * hh + 0.2 / k, 0.17 / k, { bold: true, color: '#c53030' });
      }
      g.restore();
      for (let r = 0; r < ny; r++) for (let c = 0; c < split; c++) {
        const box = { x0: c * secW, x1: (c + 1) * secW, y0: r * hh, y1: (r + 1) * hh };
        const g2 = newPage(`Numbered map, section ${name(r, c)}`);
        const pad = 0.04 * secW;
        const kk = Math.min(BW / (secW + 2 * pad), mapH / (hh + 2 * pad));
        const w = (secW + 2 * pad) * kk, h = (hh + 2 * pad) * kk;
        const ox = M + (BW - w) / 2, oy = M + 0.5;
        g2.save().clipRect(ox, oy, w, h).translate(ox - (box.x0 - pad) * kk, oy - (box.y0 - pad) * kk).scale(kk);
        drawMap(g2, kk, { x0: box.x0 - pad, x1: box.x1 + pad, y0: box.y0 - pad, y1: box.y1 + pad });
        g2.restore();
        g2.rect(ox, oy, w, h, { stroke: '#999999', lw: 0.008 });
      }
    } else g.restore();

    // ---- steps, two to a page
    const halfH = (BH - 0.3) / 2;
    d.steps.forEach((s, si) => {
      if (si % 2 === 0) g = newPage(si ? 'Assembly steps, continued' : 'Assembly steps');
      const top = M + 0.42 + (si % 2) * halfH;
      const nums = s.map((i) => d.pieces[i].num);
      g.line([[M, top], [M + BW, top]], { stroke: '#bbbbbb', lw: 0.008 });
      g.text(`Step ${si + 1} of ${d.steps.length}`, M, top + 0.24, 13 * PT, { bold: true });
      g.text(`Add ${plural(s.length, 'piece')}: ${ranges(nums)}`, M + 1.45, top + 0.24, 9.5 * PT, { color: '#333333' });
      const leftW = 2.5, areaY = top + 0.38, areaH = halfH - 0.5;
      const locH = Math.min(areaH * 0.52, 2.1);
      // where in the panel
      const lk = place(g, M, areaY, leftW, locH);
      g.style({ fill: '#c9ccd1' });
      for (let j = 0; j < si; j++) g.use(stepFill[j]);
      g.style({ fill: '#e4572e' }).use(stepFill[si]);
      outlineWork(g, lk, 0.004);
      g.restore();
      // parts list
      const cols = 2, rowH = Math.min(0.17, (areaH - locH - 0.2) / Math.ceil(s.length / cols));
      s.forEach((i, j) => {
        const p = d.pieces[i], per = Math.ceil(s.length / cols);
        const x = M + Math.floor(j / per) * (leftW / cols), yy = areaY + locH + 0.22 + (j % per) * rowH;
        g.rect(x, yy - 0.085, 0.1, 0.1, { fill: d.colors[p.color].hex, stroke: '#111111', lw: 0.005 });
        g.text(p.label, x + 0.14, yy, 7.5 * PT, { bold: true });
        g.text(size2(p), x + 0.5, yy, 7 * PT, { color: '#444444' });
      });
      // close-up
      let b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const i of s) {
        const q = d.pieces[i].box;
        b = { x0: Math.min(b.x0, q.x0), y0: Math.min(b.y0, q.y0), x1: Math.max(b.x1, q.x1), y1: Math.max(b.y1, q.y1) };
      }
      const pad = Math.max(0.3, Math.max(b.x1 - b.x0, b.y1 - b.y0) * 0.16);
      const vw = BW - leftW - 0.2, vh = areaH;
      let w = b.x1 - b.x0 + 2 * pad, h = b.y1 - b.y0 + 2 * pad;
      if (w / h < vw / vh) w = (h * vw) / vh;
      else h = (w * vh) / vw;
      const kk = vw / w;
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      const view = { x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
      const vx = M + leftW + 0.2;
      g.save().clipRect(vx, areaY, vw, vh).translate(vx - view.x0 * kk, areaY - view.y0 * kk).scale(kk);
      const now = new Set(s);
      d.pieces.forEach((p, i) => {
        if (p.box.x1 < view.x0 - 0.1 || p.box.x0 > view.x1 + 0.1 || p.box.y1 < view.y0 - 0.1 || p.box.y0 > view.y1 + 0.1) return;
        const cur = now.has(i), before = p.step <= si;
        const hex = d.colors[p.color].hex;
        g.poly(slim[i], { fill: cur ? hex : before ? '#dfe1e5' : '#ffffff', stroke: cur || before ? '#222222' : '#c4c4c4', lw: (cur ? 0.018 : 0.008) / kk });
        const size = fitText(p.label, p.r, ((cur ? 14 : 9) * PT) / kk, true);
        if (size * kk > 2.6 * PT) g.text(p.label, p.cx, p.cy + size * 0.36, size, { bold: true, align: 0.5, color: cur ? C.ink(hex) : before ? '#777777' : '#c4c4c4' });
      });
      // redraw current outlines on top so neighbours do not cover them
      for (const i of s) g.poly(slim[i], { stroke: '#111111', lw: 0.022 / kk });
      g.poly(d.outline, { stroke: '#222222', lw: 0.02 / kk });
      g.restore();
      g.rect(vx, areaY, vw, vh, { stroke: '#999999', lw: 0.008 });
    });

    pages.forEach((p, i) => p.text(`${st.name}   |   Page ${i + 1} of ${pages.length}`, PW - M, PH - 0.28, 8 * PT, { align: 1, color: '#666666' }));
    return pdf;
  }

  /** [1,2,3,7] -> "1-3, 7" */
  function ranges(nums) {
    const s = nums.slice().sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i < s.length; ) {
      let j = i;
      while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
      out.push(j === i ? s[i] : j === i + 1 ? s[i] + ', ' + s[j] : s[i] + '-' + s[j]);
      i = j + 1;
    }
    return out.join(', ');
  }

  /** How many sheets each print-out takes, for the page. */
  function summary(d, st) {
    const pl = plan(paperFor(st), d.W + 0.1, d.H + 0.1);
    return { nx: pl.nx, ny: pl.ny, pages: pl.pages, roll: !!paperFor(st).roll };
  }

  SG.print = { PAPERS, paperFor, shapes, layout, guide, summary, ranges };
})(typeof globalThis !== 'undefined' ? globalThis : this);
