'use strict';
// Label magazin pita SMD: label depan (W x 11 mm) dan label atas (W x 37 mm).
// Ukuran mengikut magazin im-AMS/smd-tape-magazine; W ialah lebar pita.
const FRONT = 11, STRIP = 37, SPLIT = 0.5, CELL_H = FRONT + SPLIT + STRIP;
const MAG_FONT = 'Barlow Semi Condensed';

const MAG_COLS = [
  ['kind', T('Jenis'), 5], ['value', T('Nilai'), 11], ['tolerance', T('Toleransi'), 6], ['rating', T('Kadar'), 9], ['subtype', T('Subjenis'), 7],
  ['footprint', T('Pakej'), 8], ['supplier', T('Pembekal'), 7], ['sku', T('Kod'), 9], ['url', T('Pautan (pilihan)'), 12], ['feeder', T('Pita (mm)'), 4], ['copies', T('Salinan'), 4],
];
const MAG_ALIAS = {
  jenis: 'kind', nilai: 'value', toleransi: 'tolerance', kadar: 'rating', subjenis: 'subtype', package: 'footprint', pakej: 'footprint',
  pembekal: 'supplier', kod: 'sku', lcsc: 'sku', pautan: 'url', pita: 'feeder', tape_width: 'feeder', lebar: 'feeder', salinan: 'copies',
};
const MAG_EXAMPLE = [
  ['R', '330', '1%', '100m', '', '0603', 'LCSC', 'C23138'], ['R', '10k', '1%', '62.5m', '', '0402', 'LCSC', 'C25744'],
  ['C', '100n', '10%', '50v X7R', 'MLCC', '0603', 'LCSC', 'C14663'], ['LED', 'RED', '', '', '', '0603', 'LCSC', 'C2286'],
  ['ESD', 'USBLC6-2SC6', '', '', '', 'SOT-23-6', 'LCSC', 'C7519'],
].map(r => ({ ...Object.fromEntries(MAG_COLS.map(([k], i) => [k, r[i] || ''])), feeder: '8', copies: '1' }));

const CLASS = { R: 'R', RES: 'R', C: 'C', CAP: 'C', L: 'L', IND: 'L', LED: 'D', D: 'D', DIODE: 'D', ESD: 'D', TVS: 'D', Q: 'Q', FET: 'Q', U: 'U', IC: 'U', J: 'J', CONN: 'J' };
const magFont = M => M.font || (M.printerFont ? 'auto' : 'barlow');
// Satu baris teks: kekal pada saiz asal, dimampatkan sehingga 80%, kemudian dikecilkan.
painters.fit = (o, g, w, h, text, warn) => {
  if (!text) return [];
  if (o.printer !== 'barlow' && isAscii(text)) {
    let c = null;
    // Fon pilihan digunakan jika muat; fon 1 yang lebih kecil menjadi sandaran.
    const tries = o.printer === 'auto' ? [['4', 1], ['3', 1], ['2', 1], ['1', 1]] : [...(o.big ? [[o.printer, 2]] : []), [o.printer, 1], ['1', 1]];
    for (const [f, n] of tries) { const m = pmetric(f, n, n); if (m.h <= h && m.width(text) <= w) { c = m; break; } }
    if (c) return [{ x: o.align === 'center' ? Math.floor((w - c.width(text)) / 2) : 0, y: Math.floor((h - c.h) / 2), c, s: text }];
  }
  let px = o.mm * DPMM;
  const width = () => { g.font = `bold ${px}px "${MAG_FONT}", "Arial Narrow", sans-serif`; return g.measureText(text).width; };
  while (width() * 0.8 > w && px > 12) px -= 0.5;
  const k = Math.min(1, w / width());
  if (k < 0.8) warn(TL(`"${text}" terlalu panjang`, `"${text}" is too long`));
  g.fillStyle = '#000'; g.textBaseline = 'alphabetic';
  // Garis dasar dibulatkan supaya tepi huruf jatuh tepat pada titik printer.
  const cap = px * 0.7, x = o.align === 'center' ? (w - width() * k) / 2 : 0;
  g.translate(Math.round(x), Math.round((h + cap) / 2)); g.scale(k, 1); g.fillText(text, 0, 0);
  return [];
};

