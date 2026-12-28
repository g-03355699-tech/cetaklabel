'use strict';
// Menukar reka bentuk label kepada piksel printer dan arahan TSPL.
const DPMM = 8; // 203 dpi
const MAX_DOTS = 864; // lebar cetakan maksimum 108 mm
const dots = mm => Math.round(mm * DPMM);

// Fon dalaman TSPL. w dan h ialah saiz sel setiap aksara dalam titik; pt bermaksud
// fon boleh skala yang saiznya diberi dalam poin. Tidak semua printer ada semuanya.
const PFONTS = {
  1: { w: 8, h: 12, label: T('Fon 1, biasa kecil') },
  2: { w: 12, h: 20, label: T('Fon 2, biasa') },
  3: { w: 16, h: 24, label: T('Fon 3, biasa sederhana') },
  4: { w: 24, h: 32, label: T('Fon 4, biasa besar') },
  5: { w: 32, h: 48, label: T('Fon 5, huruf besar'), upper: true },
  6: { w: 14, h: 19, label: T('Fon 6, OCR-B kecil') },
  7: { w: 21, h: 27, label: T('Fon 7, OCR-B besar') },
  8: { w: 14, h: 25, label: T('Fon 8, OCR-A') },
  9: { w: 9, h: 17, label: T('Fon 9, kecil tinggi') },
  0: { pt: true, label: T('Fon 0, boleh skala') },
  'ROMAN.TTF': { pt: true, label: T('ROMAN.TTF, boleh skala'), fixed: true },
  '1.EFT': { w: 8, h: 12, label: 'EPL 1' }, '2.EFT': { w: 10, h: 16, label: 'EPL 2' }, '3.EFT': { w: 12, h: 20, label: 'EPL 3' },
  '4.EFT': { w: 14, h: 24, label: 'EPL 4' }, '5.EFT': { w: 32, h: 48, label: 'EPL 5', upper: true },
  'A.FNT': { w: 6, h: 9, label: 'ZPL A' }, 'B.FNT': { w: 9, h: 11, label: 'ZPL B', upper: true }, 'D.FNT': { w: 12, h: 18, gap: 2, label: 'ZPL D' },
  'E8.FNT': { w: 20, h: 28, label: 'ZPL E, OCR-B' }, 'F.FNT': { w: 16, h: 26, label: 'ZPL F' }, 'G.FNT': { w: 48, h: 60, label: 'ZPL G' },
  'H8.FNT': { w: 19, h: 21, label: 'ZPL H, OCR-A', upper: true },
};
const PORDER = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'ROMAN.TTF', ...Object.keys(PFONTS).filter(k => /\.(EFT|FNT)$/.test(k))];
const PDEFAULT = ['1', '2', '3', '4', '5', '6', '7', '8', '0', 'D.FNT'];
const ptDots = pt => pt * 203 / 72;
const ruler = document.createElement('canvas').getContext('2d');
const scalableFace = f => (f === '0' ? 'bold 100px "Arial Narrow", "Liberation Sans Narrow", Arial, sans-serif' : 'bold 100px "Times New Roman", serif');

// Ukuran satu fon pada satu saiz. Lebar fon boleh skala hanyalah anggaran.
function pmetric(f, mx, my) {
  const F = PFONTS[f];
  if (!F.pt) return { f, mx, my, h: F.h * my, cw: F.w * mx, width: s => Math.max(0, s.length * F.w - (F.gap || 0)) * mx };
  if (F.fixed) mx = my;
  return { f, mx, my, h: Math.round(ptDots(my)), width: s => { ruler.font = scalableFace(f); return Math.ceil(ruler.measureText(s).width / 100 * ptDots(mx)); } };
}
const pcell = s => { const [f, m] = s.split('x'); return pmetric(f, +m, +m); };
const ofText = o => (PFONTS[o.pf].pt ? pmetric(o.pf, o.ptw, o.pth) : pmetric(o.pf, o.mx, o.my));

