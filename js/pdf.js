/*
 * A small PDF writer that works in inches from the top left corner.
 * Everything is drawn as lines and text, so prints are sharp at any size and
 * one inch in the design is exactly one inch (72 points) on paper.
 */
(function (root) {
  'use strict';
  const SG = (root.SG = root.SG || {});

  // Helvetica character widths, codes 32-126, in thousandths of the text size
  const REG = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  const BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

  /** Text a standard PDF font can show; anything else becomes "?". */
  function clean(s) {
    return String(s)
      .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/\u2026/g, '...')
      .replace(/[^\x20-\x7e\xa1-\xff]/g, '?');
  }
  function textWidth(s, size, bold) {
    const t = bold ? BOLD : REG;
    let w = 0;
    for (const ch of clean(s)) w += t[ch.charCodeAt(0) - 32] || 556;
    return (w * size) / 1000;
  }
  const n = (v) => {
    const s = (Math.abs(v) < 5e-6 ? 0 : v).toFixed(5);
    return s.replace(/\.?0+$/, '');
  };
  const rgb = (hex) => SG.colors.hexToRgb(hex).map((v) => n(v / 255)).join(' ');

  class Graphics {
    constructor(pdf) {
      this.pdf = pdf;
      this.ops = [];
      this.uses = new Set();
    }
    op(s) {
      this.ops.push(s);
      return this;
    }
    save() { return this.op('q'); }
    restore() { return this.op('Q'); }
    translate(x, y) { return this.op(`1 0 0 1 ${n(x)} ${n(y)} cm`); }
    scale(k) { return this.op(`${n(k)} 0 0 ${n(k)} 0 0 cm`); }
    /** Quarter turn: the drawing's top ends up on the right. Shift by its height first. */
    turn() { return this.op('0 1 -1 0 0 0 cm'); }
    clipRect(x, y, w, h) { return this.op(`${n(x)} ${n(y)} ${n(w)} ${n(h)} re W n`); }
    path(pts, open) {
      this.ops.push(pts.map((p, i) => `${n(p[0])} ${n(p[1])} ${i ? 'l' : 'm'}`).join(' ') + (open ? '' : ' h'));
      return this;
    }
    style(o) {
      if (o.fill) this.op(rgb(o.fill) + ' rg');
      if (o.stroke) this.op(`${rgb(o.stroke)} RG ${n(o.lw || 0.007)} w 1 j 1 J [${(o.dash || []).map(n).join(' ')}] 0 d`);
      return this;
    }
    paint(o) {
      return this.op(o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S');
    }
    poly(pts, o) { return this.style(o).path(pts).paint(o); }
    line(pts, o) { return this.style(o).path(pts, true).op('S'); }
    rect(x, y, w, h, o) { return this.style(o).op(`${n(x)} ${n(y)} ${n(w)} ${n(h)} re`).paint(o); }
    circle(x, y, r, o) {
      const k = 0.5522847 * r;
      this.style(o).op(
        `${n(x + r)} ${n(y)} m ${n(x + r)} ${n(y + k)} ${n(x + k)} ${n(y + r)} ${n(x)} ${n(y + r)} c ` +
        `${n(x - k)} ${n(y + r)} ${n(x - r)} ${n(y + k)} ${n(x - r)} ${n(y)} c ` +
        `${n(x - r)} ${n(y - k)} ${n(x - k)} ${n(y - r)} ${n(x)} ${n(y - r)} c ` +
        `${n(x + k)} ${n(y - r)} ${n(x + r)} ${n(y - k)} ${n(x + r)} ${n(y)} c h`
      );
      return this.paint(o);
    }
    /** size is in inches; o: align (0 left, 0.5 centre, 1 right), bold, color, turned */
    text(s, x, y, size, o) {
      o = o || {};
      s = clean(s);
      const shift = (o.align || 0) * textWidth(s, size, o.bold);
      const m = o.turned ? `0 1 1 0 ${n(x)} ${n(y - shift)}` : `1 0 0 -1 ${n(x - shift)} ${n(y)}`;
      return this.op(`${rgb(o.color || '#111111')} rg BT /${o.bold ? 'B' : 'R'} ${n(size)} Tf ${m} Tm (${s.replace(/[\\()]/g, '\\$&')}) Tj ET`);
    }
    /** Word-wrapped text; returns the y just below the last line. */
    wrap(s, x, y, size, width, o) {
      let line = '';
      for (const w of clean(s).split(' ')) {
        const t = line ? line + ' ' + w : w;
        if (line && textWidth(t, size, o && o.bold) > width) {
          this.text(line, x, y, size, o);
          y += size * 1.35;
          line = w;
        } else line = t;
      }
      if (line) {
        this.text(line, x, y, size, o);
        y += size * 1.35;
      }
      return y;
    }
    use(form) {
      this.uses.add(form);
      return this.op(`/${form.name} Do`);
    }
  }

  class Pdf {
    constructor(title) {
      this.title = title;
      this.pages = [];
      this.forms = [];
    }
    page(w, h) {
      const g = new Graphics(this);
      g.w = w;
      g.h = h;
      this.pages.push(g);
      return g;
    }
    /** A drawing that can be placed many times without storing it again. */
    form(x, y, w, h) {
      const g = new Graphics(this);
      g.box = [x, y, x + w, y + h];
      g.name = 'F' + (this.forms.length + 1);
      this.forms.push(g);
      return g;
    }
    async bytes() {
      const enc = (s) => {
        const b = new Uint8Array(s.length);
        for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255;
        return b;
      };
      const objs = [];
      const add = (body) => objs.push(body); // object number is the new length
      const stream = async (dict, text) => {
        let data = enc(text), filter = '';
        if (typeof CompressionStream !== 'undefined') {
          const z = new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate')));
          data = new Uint8Array(await z.arrayBuffer());
          filter = ' /Filter /FlateDecode';
        }
        return { head: `<< ${dict}${filter} /Length ${data.length} >>\nstream\n`, data, tail: '\nendstream' };
      };
      const reg = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
      const bold = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
      const res = (g) => {
        const x = Array.from(g.uses).map((f) => `/${f.name} ${f.obj} 0 R`).join(' ');
        return `/Resources << /Font << /R ${reg} 0 R /B ${bold} 0 R >>${x ? ` /XObject << ${x} >>` : ''} >>`;
      };
      for (const f of this.forms) {
        f.obj = add(await stream(`/Type /XObject /Subtype /Form /BBox [${f.box.map(n).join(' ')}] ${res(f)}`, f.ops.join('\n')));
      }
      const tree = objs.length + 1;
      add('');
      const kids = [];
      for (const p of this.pages) {
        const W = n(p.w * 72), H = n(p.h * 72);
        const c = add(await stream('', `q 72 0 0 -72 0 ${H} cm\n${p.ops.join('\n')}\nQ`));
        kids.push(add(`<< /Type /Page /Parent ${tree} 0 R /MediaBox [0 0 ${W} ${H}] ${res(p)} /Contents ${c} 0 R >>`));
      }
      objs[tree - 1] = `<< /Type /Pages /Count ${kids.length} /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] >>`;
      const cat = add(`<< /Type /Catalog /Pages ${tree} 0 R /ViewerPreferences << /PrintScaling /None /PickTrayByPDFSize true >> >>`);
      const inf = add(`<< /Title (${clean(this.title).replace(/[\\()]/g, '\\$&')}) /Creator (Tammy's Glass) >>`);
      const parts = [enc('%PDF-1.6\n%\xe2\xe3\xcf\xd3\n')];
      let at = parts[0].length;
      const push = (b) => {
        parts.push(b);
        at += b.length;
      };
      const where = [];
      objs.forEach((o, i) => {
        where.push(at);
        push(enc(`${i + 1} 0 obj\n`));
        if (typeof o === 'string') push(enc(o));
        else {
          push(enc(o.head));
          push(o.data);
          push(enc(o.tail));
        }
        push(enc('\nendobj\n'));
      });
      const x = at;
      push(enc(
        `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${where.map((v) => String(v).padStart(10, '0') + ' 00000 n \n').join('')}` +
        `trailer\n<< /Size ${objs.length + 1} /Root ${cat} 0 R /Info ${inf} 0 R >>\nstartxref\n${x}\n%%EOF\n`
      ));
      const out = new Uint8Array(at);
      let o = 0;
      for (const p of parts) {
        out.set(p, o);
        o += p.length;
      }
      return out;
    }
  }

  SG.Pdf = Pdf;
  SG.textWidth = textWidth;
})(typeof globalThis !== 'undefined' ? globalThis : this);