function magValue(cls, v) {
  v = v.trim();
  let m;
  if (cls === 'C' && (m = v.match(/^([\d.]+)\s*([pnuµμmf])F?$/i))) return m[1] + { p: 'pF', n: 'nF', u: 'µF', µ: 'µF', μ: 'µF', m: 'mF', f: 'F' }[m[2].toLowerCase()];
  if (cls === 'L' && (m = v.match(/^([\d.]+)\s*([nuµμm])H?$/i))) return m[1] + { n: 'nH', u: 'µH', µ: 'µH', μ: 'µH', m: 'mH' }[m[2].toLowerCase()];
  if (cls === 'R') {
    if (/^[\d.]+$/.test(v)) return v + 'R';
    if ((m = v.match(/^([\d.]+)\s*([kKMmR])(?:Ω|ohms?)?$/))) return m[1] + (m[2].toLowerCase() === 'k' ? 'k' : m[2]);
  }
  return v;
}
const join = (...a) => a.filter(Boolean).join(' ');

const LINKS = {
  lcsc: s => `lcsc.com/product-detail/${s}.html`,
  digikey: s => `digikey.com/en/products/result?keywords=${encodeURIComponent(s)}`,
  mouser: s => `mouser.com/ProductDetail/${encodeURIComponent(s)}`,
};

// Pakej bersaiz nombor diberi jenis di depan: R0603, C0805, LED0603. Nama pakej
// seperti SOT-23-6 kekal.
function magPackage(cls, kind, fp) {
  if (!/^\d{4,5}$/.test(fp)) return fp;
  return ('RCL'.includes(cls) ? cls : kind.toUpperCase()) + fp;
}

function magPart(r) {
  const t = k => String(r[k] || '').trim();
  const cls = CLASS[t('kind').toUpperCase()] || 'X', value = magValue(cls, t('value')), fp = t('footprint'), tol = t('tolerance');
  const pkg = magPackage(cls, t('kind'), fp);
  let rating = t('rating');
  if (cls === 'R' && /^[\d.]+\s*m$/i.test(rating)) rating = parseFloat(rating) + 'mW';
  if (cls !== 'R') rating = rating.replace(/\b(\d+(?:\.\d+)?k?)\s*v\b/gi, '$1V');
  const volt = (rating.match(/\d+(?:\.\d+)?k?V\b/) || [''])[0];
  const supplier = t('supplier') || 'LCSC', sku = t('sku'), link = LINKS[supplier.toLowerCase().replace(/[^a-z]/g, '')];
  const repeat = [value, pkg].filter(Boolean).join(' · ');
  // Tanpa toleransi, kadar atau subjenis, baris kedua hanya mengulang yang pertama.
  const extra = tol || rating || t('subtype');
  return {
    value, pkg, w: parseFloat(t('feeder')) || 8, copies: clamp(parseInt(t('copies'), 10) || 1, 1, 999),
    sub: cls === 'R' ? rating : cls === 'C' ? volt : tol,
    repeat: extra ? repeat : '',
    head: !extra ? repeat : cls === 'R' ? join(tol, rating, fp) : cls === 'C' ? join(rating, t('subtype'), tol) : join(value, t('subtype'), rating, fp),
    detail: sku ? join(supplier, sku) : '',
    link: t('url') || (sku && link ? link(cls === 'X' || supplier.toLowerCase() === 'lcsc' ? sku.toUpperCase() : sku) : ''),
  };
}