// Saiz lebih kecil yang seterusnya, atau null jika tiada lagi.
function smaller(c) {
  if (PFONTS[c.f].pt) return c.my > 6 ? pmetric(c.f, Math.max(4, Math.round(c.mx * 0.9)), Math.max(6, Math.floor(c.my * 0.9))) : null;
  if (c.mx > 1 || c.my > 1) return pmetric(c.f, Math.max(1, c.mx - 1), Math.max(1, c.my - 1));
  return /^[2-5]$/.test(c.f) ? pmetric(String(c.f - 1), 1, 1) : null;
}
const isAscii = s => /^[\x20-\x7e\n]*$/.test(s);

function pad(n, l) { return String(n).padStart(l, '0'); }

function builtins(now, no, digits) {
  // Nama Malaysia dan Inggeris sentiasa diterima, supaya label lama kekal berfungsi.
  const v = {
    TARIKH: `${pad(now.getDate(), 2)}/${pad(now.getMonth() + 1, 2)}/${now.getFullYear()}`,
    MASA: `${pad(now.getHours(), 2)}:${pad(now.getMinutes(), 2)}`,
    NO: pad(no, digits),
  };
  return { ...v, DATE: v.TARIKH, TIME: v.MASA };
}

const FIELD = /\{\{\s*([^{}]+?)\s*\}\}/g;
function fill(text, vars) {
  if (!vars) return text;
  return String(text).replace(FIELD, (m, k) => {
    const v = vars[k.toUpperCase()];
    return v === undefined ? m : v;
  });
}
function fieldsOf(doc) {
  const out = new Map();
  for (const o of doc.objects) if (o.text) for (const m of o.text.matchAll(FIELD)) if (!out.has(m[1].toUpperCase())) out.set(m[1].toUpperCase(), m[1]);
  return out;
}

function newCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, w); c.height = Math.max(1, h);
  const g = c.getContext('2d', { willReadFrequently: true });
  return [c, g];
}

function wrapLines(text, width, measure) {
  const out = [];
  for (const para of text.replace(/\r/g, '').split('\n')) {
    let line = '';
    for (let word of para.split(' ')) {
      const joined = line === '' ? word : line + ' ' + word;
      if (measure(joined) <= width) { line = joined; continue; }
      if (line !== '') { out.push(line); line = ''; }
      while (word.length > 1 && measure(word) > width) {
        let n = word.length - 1;
        while (n > 1 && measure(word.slice(0, n)) > width) n--;
        out.push(word.slice(0, n)); word = word.slice(n);
      }
      line = word;
    }
    out.push(line);
  }
  return out;
}

