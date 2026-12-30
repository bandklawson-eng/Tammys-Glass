/* Draws the finished panel on screen: glass texture, light and metal lines. */
(function (root) {
  'use strict';
  const SG = (root.SG = root.SG || {});
  const G = SG.geom, C = SG.colors;
  let grain = null;

  /** A soft streaky texture, like light through rolled glass. */
  function texture() {
    if (grain) return grain;
    const n = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = n;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(n, n);
    const rand = G.rng(5);
    const layer = (fx, fy) => {
      const g = Array.from({ length: fx * fy }, () => rand());
      const s = (t) => t * t * (3 - 2 * t);
      return (x, y) => {
        const u = (x / n) * fx, v = (y / n) * fy;
        const i = Math.floor(u), j = Math.floor(v), a = s(u - i), b = s(v - j);
        const at = (p, q) => g[(q % fy) * fx + (p % fx)];
        return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
      };
    };
    const l1 = layer(5, 3), l2 = layer(28, 6), l3 = layer(90, 26);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = l1(x, y) * 0.5 + l2(x, y) * 0.32 + l3(x, y) * 0.18 - 0.5;
        const o = (y * n + x) * 4;
        const w = v > 0 ? 255 : 0;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = w;
        img.data[o + 3] = Math.min(255, Math.abs(v) * 210);
      }
    }
    ctx.putImageData(img, 0, 0);
    return (grain = cv);
  }

  function trace(ctx, pts) {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
  }

  /** k is pixels per inch. mode: glass | numbers. opt.hard marks tricky pieces. */
  function draw(ctx, d, k, mode, opt) {
    opt = opt || {};
    ctx.save();
    ctx.scale(k, k);
    ctx.lineJoin = 'round';
    const metal = '#26282b';
    trace(ctx, d.outline);
    ctx.fillStyle = metal;
    ctx.fill();
    const glass = mode === 'glass' && !opt.plain;
    const pat = glass ? ctx.createPattern(texture(), 'repeat') : null;
    const rand = G.rng(11);
    for (const p of d.pieces) {
      const hex = d.colors[p.color].hex;
      trace(ctx, p.poly);
      ctx.fillStyle = mode === 'numbers' ? C.mix(hex, '#ffffff', 0.45) : hex;
      ctx.fill();
      if (glass) {
        const a = (rand() - 0.5) * 0.9;
        const s = 0.026;
        pat.setTransform(new DOMMatrix().translateSelf(rand() * 9, rand() * 9).rotateSelf((a * 180) / Math.PI).scaleSelf(s));
        ctx.fillStyle = pat;
        ctx.fill();
        const b = p.box;
        const g = ctx.createLinearGradient(b.x0, b.y0, b.x1, b.y1);
        g.addColorStop(0, 'rgba(255,255,255,.2)');
        g.addColorStop(0.5, 'rgba(255,255,255,0)');
        g.addColorStop(1, 'rgba(0,0,0,.14)');
        ctx.fillStyle = g;
        ctx.fill();
      }
    }
    ctx.strokeStyle = metal;
    ctx.lineWidth = mode === 'numbers' ? Math.max(d.gap, 1.2 / k) : Math.max(d.line, 1 / k);
    for (const p of d.pieces) {
      trace(ctx, p.poly);
      ctx.stroke();
    }
    if (glass && d.line * k > 3) {
      ctx.strokeStyle = 'rgba(210,218,226,.2)';
      ctx.lineWidth = d.line * 0.3;
      for (const p of d.pieces) {
        trace(ctx, p.poly);
        ctx.stroke();
      }
    }
    if (opt.hard) {
      for (const p of d.pieces) {
        if (!p.hard) continue;
        trace(ctx, p.cut);
        ctx.fillStyle = 'rgba(255,255,255,.55)';
        ctx.fill();
        ctx.strokeStyle = '#e02f1f';
        ctx.lineWidth = Math.max(0.05, 3 / k);
        ctx.stroke();
      }
    }
    if (opt.hover) {
      trace(ctx, opt.hover.cut);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(0.04, 3 / k);
      ctx.stroke();
    }
    ctx.restore();
    if (mode === 'numbers') {
      ctx.fillStyle = '#111';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const p of d.pieces) {
        const s = Math.min(22 * (opt.dpr || 1), (1.84 * p.r * k) / Math.hypot(SG.textWidth(p.label, 1, true), 0.72));
        if (s < 5 * (opt.dpr || 1)) continue;
        ctx.font = `bold ${s}px Helvetica, Arial, sans-serif`;
        ctx.fillText(p.label, p.cx * k, p.cy * k);
      }
    }
  }

  SG.render = { draw };
})(typeof globalThis !== 'undefined' ? globalThis : this);