// Pautan penuh dibuka terus oleh kamera telefon. Jika kodnya terlalu padat
// dengan https://, versi pendek dicuba.
function qrFor(link, boxDots) {
  if (!link) return null;
  const bare = link.replace(/^https?:\/\//i, ''), full = /^https?:/i.test(link) ? link : 'https://' + link;
  let best = null;
  for (const text of [full, bare]) {
    try {
      const n = bwipjs.raw({ bcid: 'qrcode', text, eclevel: 'L' })[0].pixx, k = Math.floor(boxDots / n);
      if (!best || k > best.k) best = { text, k, n };
    } catch { /* terlalu panjang */ }
  }
  return best;
}

function splitTwo(s) {
  const mid = s.length / 2, at = [];
  [...s].forEach((c, i) => { if (i > 0 && i < s.length - 1 && (' -_/'.includes(c))) at.push(i); });
  if (!at.length) return null;
  const i = at.reduce((a, b) => (Math.abs(b + 1 - mid) < Math.abs(a + 1 - mid) ? b : a));
  return s[i] === ' ' ? [s.slice(0, i), s.slice(i + 1)] : [s.slice(0, i + 1), s.slice(i + 1)];
}
function fitWidth(s, mm) { ruler.font = `bold ${mm * DPMM}px "${MAG_FONT}"`; return ruler.measureText(s).width / DPMM; }

// Satu sel: label depan di atas, label atas di bawah.
function magLabel(p, font) {
  const W = p.w, k = clamp(W / 8, 0.8, 1.45), o = [], notes = [];
  const plain = s => (font !== 'barlow' ? s.replace(/µ/g, 'u').replace(/ · /g, ' ') : s);
  const fit = (x, y, w, h, s, mm, extra) => o.push({ id: '', type: 'fit', x, y, w, h, rot: 0, text: plain(s), mm, align: 'center', printer: font, ...extra });
  // Label depan: pakej, nilai, kadar.
  fit(0.3, 0.4, W - 0.6, 2.7, p.pkg, 2.6 * Math.min(k, 1.2));
  const vm = 3.2 * Math.min(k, 1.3), top = 3.3, room = p.sub ? 4.6 : 7.5;
  const two = fitWidth(p.value, vm) * 0.8 > W - 0.6 && fitWidth(p.value, 2.6) * 0.8 > W - 0.6 ? splitTwo(p.value) : null;
  if (two) two.forEach((s, i) => fit(0.3, top + (room - 5) / 2 + i * 2.5, W - 0.6, 2.5, s, 2.6));
  else fit(0.3, top, W - 0.6, room, p.value, vm, { big: W >= 12 });
  if (p.sub) fit(0.3, 7.9, W - 0.6, 2.8, p.sub, 2.3 * Math.min(k, 1.25));
  // Label atas.
  const y0 = FRONT + SPLIT, box = Math.min(W - 0.6, 12), qr = qrFor(p.link, dots(box));
  let ty = y0 + 0.5;
  if (qr && qr.k >= 1) {
    o.push({ id: '', type: 'qr', x: (W - box) / 2, y: y0 + 0.3, w: box, h: box, rot: 0, sym: 'qrcode', ecl: 'L', text: qr.text });
    ty = y0 + box + 1.1;
    if (qr.k < 2) notes.push(T('kod QR terlalu padat untuk diimbas; pendekkan pautan'));
  } else if (p.link) notes.push(T('pautan terlalu panjang untuk kod QR'));
  const end = CELL_H - 0.25, len = end - ty;
  const x0 = 0.4, free = W - 2 * x0;
  let x = x0;
  for (const [s, mm, share] of [[p.repeat, 2.15, font === 'barlow' ? 0.31 : 1 / 3], [p.head, 2.6, font === 'barlow' ? 0.4 : 1 / 3], [p.detail, 1.9, font === 'barlow' ? 0.29 : 1 / 3]]) {
    fit(x, ty, len - 0.4, free * share, s, mm * Math.min(k, 1.35), { rot: 270, align: 'left' });
    x += free * share;
  }
  return { doc: { v: 1, w: W, h: CELL_H, objects: o }, notes };
}

// Halaman bagi satu senarai komponen; setiap lebar pita mendapat helaian sendiri.
function magPages(rows, opt) {
  const groups = new Map(), notes = [];
  let noQr = 0;
  rows.forEach((r, i) => {
    if (!String(r.value || '').trim()) { if (Object.entries(r).some(([k, v]) => !/feeder|copies/.test(k) && String(v).trim())) notes.push(TL(`Baris ${i + 1}: nilai kosong, dilangkau`, `Row ${i + 1}: no value, skipped`)); return; }
    const p = magPart(r);
    if (p.w < 6 || p.w > opt.w) { notes.push(TL(`Baris ${i + 1}: lebar pita ${p.w} mm tidak sah`, `Row ${i + 1}: tape width ${p.w} mm is not valid`)); return; }
    const l = magLabel(p, magFont(opt));
    if (!p.link) noQr++;
    l.notes.forEach(n => notes.push(TL(`Baris ${i + 1} (${p.value}): ${n}`, `Row ${i + 1} (${p.value}): ${n}`)));
    if (!groups.has(p.w)) groups.set(p.w, []);
    for (let n = 0; n < p.copies; n++) groups.get(p.w).push({ $doc: l.doc, $row: i + 1 });
  });
  if (noQr) notes.push(TL(`${noQr} komponen tiada kod QR kerana tiada kod pembekal atau pautan`, `${noQr} components have no QR code because they have no part number or link`));
  const pages = [];
  for (const [w, list] of [...groups].sort((a, b) => a[0] - b[0])) {
    const doc = { v: 1, w, h: CELL_H, objects: [], sheet: { on: true, w: opt.w, h: opt.h, gx: 0, gy: 1, cut: 'ticks', split: FRONT + SPLIT / 2 } };
    const per = grid(doc).per;
    if (!per) { notes.push(TL(`Label ${w} mm tidak muat pada kertas ini`, `${w} mm labels do not fit on this paper`)); continue; }
    for (let i = 0; i < list.length; i += per) pages.push({ doc, list: list.slice(i, i + per), w });
  }
  return { pages, notes, count: [...groups.values()].reduce((a, l) => a + l.length, 0) };
}