// Setiap pelukis menerima kotak w x h (titik, sebelum putaran), melukis ke g,
// dan memulangkan teks fon dalaman dalam koordinat kotak yang sama.
const painters = {
  text(o, g, w, h, text, warn) {
    if (o.font === 'printer' && isAscii(text)) return printerText(o, w, h, text, warn);
    if (o.font === 'printer') warn(T('aksara khas tiada dalam fon printer, jadi fon Arial digunakan'));
    const family = o.font === 'printer' ? 'Arial' : o.font;
    let px = o.font === 'printer' ? ofText(o).h : o.size * 203 / 72;
    const layout = () => {
      g.font = `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${px}px "${family}", Arial, sans-serif`;
      const lines = wrapLines(text, w, s => g.measureText(s).width);
      const wide = Math.max(...lines.map(l => g.measureText(l).width));
      return { lines, lh: px * 1.18, fits: lines.length * px * 1.18 <= h + 1 && wide <= w + 1 };
    };
    let l = layout();
    const broken = () => o.shrink && !l.fits;
    while (broken() && px > 10) { px = Math.max(10, px * 0.94); l = layout(); }
    if (!l.fits) warn(T('teks tidak muat dalam kotaknya'));
    g.fillStyle = '#000'; g.textBaseline = 'middle'; g.textAlign = o.align;
    const x = o.align === 'center' ? w / 2 : o.align === 'right' ? w : 0;
    l.lines.forEach((s, i) => g.fillText(s, x, (i + 0.5) * l.lh));
    return [];
  },

  barcode(o, g, w, h, text, warn) {
    let raw;
    try { raw = bwipjs.raw({ bcid: o.sym, text, includetext: true })[0]; } catch (e) {
      warn(T('kod bar: ') + barcodeError(o.sym)); return placeholder(g, w, h);
    }
    const total = raw.sbs.reduce((a, b) => a + b, 0);
    const k = Math.floor(w / total);
    if (k < 1) { warn(TL(`kod bar terlalu sempit, perlu sekurang-kurangnya ${Math.ceil(total * 2 / DPMM)} mm`, `the barcode is too narrow, it needs at least ${Math.ceil(total * 2 / DPMM)} mm`)); return placeholder(g, w, h); }
    if (k < 2) warn(TL(`kod bar halus dan mungkin sukar diimbas, lebarkan ke ${Math.ceil(total * 2 / DPMM)} mm`, `the barcode is very fine and may be hard to scan, widen it to ${Math.ceil(total * 2 / DPMM)} mm`));
    const cap = o.showText ? pcell(o.psize || '2x1') : null;
    const bh = cap ? h - cap.h - 4 : h;
    if (bh < 8) { warn(T('kod bar terlalu rendah')); return placeholder(g, w, h); }
    const bw = total * k, x0 = Math.floor((w - bw) / 2);
    g.fillStyle = '#000';
    let x = x0;
    raw.sbs.forEach((n, i) => { if (i % 2 === 0) g.fillRect(x, 0, n * k, bh); x += n * k; });
    if (!cap) return [];
    // EAN dan UPC mengira digit semakan, jadi guna teks daripada pengekod.
    let s = /^(ean|upc|itf)/.test(o.sym) && raw.txt ? raw.txt.map(t => t[0]).join('').replace(/[^0-9]/g, '') : text;
    let c = cap;
    if (c.width(s) > w) c = pcell('1x1');
    if (c.width(s) > w) { warn(T('teks kod bar terlalu panjang')); return []; }
    return [{ x: Math.floor((w - c.width(s)) / 2), y: bh + 4, c, s }];
  },

  qr(o, g, w, h, text, warn) {
    let raw;
    try { raw = bwipjs.raw({ bcid: o.sym, text, ...(o.sym === 'qrcode' ? { eclevel: o.ecl || 'M' } : {}) })[0]; } catch (e) {
      warn(T('kod QR: ') + (text ? T('kandungan terlalu panjang') : T('kandungan kosong'))); return placeholder(g, w, h);
    }
    const k = Math.floor(Math.min(w / raw.pixx, h / raw.pixy));
    if (k < 1) { warn(T('kod QR terlalu kecil untuk kandungannya')); return placeholder(g, w, h); }
    if (k < 3) warn(T('kod QR halus dan mungkin sukar diimbas, besarkan kotaknya'));
    const x0 = Math.floor((w - raw.pixx * k) / 2), y0 = Math.floor((h - raw.pixy * k) / 2);
    g.fillStyle = '#000';
    raw.pixs.forEach((p, i) => { if (p) g.fillRect(x0 + (i % raw.pixx) * k, y0 + Math.floor(i / raw.pixx) * k, k, k); });
    return [];
  },

  image(o, g, w, h, _t, warn) {
    const img = images.get(o.src);
    if (!img || !img.complete || !img.naturalWidth) { warn(T('gambar belum dimuatkan')); return placeholder(g, w, h); }
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, w, h);
    const d = g.getImageData(0, 0, w, h), p = d.data, thr = o.thr ?? 128;
    const lum = new Float32Array(w * h);
    for (let i = 0; i < lum.length; i++) lum[i] = 0.299 * p[i * 4] + 0.587 * p[i * 4 + 1] + 0.114 * p[i * 4 + 2];
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      const v = lum[i] < thr ? 0 : 255;
      if (o.mode === 'dither') {
        const e = (lum[i] - v) / 16;
        if (x + 1 < w) lum[i + 1] += e * 7;
        if (y + 1 < h) { if (x) lum[i + w - 1] += e * 3; lum[i + w] += e * 5; if (x + 1 < w) lum[i + w + 1] += e; }
      }
      p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = v; p[i * 4 + 3] = v ? 0 : 255;
    }
    g.putImageData(d, 0, 0);
    return [];
  },

  rect(o, g, w, h) {
    g.fillStyle = '#000';
    const t = Math.max(1, dots(o.thick));
    if (o.fill || t * 2 >= Math.min(w, h)) g.fillRect(0, 0, w, h);
    else { g.fillRect(0, 0, w, t); g.fillRect(0, h - t, w, t); g.fillRect(0, 0, t, h); g.fillRect(w - t, 0, t, h); }
    return [];
  },

  line(o, g, w, h) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); return []; },
};

