/* The page itself: controls, undo, saving, photo loading and downloads. */
(function () {
  'use strict';
  const SG = globalThis.SG;
  const G = SG.geom, C = SG.colors;
  const $ = (id) => document.getElementById(id);
  const KEY = 'tammys-glass-v1';

  let st = SG.defaults();
  let design = null;
  let view = 'glass', zoom = 1, showHard = false, brush = -1, hover = null;
  const photos = new Map(); // id -> {canvas, url}
  let photoId = 0;
  const keptLines = new Map(); // lines that came from an opened file, by their settings
  const past = [], future = [];
  let lastKey = '', lastTime = 0;
  let builtKey = '', timer = 0;

  // ------------------------------------------------------------ state changes

  const copy = (o) => JSON.parse(JSON.stringify(o));
  const snap = () => ({ st: copy(st), photoId });

  /** Settings that move lines. Anything else is only a colour or print change. */
  function linesKey(s, id) {
    const { W, H, shape, gap, edge, minPiece, border, source, pattern, photo } = s;
    return JSON.stringify([W, H, shape, gap, edge, minPiece, border, source, source === 'photo' ? [photo, id] : pattern]);
  }
  /** Settings that make a different design, so hand-painted pieces no longer apply. */
  function designKey(s, id) {
    return linesKey(Object.assign({}, s, { gap: 0, edge: 0 }), id);
  }

  /** Every edit goes through here. Edits with the same key close together undo as one. */
  function change(key, fn) {
    const now = Date.now();
    const before = snap();
    const wasDesign = designKey(st, photoId);
    fn();
    if (JSON.stringify(before.st) === JSON.stringify(st) && before.photoId === photoId) return refresh();
    if (key !== lastKey || now - lastTime > 900) {
      past.push(before);
      if (past.length > 80) past.shift();
    }
    lastKey = key;
    lastTime = now;
    future.length = 0;
    if (designKey(st, photoId) !== wasDesign) {
      if (st.paint.length) {
        st.paint = [];
        toast('The design changed, so painted pieces went back to their own colors. Undo brings them back.');
      }
      if (st.source === 'photo' && st.palette === 'photo') st.custom = {};
    }
    refresh();
  }
  function travel(from, to) {
    if (!from.length) return;
    to.push(snap());
    const s = from.pop();
    st = s.st;
    photoId = s.photoId;
    lastKey = '';
    refresh();
  }

  /** Update the controls now and the drawing a moment later. */
  function refresh() {
    syncControls();
    autosave();
    clearTimeout(timer);
    const key = linesKey(st, photoId);
    if (design && key === builtKey) {
      design.line = st.line;
      design.method = st.method;
      SG.recolor(design, st);
      showDesign();
      return;
    }
    setPrintable(false);
    timer = setTimeout(() => {
      $('busy').hidden = false;
      // let the message appear before the heavy work starts
      requestAnimationFrame(() => setTimeout(rebuild, 0));
    }, 140);
  }

  function rebuild() {
    const key = linesKey(st, photoId);
    try {
      const usePhoto = st.source === 'photo' && photos.has(photoId);
      const kept = keptLines.get(key);
      try {
        design = SG.build(st, usePhoto ? photoPixels : null, kept);
      } catch (e) {
        if (!kept) throw e;
        keptLines.delete(key); // damaged file: work the lines out again
        design = SG.build(st, usePhoto ? photoPixels : null);
      }
      design.waiting = st.source === 'photo' && !usePhoto;
      builtKey = key;
      hover = null;
      showDesign();
      setPrintable(true);
      autosave();
    } catch (e) {
      console.error(e);
      toast('That combination could not be drawn. ' + (e && e.message ? e.message : ''));
      design = null;
      builtKey = '';
      paintView();
    }
    $('busy').hidden = true;
  }
  function setPrintable(on) {
    for (const id of ['pdf-shapes', 'pdf-layout', 'pdf-guide', 'picture']) $(id).disabled = !on || !design || design.waiting;
  }

  // ------------------------------------------------------------ photo

  function turned() {
    const p = photos.get(photoId);
    const t = ((st.photo.turn % 4) + 4) % 4;
    if (!t) return p.canvas;
    if (p.turn === t) return p.turnedCanvas;
    const a = p.canvas, c = document.createElement('canvas');
    c.width = t % 2 ? a.height : a.width;
    c.height = t % 2 ? a.width : a.height;
    const x = c.getContext('2d');
    x.translate(c.width / 2, c.height / 2);
    x.rotate((t * Math.PI) / 2);
    x.drawImage(a, -a.width / 2, -a.height / 2);
    p.turn = t;
    p.turnedCanvas = c;
    return c;
  }
  /** The part of the photo that fills the panel, in photo pixels. */
  function frame() {
    const img = turned();
    const s = Math.max(st.W / img.width, st.H / img.height) * st.photo.zoom;
    const w = st.W / s, h = st.H / s;
    return { img, s, w, h, x: (img.width - w) * st.photo.x, y: (img.height - h) * st.photo.y };
  }
  function adjust(data) {
    const { bright, contrast, sat } = st.photo;
    const k = contrast >= 0 ? 1 + contrast * 1.6 : 1 + contrast;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2];
      for (let j = 0; j < 3; j++) {
        const v = lum + (data[i + j] - lum) * (1 + sat);
        data[i + j] = Math.max(0, Math.min(255, (v - 128) * k + 128 + bright * 200));
      }
    }
  }
  /** Picture of one area of the panel (box, in inches) at the size asked for. */
  function photoPixels(w, h, box) {
    const f = frame();
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.fillStyle = '#fff';
    x.fillRect(0, 0, w, h);
    const sx = f.x + box.x0 / f.s, sy = f.y + box.y0 / f.s;
    x.setTransform((w / box.w) * f.s, 0, 0, (h / box.h) * f.s, (-sx * w * f.s) / box.w, (-sy * h * f.s) / box.h);
    x.drawImage(f.img, 0, 0);
    x.setTransform(1, 0, 0, 1, 0, 0);
    const img = x.getImageData(0, 0, w, h);
    adjust(img.data);
    c.getContext('2d').putImageData(img, 0, 0);
    img.canvas = c;
    return img;
  }

  function loadImage(url) {
    return new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = no;
      i.src = url;
    });
  }
  const readAs = (file, how) => new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = no;
    r[how](file);
  });
  /** Shrink a new photo and encode it once, so it looks the same now and when reopened. */
  function shrink(img) {
    const w0 = img.naturalWidth, h0 = img.naturalHeight;
    if (!w0 || !h0) throw new Error('empty image');
    const k = Math.min(1, 1600 / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * k));
    c.height = Math.max(1, Math.round(h0 * k));
    const x = c.getContext('2d');
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.9);
  }
  /** Keep a photo (as saved) ready for use; returns its id. */
  async function store(url) {
    const img = await loadImage(url);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    if (!c.width || !c.height || Math.max(c.width, c.height) > 4000) throw new Error('bad image');
    c.getContext('2d').drawImage(img, 0, 0);
    const id = Math.max(0, ...photos.keys()) + 1;
    photos.set(id, { canvas: c, url });
    return id;
  }
  async function takePhoto(file) {
    if (!file) return;
    let id;
    try {
      id = await store(shrink(await loadImage(await readAs(file, 'readAsDataURL'))));
    } catch (e) {
      const heic = /hei[cf]$/i.test(file.name) || /hei[cf]/i.test(file.type);
      toast(heic
        ? 'This browser cannot open iPhone HEIC photos. Save or export it as a JPEG, then choose it again.'
        : 'That file could not be opened as a photo. Try a JPEG or PNG.');
      return;
    }
    change('photo' + id, () => {
      photoId = id;
      st.source = 'photo';
      st.palette = 'photo';
      st.custom = {};
      Object.assign(st.photo, { zoom: 1, x: 0.5, y: 0.5, turn: 0 });
    });
  }

  // ------------------------------------------------------------ preview

  function fitScale() {
    const s = $('scroller');
    return Math.max(2, Math.min((s.clientWidth - 40) / st.W, (s.clientHeight - 40) / st.H));
  }
  function paintView() {
    const cv = $('view');
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    let k = fitScale() * zoom;
    k = Math.min(k, 8000 / dpr / Math.max(st.W, st.H));
    const w = Math.max(1, Math.round(st.W * k * dpr)), h = Math.max(1, Math.round(st.H * k * dpr));
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    cv.style.width = w / dpr + 'px';
    cv.style.height = h / dpr + 'px';
    const ctx = cv.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!design) return;
    if (design.waiting) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#586473';
      ctx.textAlign = 'center';
      ctx.font = `${16 * dpr}px system-ui, sans-serif`;
      ctx.fillText('Choose a photo to begin', w / 2, h / 2);
      return;
    }
    if (view === 'photo' && design.isPhoto) {
      ctx.drawImage(photoPixels(w, h, { x0: 0, y0: 0, w: st.W, h: st.H }).canvas, 0, 0);
      return;
    }
    SG.render.draw(ctx, design, k * dpr, view === 'numbers' ? 'numbers' : 'glass', { hard: showHard, hover, dpr });
  }

  function showDesign() {
    paintView();
    const f = $('facts');
    f.textContent = '';
    const add = (html) => {
      const s = document.createElement('span');
      s.append(...html);
      f.append(s);
    };
    const bold = (t) => {
      const b = document.createElement('b');
      b.textContent = t;
      return b;
    };
    if (!design.waiting) {
      add([bold(design.pieces.length), design.pieces.length === 1 ? ' piece' : ' pieces']);
      add(['Smallest piece ', bold((Math.floor(design.smallest * 100) / 100).toFixed(2)), ' in']);
      if (design.hard) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = `${design.hard} hard to cut`;
        b.title = 'These pieces have deep inside curves. Press to highlight them.';
        b.setAttribute('aria-pressed', showHard);
        b.onclick = () => {
          showHard = !showHard;
          showDesign();
        };
        f.append(b);
      } else showHard = false;
      const idle = design.colors.filter((c) => !c.count).length;
      if (idle) add([`${idle} of your ${design.colors.length} colors ${idle === 1 ? 'is' : 'are'} not used`]);
    }
    const n = $('notes');
    n.textContent = '';
    if (!design.waiting) for (const t of design.notes) {
      const li = document.createElement('li');
      li.textContent = t;
      n.append(li);
    }
    syncColors();
    const s = SG.print.summary(design, st);
    $('layout-pages').textContent = s.pages === 1 ? 'The whole panel on one sheet' :
      s.roll ? `The whole panel in ${s.pages} strips, with join marks` : `The whole panel on ${s.pages} pages to tape together`;
  }

  function pieceAt(e) {
    if (!design || design.waiting || view === 'photo') return null;
    const r = $('view').getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * st.W, y = ((e.clientY - r.top) / r.height) * st.H;
    return design.pieces.find((p) => G.inside(p.poly, x, y)) || null;
  }

  // ------------------------------------------------------------ controls

  const LIMITS = {
    W: [2, 120], H: [2, 120], border: [0, 12], minPiece: [0.25, 8], gap: [0, 0.5], edge: [0, 1], line: [0.03, 1], roll: [10, 72],
  };
  const setVal = (el, v) => {
    if (document.activeElement !== el) el.value = v;
  };
  const radio = (name, v) => document.querySelectorAll(`input[name=${name}]`).forEach((r) => (r.checked = r.value === v));

  // the piece-count slider is stretched so small numbers are easy to pick
  const toPieces = (v) => Math.round(10 * Math.pow(200, v / 100));
  const fromPieces = (n) => (Math.log(n / 10) / Math.log(200)) * 100;

  function syncControls() {
    setVal($('name'), st.name);
    for (const id of Object.keys(LIMITS)) {
      const el = $(id);
      if (document.activeElement !== el) {
        el.value = SG.fmt(id === 'roll' ? st.print.roll : st[id]);
        el.classList.remove('bad');
      }
    }
    $('shape').value = st.shape;
    radio('method', st.method);
    radio('source', st.source);
    radio('style', st.photo.style);
    radio('view', view);
    $('pattern-box').hidden = st.source !== 'pattern';
    $('photo-box').hidden = st.source !== 'photo';
    const has = photos.has(photoId);
    $('drop').hidden = has;
    $('photo-tools').hidden = !has;
    $('view-photo').hidden = !(st.source === 'photo' && has);
    if (st.source !== 'photo' && view === 'photo') {
      view = 'glass';
      radio('view', view);
    }

    const P = SG.patterns[st.pattern.id], p = st.pattern;
    document.querySelectorAll('#gallery button').forEach((b) => {
      const on = b.dataset.id === p.id;
      b.setAttribute('aria-checked', on);
      b.tabIndex = on ? 0 : -1;
    });
    $('pattern-hint').textContent = `${P.label}. ${P.hint}`;
    $('p-size').value = p.size;
    $('p-size-out').textContent = p.size.toFixed(1) + ' in';
    $('p-sym-row').hidden = !P.sym;
    if (P.sym) {
      $('p-sym').min = P.sym[0];
      $('p-sym').max = P.sym[1];
      $('p-sym').value = p.sym;
      $('p-sym-label').textContent = P.symLabel;
      $('p-sym-out').textContent = p.sym;
    }
    $('p-twist-row').hidden = !P.twist;
    $('p-twist').value = p.twist;
    $('p-twist-out').textContent = Math.round(p.twist * 100) + '%';
    $('p-wave-row').hidden = !P.wave;
    $('p-wave').value = p.wave;
    $('p-wave-out').textContent = Math.round(p.wave * 100) + '%';
    $('p-rot-row').hidden = !P.rot;
    $('p-rot').value = p.rot;
    $('p-rot-out').textContent = p.rot + '\u00b0';
    $('shuffle').hidden = !P.seed;

    const f = st.photo;
    const pct = (v) => (v > 0 ? '+' : '') + Math.round(v * 100) + '%';
    $('f-zoom').value = f.zoom;
    $('f-zoom-out').textContent = Math.round(f.zoom * 100) + '%';
    $('f-pieces').value = fromPieces(f.pieces);
    $('f-pieces-out').textContent = f.pieces;
    $('f-follow').value = f.follow;
    $('f-follow-out').textContent = Math.round(f.follow * 100) + '%';
    for (const k of ['bright', 'contrast', 'sat']) {
      $('f-' + k).value = f[k];
      $('f-' + k + '-out').textContent = pct(f[k]);
    }
    if (st.source === 'photo' && has) drawCrop();

    $('nColors').value = st.nColors;
    $('nColors-out').textContent = st.nColors;
    const photoOpt = $('palette').querySelector('[value=photo]');
    photoOpt.hidden = photoOpt.disabled = st.source !== 'photo';
    $('palette').value = st.source !== 'photo' && st.palette === 'photo' ? 'cathedral' : st.palette;
    $('layout').value = st.layout;
    $('layout-row').hidden = st.source === 'photo';
    $('unpaint').hidden = !st.paint.length;
    $('paper').value = st.print.paper;
    $('roll-row').hidden = st.print.paper !== 'roll';
    $('tint').checked = st.print.tint;
    $('undo').disabled = !past.length;
    $('redo').disabled = !future.length;
    $('view').classList.toggle('painting', brush >= 0);
  }

  function syncColors() {
    const box = $('colors');
    if (brush >= st.nColors) brush = -1;
    while (box.children.length > design.colors.length) box.lastChild.remove();
    while (box.children.length < design.colors.length) box.append(colorRow(box.children.length));
    design.colors.forEach((c, i) => {
      const [code, pick, name, count, btn] = box.children[i].children;
      code.textContent = c.code;
      setVal(pick, c.hex);
      pick.setAttribute('aria-label', `Color ${c.code}`);
      setVal(name, c.name);
      name.setAttribute('aria-label', `Name of glass ${c.code}`);
      count.textContent = design.waiting ? '' : c.count;
      count.title = `${c.count} pieces`;
      btn.setAttribute('aria-pressed', brush === i);
      btn.setAttribute('aria-label', `Paint with ${c.code}`);
    });
    $('view').classList.toggle('painting', brush >= 0);
    $('paint-help').textContent = brush >= 0
      ? `Click pieces in the preview to make them ${design.colors[brush].name}. Press Paint again to stop.`
      : 'Press Paint on a color, then click pieces in the preview to change their glass.';
  }
  function colorRow(i) {
    const row = document.createElement('div');
    row.className = 'color';
    const code = document.createElement('b');
    const pick = document.createElement('input');
    pick.type = 'color';
    pick.addEventListener('input', () => change('hex' + i, () => {
      // a new color gets a new name unless he typed one himself
      st.custom[i] = Object.assign({}, st.custom[i], { hex: pick.value });
    }));
    const name = document.createElement('input');
    name.type = 'text';
    name.maxLength = 40;
    name.spellcheck = false;
    name.addEventListener('change', () => change('name' + i, () => {
      const v = name.value.trim();
      const c = Object.assign({}, st.custom[i]);
      if (v) c.name = v;
      else delete c.name;
      st.custom[i] = c;
    }));
    name.addEventListener('blur', () => design && setVal(name, design.colors[i] ? design.colors[i].name : ''));
    const count = document.createElement('span');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Paint';
    btn.addEventListener('click', () => {
      brush = brush === i ? -1 : i;
      syncColors();
    });
    row.append(code, pick, name, count, btn);
    return row;
  }

  function drawCrop() {
    const c = $('crop');
    const k = Math.min(330 / st.W, 240 / st.H);
    const w = Math.max(8, Math.round(st.W * k)), h = Math.max(8, Math.round(st.H * k));
    c.width = w;
    c.height = h;
    c.style.width = w + 'px';
    c.getContext('2d').drawImage(photoPixels(w, h, { x0: 0, y0: 0, w: st.W, h: st.H }).canvas, 0, 0);
  }

  // ------------------------------------------------------------ files

  let toastTimer = 0;
  function toast(text) {
    const t = $('toast');
    t.textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 6500);
  }
  function download(data, name, type) {
    const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  const fileName = (tail) => (st.name.replace(/[^\w\- ]+/g, '').trim() || 'Stained glass') + tail;
  function project() {
    const out = { app: 'tammys-glass', st, photo: photos.has(photoId) ? photos.get(photoId).url : null };
    if (design && !design.waiting && builtKey === linesKey(st, photoId)) {
      const r = (v) => Math.round(v * 1e6) / 1e6;
      const { x, y, edges, labs } = design.keep;
      out.lines = { x: x.map(r), y: y.map(r), edges, labs: labs.map((l) => l && l.map((v) => Math.round(v * 100) / 100)) };
    }
    return out;
  }
  function readLines(l) {
    if (!l || ![l.x, l.y, l.edges, l.labs].every(Array.isArray) || l.x.length !== l.y.length) return null;
    const ok = (v) => typeof v === 'number' && isFinite(v) && Math.abs(v) < 200;
    if (!l.x.every(ok) || !l.y.every(ok)) return null;
    if (!l.edges.every((e) => Array.isArray(e) && e.length === 2 && e.every((v) => Number.isInteger(v) && v >= 0 && v < l.x.length))) return null;
    if (!l.labs.every((c) => c === null || (Array.isArray(c) && c.length === 3 && c.every(ok)))) return null;
    return { x: l.x, y: l.y, edges: l.edges, labs: l.labs };
  }

  let saveTimer = 0;
  function autosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify(project()));
      } catch (e) {
        /* private window or storage full: Save still works */
      }
    }, 500);
  }

  /** Accept only sensible values from a file, so a damaged one cannot break the page. */
  function sanitize(raw) {
    const d = SG.defaults();
    const num = (v, lo, hi, or) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : or);
    const one = (v, list, or) => (list.includes(v) ? v : or);
    const o = (v) => (v && typeof v === 'object' ? v : {});
    const r = o(raw), p = o(r.pattern), f = o(r.photo), q = o(r.print);
    if (typeof r.name === 'string' && r.name.trim()) d.name = r.name.slice(0, 60);
    for (const k of ['W', 'H', 'border', 'minPiece', 'gap', 'edge', 'line']) d[k] = num(r[k], LIMITS[k][0], LIMITS[k][1], d[k]);
    d.shape = one(r.shape, ['rect', 'oval', 'arch'], d.shape);
    d.method = one(r.method, Object.keys(SG.METHODS), d.method);
    d.source = one(r.source, ['pattern', 'photo'], d.source);
    d.nColors = Math.round(num(r.nColors, 2, C.MAX, d.nColors));
    d.palette = one(r.palette, ['photo', ...Object.keys(C.PALETTES)], d.palette);
    d.layout = one(r.layout, ['pattern', 'rings', 'sweep', 'random'], d.layout);
    d.pattern = {
      id: one(p.id, Object.keys(SG.patterns), d.pattern.id), size: num(p.size, 0.5, 12, 1.6), sym: Math.round(num(p.sym, 3, 40, 8)),
      rot: num(p.rot, 0, 90, 0), twist: num(p.twist, -1, 1, 0), wave: num(p.wave, 0, 1.5, 0.6), seed: Math.round(num(p.seed, 1, 1e6, 1)),
    };
    d.photo = {
      zoom: num(f.zoom, 1, 5, 1), x: num(f.x, 0, 1, 0.5), y: num(f.y, 0, 1, 0.5), turn: Math.round(num(f.turn, 0, 3, 0)),
      pieces: Math.round(num(f.pieces, 10, 2000, 150)), follow: num(f.follow, 0, 1, 0.7), style: one(f.style, ['curved', 'straight'], 'curved'),
      bright: num(f.bright, -0.5, 0.5, 0), contrast: num(f.contrast, -0.5, 1, 0.1), sat: num(f.sat, -1, 1.5, 0.25),
    };
    d.print = {
      paper: one(q.paper, Object.keys(SG.print.PAPERS), 'letter'), roll: num(q.roll, LIMITS.roll[0], LIMITS.roll[1], 24), tint: q.tint !== false,
    };
    for (const [k, v] of Object.entries(o(r.custom))) {
      if (!/^\d+$/.test(k) || +k >= C.MAX) continue;
      const c = {};
      if (/^#[0-9a-f]{6}$/i.test(o(v).hex)) c.hex = v.hex;
      if (typeof o(v).name === 'string' && v.name) c.name = v.name.slice(0, 40);
      d.custom[k] = c;
    }
    if (Array.isArray(r.paint)) {
      d.paint = r.paint.filter((m) => m && [m.x, m.y, m.c].every((v) => typeof v === 'number' && isFinite(v)) && m.c >= 0 && m.c < C.MAX)
        .slice(0, 5000).map((m) => ({ x: m.x, y: m.y, c: Math.round(m.c) }));
    }
    return d;
  }
  async function loadProject(data) {
    if (!data || data.app !== 'tammys-glass') throw new Error('not a project');
    let id = 0;
    if (typeof data.photo === 'string' && data.photo.startsWith('data:image/')) id = await store(data.photo);
    const clean = sanitize(data.st);
    const lines = readLines(data.lines);
    if (lines) keptLines.set(linesKey(clean, id), lines);
    return { st: clean, id };
  }

  // ------------------------------------------------------------ wiring

  function wire() {
    for (const [id, [lo, hi]] of Object.entries(LIMITS)) {
      const el = $(id);
      const read = () => {
        const v = SG.parseInches(el.value);
        return v >= lo - 1e-9 && v <= hi + 1e-9 ? v : NaN;
      };
      el.addEventListener('input', () => el.classList.toggle('bad', isNaN(read())));
      el.addEventListener('change', () => {
        const v = read();
        if (isNaN(v)) {
          toast(`Enter a size from ${SG.fmt(lo)} to ${SG.fmt(hi)} inches, like 10.5 or 10 1/2.`);
          el.value = SG.fmt(id === 'roll' ? st.print.roll : st[id]);
          el.classList.remove('bad');
          return;
        }
        change(id, () => {
          if (id === 'roll') st.print.roll = v;
          else st[id] = v;
        });
        el.value = SG.fmt(v);
      });
      el.addEventListener('keydown', (e) => e.key === 'Enter' && el.blur());
    }
    $('name').addEventListener('input', () => change('name', () => (st.name = $('name').value)));
    $('name').addEventListener('blur', () => {
      if (!st.name.trim()) change('name', () => (st.name = 'My stained glass'));
      $('name').value = st.name;
    });
    const select = (id, fn) => $(id).addEventListener('change', () => change(id, () => fn($(id).value)));
    select('shape', (v) => (st.shape = v));
    select('layout', (v) => (st.layout = v));
    select('paper', (v) => (st.print.paper = v));
    select('palette', (v) => {
      st.palette = v;
      st.custom = {};
    });
    $('tint').addEventListener('change', () => change('tint', () => (st.print.tint = $('tint').checked)));
    const radios = (name, fn) => document.querySelectorAll(`input[name=${name}]`).forEach((r) => r.addEventListener('change', () => r.checked && fn(r.value)));
    radios('method', (v) => change('method', () => {
      st.method = v;
      const { gap, edge, line } = SG.METHODS[v];
      Object.assign(st, { gap, edge, line });
    }));
    radios('source', (v) => change('source', () => {
      st.source = v;
      const next = v === 'photo' ? 'photo' : 'cathedral';
      if (v === 'photo' ? st.palette !== 'photo' : st.palette === 'photo') {
        st.palette = next;
        st.custom = {};
      }
    }));
    radios('style', (v) => change('style', () => (st.photo.style = v)));
    radios('view', (v) => {
      view = v;
      paintView();
    });
    const slide = (id, fn) => $(id).addEventListener('input', () => change(id, () => fn(+$(id).value)));
    slide('p-size', (v) => (st.pattern.size = v));
    slide('p-sym', (v) => (st.pattern.sym = v));
    slide('p-twist', (v) => (st.pattern.twist = v));
    slide('p-wave', (v) => (st.pattern.wave = v));
    slide('p-rot', (v) => (st.pattern.rot = v));
    slide('f-zoom', (v) => (st.photo.zoom = v));
    slide('f-pieces', (v) => (st.photo.pieces = toPieces(v)));
    slide('f-follow', (v) => (st.photo.follow = v));
    slide('f-bright', (v) => (st.photo.bright = v));
    slide('f-contrast', (v) => (st.photo.contrast = v));
    slide('f-sat', (v) => (st.photo.sat = v));
    slide('nColors', (v) => {
      st.nColors = v;
      st.paint = st.paint.filter((m) => m.c < v);
      if (st.source === 'photo' && st.palette === 'photo') st.custom = {};
    });
    $('shuffle').onclick = () => change('shuffle' + Date.now(), () => (st.pattern.seed = (st.pattern.seed % 99999) + 1));
    $('unpaint').onclick = () => change('unpaint', () => (st.paint = []));

    // photo
    $('pick').onclick = $('repick').onclick = () => $('photo-file').click();
    $('photo-file').addEventListener('change', (e) => {
      takePhoto(e.target.files[0]);
      e.target.value = '';
    });
    $('turn').onclick = () => change('turn' + Date.now(), () => (st.photo.turn = (st.photo.turn + 1) % 4));
    $('match').onclick = () => change('match', () => {
      const img = turned();
      // keep the longer side and round the other to an eighth of an inch
      const long = Math.max(st.W, st.H), r = img.width / img.height;
      const eighth = (v) => Math.max(LIMITS.W[0], Math.min(LIMITS.W[1], Math.round(v * 8) / 8));
      if (r >= 1) Object.assign(st, { W: long, H: eighth(long / r) });
      else Object.assign(st, { H: long, W: eighth(long * r) });
      Object.assign(st.photo, { zoom: 1, x: 0.5, y: 0.5 });
    });
    let drag = null;
    $('crop').addEventListener('pointerdown', (e) => {
      drag = { x: e.clientX, y: e.clientY, px: st.photo.x, py: st.photo.y, key: 'drag' + Date.now() };
      $('crop').setPointerCapture(e.pointerId);
    });
    $('crop').addEventListener('pointermove', (e) => {
      if (!drag) return;
      const f = frame();
      const per = f.w / $('crop').getBoundingClientRect().width;
      const move = (from, d, room) => (room > 0.5 ? Math.max(0, Math.min(1, from - (d * per) / room)) : from);
      lastTime = Date.now(); // one drag is one undo step
      change(drag.key, () => {
        st.photo.x = move(drag.px, e.clientX - drag.x, f.img.width - f.w);
        st.photo.y = move(drag.py, e.clientY - drag.y, f.img.height - f.h);
      });
    });
    for (const n of ['pointerup', 'pointercancel']) $('crop').addEventListener(n, () => (drag = null));
    let depth = 0;
    const files = (e) => e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    addEventListener('dragenter', (e) => files(e) && (depth++, document.body.classList.add('dragging')));
    addEventListener('dragleave', (e) => files(e) && --depth <= 0 && document.body.classList.remove('dragging'));
    addEventListener('dragover', (e) => files(e) && e.preventDefault());
    addEventListener('drop', (e) => {
      if (!files(e)) return;
      e.preventDefault();
      depth = 0;
      document.body.classList.remove('dragging');
      const file = e.dataTransfer.files[0];
      if (file && /\.json$/i.test(file.name)) openProject(file);
      else takePhoto(file);
    });

    // preview
    const cv = $('view'), tip = $('tip');
    cv.addEventListener('mousemove', (e) => {
      const p = pieceAt(e);
      if (p !== hover) {
        hover = p;
        paintView();
      }
      tip.hidden = !p;
      if (p) {
        const c = design.colors[p.color];
        tip.textContent = `Piece ${p.num}: ${c.code} ${c.name}, ${SG.fmt(p.box.w, 8)} x ${SG.fmt(p.box.h, 8)} in`;
        tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14) + 'px';
        tip.style.top = Math.min(innerHeight - tip.offsetHeight - 8, e.clientY + 16) + 'px';
      }
    });
    cv.addEventListener('mouseleave', () => {
      tip.hidden = true;
      if (hover) {
        hover = null;
        paintView();
      }
    });
    cv.addEventListener('click', (e) => {
      const p = brush >= 0 && builtKey === linesKey(st, photoId) ? pieceAt(e) : null;
      if (!p) return;
      change('paint' + p.num + '-' + Date.now(), () => {
        st.paint = st.paint.filter((m) => !G.inside(p.cut, m.x, m.y));
        st.paint.push({ x: p.cx, y: p.cy, c: brush });
      });
    });
    const setZoom = (z) => {
      zoom = Math.max(1, Math.min(8, z));
      paintView();
    };
    $('zoom-in').onclick = () => setZoom(zoom * 1.4);
    $('zoom-out').onclick = () => setZoom(zoom / 1.4);
    $('zoom-fit').onclick = () => setZoom(1);
    new ResizeObserver(() => paintView()).observe($('scroller'));

    // files
    $('undo').onclick = () => travel(past, future);
    $('redo').onclick = () => travel(future, past);
    addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && brush >= 0) {
        brush = -1;
        syncColors();
      }
      if (!(e.ctrlKey || e.metaKey) || (e.target.matches && e.target.matches('input:not([type=range]):not([type=radio]):not([type=checkbox])'))) return;
      const k = e.key.toLowerCase();
      if (k === 'z' && !e.shiftKey) travel(past, future);
      else if (k === 'y' || (k === 'z' && e.shiftKey)) travel(future, past);
      else return;
      e.preventDefault();
    });
    $('save').onclick = () => download(JSON.stringify(project()), fileName('.json'), 'application/json');
    $('open').onclick = () => $('open-file').click();
    const openProject = async (file) => {
      if (!file) return;
      try {
        const p = await loadProject(JSON.parse(await readAs(file, 'readAsText')));
        past.push(snap());
        future.length = 0;
        st = p.st;
        photoId = p.id;
        refresh();
      } catch (e) {
        toast('That file is not a saved design from this page.');
      }
    };
    $('open-file').addEventListener('change', (e) => {
      openProject(e.target.files[0]);
      e.target.value = '';
    });
    $('fresh').onclick = () => {
      change('fresh' + Date.now(), () => {
        st = SG.defaults();
        photoId = 0;
      });
      toast('Started a new design. Undo brings the last one back.');
    };
    $('picture').onclick = () => {
      const k = Math.min(200, 4000 / Math.max(st.W, st.H));
      const c = document.createElement('canvas');
      c.width = Math.round(st.W * k);
      c.height = Math.round(st.H * k);
      SG.render.draw(c.getContext('2d'), design, k, view === 'numbers' ? 'numbers' : 'glass', {});
      c.toBlob((b) => download(b, fileName('.png')), 'image/png');
    };
    for (const [id, tail] of [['shapes', ' - paper shapes.pdf'], ['layout', ' - full-size layout.pdf'], ['guide', ' - assembly guide.pdf']]) {
      $('pdf-' + id).onclick = async () => {
        $('busy').hidden = false;
        await new Promise((r) => setTimeout(r, 30));
        try {
          download(await SG.print[id](design, st).bytes(), fileName(tail), 'application/pdf');
        } catch (e) {
          console.error(e);
          toast('The PDF could not be made. ' + (e && e.message ? e.message : ''));
        }
        $('busy').hidden = true;
      };
    }

    // lists
    for (const [id, p] of Object.entries(SG.print.PAPERS)) $('paper').append(new Option(p.label, id));
    $('palette').append(new Option('From the photo', 'photo'));
    for (const [id, p] of Object.entries(C.PALETTES)) $('palette').append(new Option(p.label, id));
    const ids = Object.keys(SG.patterns);
    const choose = (id) => change('pattern-' + id, () => {
      const P = SG.patterns[id];
      Object.assign(st.pattern, { id, size: P.size, rot: 0, twist: 0, wave: 0.6 });
      if (P.sym) st.pattern.sym = P.sym[2];
    });
    ids.forEach((id, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.id = id;
      b.title = SG.patterns[id].label;
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', SG.patterns[id].label);
      const c = document.createElement('canvas');
      c.width = c.height = 116;
      b.append(c);
      b.onclick = () => choose(id);
      b.addEventListener('keydown', (e) => {
        const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!d) return;
        e.preventDefault();
        const n = ids[(i + d + ids.length) % ids.length];
        choose(n);
        document.querySelector(`#gallery [data-id=${n}]`).focus();
      });
      $('gallery').append(b);
    });
    // little previews, one at a time so the page stays quick
    let i = 0;
    const thumb = () => {
      const id = ids[i++];
      if (!id) return;
      const t = SG.defaults(), P = SG.patterns[id];
      Object.assign(t, { W: 8, H: 8, minPiece: 0.25, line: 0.2 });
      Object.assign(t.pattern, { id, size: P.big ? 4 : P.size * 0.95, sym: P.sym ? P.sym[2] : 8 });
      const c = document.querySelector(`#gallery [data-id=${id}] canvas`);
      SG.render.draw(c.getContext('2d'), SG.build(t), c.width / 8, 'glass', { plain: true });
      setTimeout(thumb, 15);
    };
    setTimeout(thumb, 400);
  }

  async function start() {
    wire();
    try {
      const saved = localStorage.getItem(KEY);
      if (saved) {
        const p = await loadProject(JSON.parse(saved));
        st = p.st;
        photoId = p.id;
      }
    } catch (e) {
      /* nothing usable saved */
    }
    refresh();
  }
  start();
})();