function barcodeError(sym) {
  return { ean13: T('EAN-13 perlu 12 atau 13 digit yang sah'), ean8: T('EAN-8 perlu 7 atau 8 digit yang sah'), upca: T('UPC-A perlu 11 atau 12 digit yang sah'), itf14: T('ITF-14 perlu 13 atau 14 digit yang sah'), code39: T('Code 39 hanya menerima huruf besar, nombor dan - . $ / + % ruang') }[sym] || T('kandungan kosong atau tidak sah');
}

function placeholder(g, w, h) {
  g.strokeStyle = '#000'; g.lineWidth = 2; g.setLineDash([6, 6]);
  g.strokeRect(1, 1, w - 2, h - 2);
  g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.stroke();
  g.setLineDash([]);
  return [];
}

function printerText(o, w, h, text, warn) {
  let c = ofText(o), lines, lh;
  for (;;) {
    lines = wrapLines(text, w, c.width);
    lh = c.h + Math.max(2, Math.round(c.h * 0.15));
    if ((lines.length - 1) * lh + c.h <= h && lines.every(l => c.width(l) <= w)) break;
    const next = o.shrink ? smaller(c) : null;
    if (!next) { warn(T('teks tidak muat dalam kotaknya')); break; }
    c = next;
  }
  return lines.map((s, n) => {
    const free = w - c.width(s);
    return { x: o.align === 'center' ? Math.floor(free / 2) : o.align === 'right' ? free : 0, y: n * lh, c, s };
  }).filter(t => t.s.trim() !== '');
}

const images = new Map();
function loadImage(src) {
  if (images.has(src)) return images.get(src).decode().catch(() => {});
  const img = new Image(); img.src = src; images.set(src, img);
  return img.decode().catch(() => {});
}
const loadImages = doc => Promise.all(doc.objects.filter(o => o.type === 'image').map(o => loadImage(o.src)));

// Melukis satu label pada g di (ox, oy). Teks fon dalaman ditambah ke texts.
function renderLabel(doc, vars, g, ox, oy, texts, warnings) {
  const W = dots(doc.w), H = dots(doc.h);
  g.save(); g.beginPath(); g.rect(ox, oy, W, H); g.clip();
  for (const o of doc.objects) {
    const w = Math.max(1, dots(o.w)), h = Math.max(1, dots(o.h)), x = dots(o.x), y = dots(o.y), rot = o.rot || 0;
    const warn = m => warnings && warnings.push({ id: o.id, msg: m });
    const [c, og] = newCanvas(w, h);
    const list = painters[o.type](o, og, w, h, o.text === undefined ? '' : fill(o.text, vars), warn);
    const [vw, vh] = rot % 180 ? [h, w] : [w, h];
    g.save();
    g.translate(ox + x + (rot === 90 || rot === 180 ? vw : 0), oy + y + (rot === 180 || rot === 270 ? vh : 0));
    g.rotate(rot * Math.PI / 180);
    g.imageSmoothingEnabled = false;
    g.drawImage(c, 0, 0);
    g.restore();
    for (const t of list) {
      // Titik mula teks selepas putaran mengikut arah jam.
      const [px, py] = { 0: [t.x, t.y], 90: [vw - t.y, t.x], 180: [vw - t.x, vh - t.y], 270: [t.y, vh - t.x] }[rot];
      texts.push({ x: ox + x + px, y: oy + y + py, rot, c: t.c, s: t.s });
    }
    if (x < 0 || y < 0 || x + vw > W || y + vh > H) warn(T('objek melepasi tepi label'));
  }
  g.restore();
}

// Anggaran rupa fon dalaman untuk paparan; kedudukan dan saiz selnya tepat.
function drawPrinterTexts(g, texts) {
  for (const t of texts) {
    const { cw, h: ch, f } = t.c;
    g.save();
    g.translate(t.x, t.y); g.rotate(t.rot * Math.PI / 180);
    g.fillStyle = '#000'; g.textBaseline = 'middle';
    if (PFONTS[f].pt) {
      g.font = scalableFace(f); g.translate(0, ch * 0.52); g.scale(ptDots(t.c.mx) / 100, ptDots(t.c.my) / 100);
      g.textAlign = 'left'; g.fillText(t.s, 0, 0); g.restore(); continue;
    }
    g.textAlign = 'center';
    g.font = `bold ${ch * 0.92}px Consolas, "DejaVu Sans Mono", monospace`;
    const sx = cw / g.measureText('M').width * 0.94;
    [...t.s].forEach((a, i) => { g.save(); g.translate((i + 0.5) * cw, ch * 0.52); g.scale(sx, 1); g.fillText(a, 0, 0); g.restore(); });
    g.restore();
  }
}

function threshold(g, w, h) {
  const d = g.getImageData(0, 0, w, h), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const v = p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114 < 140 ? 0 : 255;
    p[i] = p[i + 1] = p[i + 2] = v; p[i + 3] = 255;
  }
  g.putImageData(d, 0, 0);
}

function grid(doc) {
  const s = doc.sheet;
  if (!s || !s.on) return { cols: 1, rows: 1, per: 1, w: doc.w, h: doc.h, x0: 0, y0: 0, gx: 0, gy: 0 };
  const cols = Math.max(0, Math.floor((s.w + s.gx + 0.01) / (doc.w + s.gx)));
  const rows = Math.max(0, Math.floor((s.h + s.gy + 0.01) / (doc.h + s.gy)));
  return {
    cols, rows, per: cols * rows, w: s.w, h: s.h, gx: s.gx, gy: s.gy,
    x0: (s.w - cols * doc.w - (cols - 1) * s.gx) / 2, y0: (s.h - rows * doc.h - (rows - 1) * s.gy) / 2,
  };
}

// Menyusun senarai nilai (satu bagi setiap label) menjadi satu halaman kertas.
function renderPage(doc, list, warnings) {
  const L = grid(doc), W = dots(L.w), H = dots(L.h);
  const [c, g] = newCanvas(W, H);
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const texts = [];
  list.forEach((vars, i) => {
    const x = dots(L.x0 + (i % L.cols) * (doc.w + L.gx)), y = dots(L.y0 + Math.floor(i / L.cols) * (doc.h + L.gy));
    renderLabel((vars && vars.$doc) || doc, vars, g, x, y, texts, warnings);
  });
  if (doc.sheet && doc.sheet.on && doc.sheet.cut === 'ticks') {
    // Tanda potong di jidar sahaja, supaya tiada garisan menyentuh kod QR.
    g.fillStyle = '#000';
    const y1 = L.y0 + L.rows * doc.h + (L.rows - 1) * L.gy, x1 = L.x0 + L.cols * doc.w + (L.cols - 1) * L.gx;
    const v = (x, a, b) => g.fillRect(Math.min(W - 1, dots(x)), dots(a), 1, Math.max(1, dots(b) - dots(a)));
    const hz = (y, len) => { const n = Math.min(dots(len), dots(L.x0) - 2); if (n > 0) { g.fillRect(dots(L.x0) - 2 - n, Math.min(H - 1, dots(y)), n, 1); g.fillRect(dots(x1) + 2, Math.min(H - 1, dots(y)), n, 1); } };
    for (let i = 0; i <= L.cols; i++) {
      const x = L.x0 + i * (doc.w + L.gx);
      v(x, Math.max(0, L.y0 - 3), L.y0); v(x, y1, Math.min(L.h, y1 + 3));
      for (let j = 1; j < L.rows; j++) v(x, L.y0 + j * (doc.h + L.gy) - L.gy, L.y0 + j * (doc.h + L.gy));
    }
    for (let j = 0; j < L.rows; j++) { const y = L.y0 + j * (doc.h + L.gy); hz(y, 3); hz(y + doc.h, 3); if (doc.sheet.split) hz(y + doc.sheet.split, 1); }
  } else if (doc.sheet && doc.sheet.on && doc.sheet.cut === 'marks') {
    // Tanda pendek di tepi label dan tanda tambah di pertemuan kotak, dua titik tebal,
    // dalam ruang kosong antara kotak supaya tidak menyentuh teks.
    g.fillStyle = '#000';
    const edge = dots(2), arm = dots(1.25);
    const xs = [], ys = [];
    for (let i = 1; i < L.cols; i++) xs.push(dots(L.x0 + i * doc.w));
    for (let j = 1; j < L.rows; j++) ys.push(dots(L.y0 + j * doc.h));
    for (const x of xs) { g.fillRect(x - 1, 0, 2, edge); g.fillRect(x - 1, H - edge, 2, edge); for (const y of ys) g.fillRect(x - 1, y - arm, 2, arm * 2); }
    for (const y of ys) { g.fillRect(0, y - 1, edge, 2); g.fillRect(W - edge, y - 1, edge, 2); for (const x of xs) g.fillRect(x - arm, y - 1, arm * 2, 2); }
  } else if (doc.sheet && doc.sheet.on && doc.sheet.cut) {
    g.fillStyle = '#000';
    for (let i = 0; i < L.cols; i++) for (let j = 0; j < L.rows; j++) {
      const x = dots(L.x0 + i * (doc.w + L.gx)), y = dots(L.y0 + j * (doc.h + L.gy)), w = dots(doc.w), h = dots(doc.h);
      for (let k = 0; k < w; k += 12) { if (y > 0) g.fillRect(x + k, y, 4, 1); if (y + h < H) g.fillRect(x + k, y + h, 4, 1); }
      for (let k = 0; k < h; k += 12) { if (x > 0) g.fillRect(x, y + k, 1, 4); if (x + w < W) g.fillRect(x + w, y + k, 1, 4); }
    }
  }
  threshold(g, W, H);
  return { canvas: c, g, W, H, texts };
}

const enc = s => new TextEncoder().encode(s);

function tsplHeader(w, h, p) {
  const gap = { gap: `GAP ${p.gap} mm,0 mm`, mark: `BLINE ${p.gap} mm,0 mm`, none: 'GAP 0 mm,0 mm' }[p.media];
  return enc(`\r\nSIZE ${w} mm,${h} mm\r\n${gap}\r\nSPEED ${p.speed}\r\nDENSITY ${p.density}\r\nDIRECTION ${p.flip ? 1 : 0}\r\nREFERENCE 0,0\r\n`);
}

// Halaman -> BITMAP (0 = titik hitam) + TEXT + PRINT.
function tsplPage(page, copies, p) {
  const { g, W, H, texts } = page, w = Math.min(W, MAX_DOTS), wb = Math.ceil(w / 8);
  const px = g.getImageData(0, 0, W, H).data, bits = new Uint8Array(wb * H).fill(255);
  let top = H, bottom = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < w; x++) if (px[(y * W + x) * 4] < 128) {
    bits[y * wb + (x >> 3)] &= ~(128 >> (x & 7));
    if (y < top) top = y; bottom = y;
  }
  const ox = dots(p.offx || 0), oy = dots(p.offy || 0);
  const out = [enc('CLS\r\n')];
  if (bottom >= 0) {
    // Anjakan negatif tidak sah dalam BITMAP, jadi baris/lajur luar dipotong.
    let from = top, left = 0;
    if (oy + from < 0) from = -oy;
    if (ox < 0) left = Math.ceil(-ox / 8);
    const nh = bottom - from + 1, nw = wb - left;
    if (nh > 0 && nw > 0) {
      let data = new Uint8Array(nw * nh);
      for (let y = 0; y < nh; y++) data.set(bits.subarray((from + y) * wb + left, (from + y + 1) * wb), y * nw);
      if (p.invert) data = data.map(b => ~b & 255);
      out.push(enc(`BITMAP ${ox + left * 8},${oy + from},${nw},${nh},0,`), data, enc('\r\n'));
    }
  }
  for (const t of texts) {
    const x = t.x + ox, y = t.y + oy;
    if (x >= 0 && y >= 0) out.push(enc(`TEXT ${x},${y},"${t.c.f}",${t.rot},${t.c.mx},${t.c.my},"${t.s.replace(/"/g, '\\["]')}"\r\n`));
  }
  out.push(enc(`PRINT 1,${copies}\r\n`));
  return out;
}
