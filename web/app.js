'use strict';
const token = new URLSearchParams(location.search).get('t') || '';
const $ = s => document.querySelector(s);
const clone = v => JSON.parse(JSON.stringify(v));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r1 = v => Math.round(v * 10) / 10;

async function api(method, path, body) {
  const r = await fetch('/api/' + path, { method, headers: { 'X-Token': token }, body });
  const t = await r.text();
  let j; try { j = JSON.parse(t); } catch { j = null; }
  if (!r.ok) { const e = new Error((j && j.error) || T('Ralat ') + r.status); e.status = r.status; throw e; }
  return j;
}
const q = encodeURIComponent;

// Elemen DOM tanpa HTML mentah, supaya data pengguna tidak boleh menjadi kod.
function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  }
  e.append(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));
  return e;
}

function icon(n) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  s.setAttribute('class', 'i'); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', 'icons.svg#' + n); s.append(u); return s;
}

/* ---------- keadaan ---------- */
const DEFAULT_PRINT = { printer: '', media: 'gap', gap: 2, speed: 4, density: 10, flip: false, invert: false, offx: 0, offy: 0 };
let prefs = { print: { ...DEFAULT_PRINT }, values: {}, no: { start: 1, digits: 3 }, fonts: [...PDEFAULT], view: { grid: false, snap: true } };
let doc, name = '', dirty = false, sel = null, zoom = 1, fit = true;
let table = null, rowIx = 0, undo = [], redo = [], lastSnap = '', warnings = [];

const obj = (type, x, y, w, h, extra) => ({ id: crypto.randomUUID(), type, x, y, w, h, rot: 0, ...extra });
const text = (x, y, w, h, t, psize, extra) => obj('text', x, y, w, h, { text: t, font: 'printer', ...pstyle(psize), size: 12, bold: false, italic: false, align: 'left', shrink: true, ...extra });
// Fail versi 0.1.0 menyimpan fon printer sebagai psize, contohnya "4x2".
function pstyle(psize) { const [f, m] = (psize || '3x1').split('x'); return { pf: f, mx: +m, my: +m, ptw: 12, pth: 12 }; }
function upgrade(d) {
  d.sheet = { ...SHEET, ...d.sheet };
  for (const o of d.objects) if (o.type === 'text' && !Object.hasOwn(PFONTS, o.pf)) { Object.assign(o, pstyle(o.psize)); delete o.psize; }
  return d;
}
const SHEET = { on: false, w: 100, h: 150, gx: 0, gy: 0, cut: true };
const blank = (w = 100, h = 150, objects = [], on = false) => ({ v: 1, w, h, sheet: { ...SHEET, on }, objects });

const TEMPLATES = {
  [T('Kosong 100 × 150 mm')]: () => blank(),
  [T('Barang kepunyaan')]: () => blank(50, 30, [
    text(3, 3, 44, 4, T('HAK MILIK'), '3x1', { align: 'center' }), obj('line', 3, 7.5, 44, 0.4),
    text(3, 9.5, 44, 9, T('{{Nama pemilik}}'), '4x1', { align: 'center' }), text(3, 21, 44, 6, T('Tel: {{Telefon}}'), '3x1', { align: 'center' })], true),
  [T('Tarikh belian')]: () => blank(50, 30, [
    text(3, 3, 44, 8, T('{{Barang}}'), '4x1'), text(3, 13, 44, 4, T('Dibeli: {{Tarikh belian}}'), '2x1'),
    text(3, 17.5, 44, 4, T('Kedai: {{Kedai}}'), '2x1'), text(3, 22, 44, 4, T('Waranti: {{Waranti hingga}}'), '2x1')], true),
  [T('Komponen')]: () => blank(50, 30, [
    text(3, 3, 28, 9, T('{{Komponen}}'), '4x1'), text(3, 14, 28, 7, T('{{Nilai}}'), '3x1'), text(3, 23, 28, 4, T('Kotak {{Lokasi}}'), '2x1'),
    obj('qr', 32, 7, 16, 16, { sym: 'qrcode', ecl: 'M', text: T('{{Komponen}} {{Nilai}}') })], true),
};

const KIND = { text: T('Teks'), barcode: T('Kod bar'), qr: T('Kod QR'), image: T('Gambar'), line: T('Garisan'), rect: T('Kotak') };
const ICON = { text: 'type', barcode: 'barcode', qr: 'qr-code', image: 'image', line: 'minus', rect: 'square' };
const current = () => doc.objects.find(o => o.id === sel);

function rowVars(i) {
  const v = {};
  if (table && table.rows[i]) table.cols.forEach((c, k) => { v[c.toUpperCase()] = table.rows[i][k] ?? ''; });
  return v;
}
const previewVars = () => ({ ...builtins(new Date(), prefs.no.start, prefs.no.digits), ...rowVars(rowIx) });

/* ---------- sejarah dan simpanan ---------- */
function commit() {
  const s = JSON.stringify(doc);
  if (s === lastSnap) return;
  undo.push(lastSnap); if (undo.length > 100) undo.shift();
  redo = []; lastSnap = s; dirty = true; saveState(); header();
}
function step(from, to) {
  if (!from.length) return;
  to.push(lastSnap); lastSnap = from.pop(); doc = JSON.parse(lastSnap); dirty = true;
  if (!current()) sel = null;
  saveState(); refresh();
}
function setDoc(d, n, isDirty = false) {
  doc = upgrade(d); name = n; dirty = isDirty; sel = null; undo = []; redo = []; lastSnap = JSON.stringify(doc); fit = true;
  loadImages(doc).then(refresh); refresh(); saveState();
}
let stTimer, stBusy = Promise.resolve();
function flushState() {
  clearTimeout(stTimer);
  const b = JSON.stringify({ prefs, draft: { doc, name, dirty } });
  stBusy = stBusy.then(() => api('PUT', 'state', b)).catch(() => {});
  return stBusy;
}
function saveState() { clearTimeout(stTimer); stTimer = setTimeout(flushState, 400); }

// Halaman dimuat semula dalam bahasa baharu; label, data Excel dan tetapan dikekalkan.
async function setLang(lang) {
  if (lang === LANG) return;
  if (document.activeElement) document.activeElement.blur();
  prefs.lang = lang; sessionStorage.setItem('table', JSON.stringify({ table, rowIx }));
  await flushState();
  const p = new URLSearchParams(location.search); p.set('lang', lang); location.search = p;
}

/* ---------- paparan ---------- */
let queued = false;
function draw() { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } }

function paint() {
  const W = dots(doc.w), H = dots(doc.h), c = $('#view');
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  warnings = []; const texts = [];
  renderLabel(doc, previewVars(), g, 0, 0, texts, warnings);
  threshold(g, W, H); drawPrinterTexts(g, texts);
  const wk = $('#work');
  if (fit) zoom = clamp(Math.min((wk.clientWidth - 72) / W, (wk.clientHeight - 72) / H), 0.1, 3);
  $('#stage').style.width = W * zoom + 'px'; $('#stage').style.height = H * zoom + 'px';
  $('#zFit').textContent = Math.round(zoom * 100) + '%';
  const bad = new Set(warnings.map(w => w.id)), k = DPMM * zoom;
  const layer = $('#layer'), keep = new Map([...layer.children].map(e => [e.dataset.id, e]));
  doc.objects.forEach((o, i) => {
    let e = keep.get(o.id); keep.delete(o.id);
    if (!e) { e = el('div', {}); e.dataset.id = o.id; layer.append(e); }
    const [w, h] = o.rot % 180 ? [o.h, o.w] : [o.w, o.h];
    e.className = 'obj' + (o.id === sel ? ' sel' : '') + (bad.has(o.id) ? ' bad' : '');
    Object.assign(e.style, { left: o.x * k + 'px', top: o.y * k + 'px', width: Math.max(6, w * k) + 'px', height: Math.max(6, h * k) + 'px', zIndex: i });
    if (o.id !== sel) e.replaceChildren(); else {
      const want = grips(o, w * k, h * k).join(' ');
      if (e.dataset.grips !== want || !e.firstChild) { e.dataset.grips = want; e.replaceChildren(...want.split(' ').map(g => el('div', { className: 'grip ' + g }))); }
    }
  });
  keep.forEach(e => e.remove());
  $('#stage').classList.toggle('grid', prefs.view.grid);
  $('#stage').style.setProperty('--mm', k + 'px');
  $('#hint').hidden = doc.objects.length > 0;
  $('#zRange').value = Math.round(Math.log2(zoom) / Math.log2(6) * 100);
  rulers(); position();
  const first = warnings.find(w => w.id === sel) || warnings[0];
  const wo = first && doc.objects.find(o => o.id === first.id);
  $('#warn').className = first ? 'bad' : '';
  $('#warn').replaceChildren(icon(first ? 'triangle-alert' : 'circle-check'), el('span', {}, first ? `${KIND[wo.type]}: ${first.msg}` + (warnings.length > 1 ? TL(` (+${warnings.length - 1} lagi)`, ` (+${warnings.length - 1} more)`) : '') : T('Sedia')));
}

function header() {
  $('#docName').textContent = name || T('Label tanpa nama');
  $('#docState').textContent = dirty ? T('Belum disimpan') : name ? T('Disimpan') : '';
  document.title = `${name || T('Label tanpa nama')}${dirty ? ' *' : ''} - CetakLabel`;
  const L = grid(doc);
  $('#sSize').textContent = `${doc.w} × ${doc.h} mm` + (doc.sheet.on ? TL(`, ${L.per} sehelai`, `, ${L.per} per sheet`) : '');
  $('#bUndo').disabled = !undo.length; $('#bRedo').disabled = !redo.length;
  $('#rowNav').hidden = !table;
  if (table) $('#rLabel').textContent = TL(`Baris ${rowIx + 1} / ${table.rows.length}`, `Row ${rowIx + 1} / ${table.rows.length}`);
}
function refresh() { header(); props(); objectList(); draw(); }

// Pemegang saiz mengikut kotak yang kelihatan, jadi arahnya betul walaupun objek diputar.
function grips(o, w, h) {
  if (o.type === 'line') return w >= h ? ['w', 'e'] : ['n', 's'];
  if (o.type === 'qr') return ['nw', 'ne', 'se', 'sw'];
  return ['nw', 'ne', 'se', 'sw', ...(w > 44 ? ['n', 's'] : []), ...(h > 44 ? ['e', 'w'] : [])];
}
const visual = o => (o.rot % 180 ? [o.h, o.w] : [o.w, o.h]);

function position() {
  const o = current();
  $('#sPos').textContent = o ? TL(`X ${r1(o.x)}  Y ${r1(o.y)}  L ${r1(o.w)}  T ${r1(o.h)} mm`, `X ${r1(o.x)}  Y ${r1(o.y)}  W ${r1(o.w)}  H ${r1(o.h)} mm`) : '';
  document.querySelectorAll('#arrange [data-act]').forEach(b => { b.disabled = !o; });
}

function rulers() {
  const wr = $('#work').getBoundingClientRect(), st = $('#stage').getBoundingClientRect(), k = DPMM * zoom, o = current(), dpr = window.devicePixelRatio || 1;
  const stepMm = [1, 2, 5, 10, 20, 50].find(s => s * k >= 5) || 100, label = [5, 10, 20, 50, 100].find(s => s * k >= 34) || 200;
  for (const [id, horiz] of [['#rulerX', true], ['#rulerY', false]]) {
    const c = $(id), len = horiz ? wr.width : wr.height, T = 20;
    c.width = (horiz ? len : T) * dpr; c.height = (horiz ? T : len) * dpr;
    const g = c.getContext('2d'); g.scale(dpr, dpr);
    const zero = horiz ? st.left - wr.left : st.top - wr.top, size = horiz ? doc.w : doc.h;
    const box = (a, b, color) => { g.fillStyle = color; horiz ? g.fillRect(zero + a * k, 0, (b - a) * k, T) : g.fillRect(0, zero + a * k, T, (b - a) * k); };
    box(0, size, '#fff');
    if (o) { const [w, h] = visual(o), a = horiz ? o.x : o.y; box(a, a + (horiz ? w : h), '#cfe3f7'); }
    g.fillStyle = g.strokeStyle = '#66717f'; g.font = '10px "Segoe UI", sans-serif'; g.textBaseline = 'top'; g.lineWidth = 1;
    for (let mm = Math.ceil(-zero / k / stepMm) * stepMm; mm * k + zero < len; mm += stepMm) {
      const p = Math.round(zero + mm * k) + 0.5, big = mm % label === 0, t = big ? 9 : mm % (stepMm * 5) === 0 ? 7 : 4;
      g.beginPath(); if (horiz) { g.moveTo(p, T); g.lineTo(p, T - t); } else { g.moveTo(T, p); g.lineTo(T - t, p); } g.stroke();
      if (big) { if (horiz) g.fillText(mm, p + 3, 2); else { g.save(); g.translate(2, p - 3); g.rotate(-Math.PI / 2); g.fillText(mm, 0, 0); g.restore(); } }
    }
  }
}

function objectList() {
  const items = [...doc.objects].reverse();
  $('#objList').replaceChildren(...(items.length ? items.map(o => el('button', { className: o.id === sel ? 'on' : '', onclick: () => { sel = o.id; refresh(); } }, icon(ICON[o.type]),
    el('span', {}, o.text ? o.text.replace(/\s+/g, ' ') : KIND[o.type]))) : [el('p', { className: 'note' }, T('Belum ada objek.'))]));
}

/* ---------- panel sifat ---------- */
function field(label, input) { return el('label', {}, label, input); }
function num(o, k, label, min, max, after, stepBy = 0.5) {
  return field(label, el('input', {
    type: 'number', value: r1(o[k] ?? 0), min, max, step: stepBy,
    oninput: e => { const v = e.target.valueAsNumber; if (v >= min && v <= max && (stepBy !== 1 || !/^(mx|my|ptw|pth)$/.test(k) || Number.isInteger(v))) { o[k] = v; after ? after(v) : draw(); } },
    onchange: e => { e.target.value = r1(o[k] ?? 0); commit(); },
  }));
}
function pick(o, k, label, opts, after) {
  const s = el('select', { onchange: e => { o[k] = e.target.value; commit(); after ? after() : draw(); } }, opts.map(([v, t]) => el('option', { value: v }, t)));
  s.value = o[k]; return field(label, s);
}
function chk(o, k, label, after) {
  return el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: !!o[k], onchange: e => { o[k] = e.target.checked; commit(); after ? after() : draw(); } }), label);
}
// Butang bersegmen: [nilai, teks atau null, ikon, petua].
function seg(o, k, label, opts, after) {
  const box = el('div', { className: 'seg', role: 'group', ariaLabel: label });
  const paintSeg = () => box.replaceChildren(...opts.map(([v, t, ic, tip]) => el('button', { type: 'button', className: o[k] === v ? 'on' : '', title: tip || t, ariaLabel: tip || t, ariaPressed: String(o[k] === v), onclick: () => { o[k] = v; commit(); paintSeg(); after ? after() : draw(); } }, ic && icon(ic), t)));
  paintSeg(); return el('div', { className: 'field' }, label, box);
}
function toggle(o, k, ic, tip) {
  const b = el('button', { type: 'button', className: o[k] ? 'ib on' : 'ib', title: tip, ariaLabel: tip, ariaPressed: String(!!o[k]), onclick: () => { o[k] = !o[k]; b.classList.toggle('on', o[k]); b.ariaPressed = String(o[k]); commit(); draw(); } }, icon(ic)); return b;
}
const titled = (ic, t) => el('h2', {}, icon(ic), t);
const CAPTIONS = ['1x1', '2x1', '3x1', '4x1'].map(s => [s, TL(`Fon ${s[0]}, ${r1(pcell(s).h / DPMM)} mm`, `Font ${s[0]}, ${r1(pcell(s).h / DPMM)} mm`)]);
const usable = keep => PORDER.filter(f => prefs.fonts.includes(f) || f === keep);
const FONTS = ['Arial', 'Arial Narrow', 'Arial Black', 'Bahnschrift', 'Calibri', 'Consolas', 'Courier New', 'Georgia', 'Impact', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Verdana'];

function props() {
  const p = $('#props'), o = current();
  p.replaceChildren(...(o ? objProps(o) : docProps()));
}

function docProps() {
  const s = doc.sheet, L = grid(doc);
  const presets = [[100, 150], [100, 100], [80, 50], [60, 40], [50, 30], [50, 25], [40, 30], [40, 20], [30, 20]];
  const cur = presets.findIndex(([w, h]) => w === doc.w && h === doc.h);
  const info = el('p', { className: 'note' });
  const upd = () => { const g = grid(doc); info.textContent = g.per ? TL(`${g.per} label sehelai (${g.cols} × ${g.rows})`, `${g.per} labels per sheet (${g.cols} × ${g.rows})`) : T('Label lebih besar daripada kertas.'); draw(); };
  upd();
  const sizes = el('select', { onchange: e => { if (e.target.value >= 0) { [doc.w, doc.h] = presets[e.target.value]; commit(); refresh(); } } },
    presets.map(([w, h], i) => el('option', { value: i }, `${w} × ${h} mm`)), el('option', { value: -1 }, T('Saiz lain')));
  sizes.value = cur;
  const out = [titled('tag', 'Label'), el('h3', {}, T('Saiz')), field(T('Saiz siap'), sizes),
    el('div', { className: 'row' }, num(doc, 'w', T('Lebar (mm)'), 5, 108, upd, 1), num(doc, 'h', T('Tinggi (mm)'), 5, 500, upd, 1)),
    el('h3', {}, T('Kertas')), chk(s, 'on', T('Muatkan banyak label sehelai'), refresh)];
  if (s.on) out.push(
    el('div', { className: 'row' }, num(s, 'w', T('Lebar kertas (mm)'), 10, 108, upd, 1), num(s, 'h', T('Tinggi kertas (mm)'), 10, 500, upd, 1), num(s, 'gx', T('Jarak lajur (mm)'), 0, 50, upd), num(s, 'gy', T('Jarak baris (mm)'), 0, 50, upd)),
    info, chk(s, 'cut', T('Cetak garis potong')));
  else out.push(el('p', { className: 'note' }, T('Satu label bagi setiap helai. Hidupkan pilihan ini untuk mencetak label kecil pada kertas besar.')));
  out.push(el('h3', {}, T('Medan')), el('p', { className: 'note' }, T('Tulis {{Nama}} dalam teks, kod bar atau QR. Nilainya diisi semasa mencetak atau diambil daripada Excel. {{TARIKH}}, {{MASA}} dan {{NO}} diisi sendiri.')));
  return out;
}

function objProps(o) {
  const out = [titled(ICON[o.type], KIND[o.type])];
  const redrawProps = () => refresh();
  if (o.text !== undefined) {
    out.push(field(T('Kandungan'), el('textarea', { id: 'content', rows: 3, value: o.text, oninput: e => { o.text = e.target.value; draw(); }, onchange: commit })));
    if (table) {
      const s = el('select', { onchange: e => { if (e.target.value) { o.text += `{{${e.target.value}}}`; commit(); refresh(); } } }, el('option', { value: '' }, T('Pilih lajur')), table.cols.map(c => el('option', { value: c }, c)));
      out.push(field(T('Masukkan lajur Excel'), s));
    }
  }
  if (o.type === 'text') {
    out.push(el('h3', {}, T('Fon')));
    const value = o.font === 'printer' ? 'p:' + o.pf : 'w:' + o.font;
    const group = (label, list) => el('optgroup', { label }, list.map(([v, t]) => el('option', { value: v }, t)));
    const s = el('select', { onchange: e => {
      const v = e.target.value;
      if (v === 'more') { fontDialog(); refresh(); return; }
      if (v.startsWith('p:')) { o.font = 'printer'; o.pf = v.slice(2); } else o.font = v.slice(2);
      commit(); refresh();
    } }, group(T('Fon dalaman printer (tajam)'), [...usable(o.pf).map(f => ['p:' + f, PFONTS[f].label]), ['more', T('Urus fon printer…')]]),
      group(T('Fon Windows'), FONTS.map(f => ['w:' + f, f])));
    s.value = value; out.push(field(T('Jenis fon'), s));
    if (o.font === 'printer') {
      const F = PFONTS[o.pf], note = el('p', { className: 'note' });
      const say = () => {
        const c = ofText(o), tips = [TL(`Tinggi huruf ${r1(c.h / DPMM)} mm.`, `Letter height ${r1(c.h / DPMM)} mm.`)];
        if (F.pt) tips.push(T('Lebar pada skrin hanya anggaran.')); else if (o.mx > 1 || o.my > 1) tips.push(T('Gandaan 1 paling tajam.'));
        if (F.upper) tips.push(T('Sesetengah printer tiada huruf kecil untuk fon ini.'));
        note.textContent = tips.join(' '); draw();
      };
      out.push(el('div', { className: 'row' }, F.pt
        ? [F.fixed ? null : num(o, 'ptw', T('Lebar (pt)'), 4, 200, say, 1), num(o, 'pth', T('Tinggi (pt)'), 4, 200, say, 1)]
        : [num(o, 'mx', T('Gandaan lebar'), 1, 10, say, 1), num(o, 'my', T('Gandaan tinggi'), 1, 10, say, 1)]), note);
      say();
    }
    else out.push(num(o, 'size', T('Saiz (pt)'), 4, 300, null, 1), el('div', { className: 'toggles' }, toggle(o, 'bold', 'bold', T('Tebal')), toggle(o, 'italic', 'italic', T('Condong'))));
    out.push(seg(o, 'align', T('Jajaran'), [['left', null, 'text-align-start', T('Kiri')], ['center', null, 'text-align-center', T('Tengah')], ['right', null, 'text-align-end', T('Kanan')]]), chk(o, 'shrink', T('Kecilkan jika tidak muat')));
  }
  if (o.type === 'barcode') {
    out.push(pick(o, 'sym', T('Jenis'), [['code128', 'Code 128'], ['ean13', 'EAN-13'], ['ean8', 'EAN-8'], ['upca', 'UPC-A'], ['code39', 'Code 39'], ['itf14', 'ITF-14']]), chk(o, 'showText', T('Papar teks di bawah'), redrawProps));
    if (o.showText) out.push(pick(o, 'psize', T('Tinggi teks'), CAPTIONS));
  }
  if (o.type === 'qr') out.push(pick(o, 'sym', T('Jenis'), [['qrcode', 'QR'], ['datamatrix', 'Data Matrix']], redrawProps));
  if (o.type === 'qr' && o.sym === 'qrcode') out.push(pick(o, 'ecl', T('Pembetulan ralat'), [['L', T('Rendah')], ['M', T('Sederhana')], ['Q', TL(`Tinggi`, `High`)], ['H', T('Tertinggi')]]));
  if (o.type === 'image') out.push(pick(o, 'mode', T('Cara cetak'), [['threshold', T('Hitam putih (logo)')], ['dither', T('Bintik halus (foto)')]]),
    field(T('Kegelapan'), el('input', { type: 'range', min: 20, max: 235, value: o.thr, oninput: e => { o.thr = +e.target.value; draw(); }, onchange: commit })));
  if (o.type === 'rect') out.push(num(o, 'thick', T('Tebal garis (mm)'), 0.1, 20, null, 0.1), chk(o, 'fill', T('Isi hitam')));
  out.push(el('h3', {}, T('Kedudukan (mm)')), el('div', { className: 'row' }, num(o, 'x', T('Kiri'), -200, 500), num(o, 'y', T('Atas'), -200, 500), num(o, 'w', T('Lebar'), 0.2, 500), num(o, 'h', T('Tinggi'), 0.2, 500)));
  out.push(seg(o, 'rot', T('Putaran'), [[0, '0°'], [90, '90°'], [180, '180°'], [270, '270°']]));
  return out;
}

/* ---------- objek ---------- */
function add(o) { doc.objects.push(o); sel = o.id; commit(); refresh(); const c = $('#content'); if (c) { c.focus(); c.select(); } }
function addKind(t) {
  const w = r1(Math.min(doc.w - 4, 60)), x = r1((doc.w - w) / 2), y = r1(Math.min(doc.h * 0.2, 20));
  if (t === 'text') add(text(x, y, w, 8, T('Teks baharu'), '4x1'));
  if (t === 'barcode') add(obj('barcode', x, y, w, r1(Math.min(18, doc.h * 0.6)), { sym: 'code128', text: '12345678', showText: true, psize: '2x1' }));
  if (t === 'qr') { const s = r1(Math.min(25, doc.w * 0.6, doc.h * 0.6)); add(obj('qr', x, y, s, s, { sym: 'qrcode', ecl: 'M', text: 'https://' })); }
  if (t === 'line') add(obj('line', x, y, w, 0.5));
  if (t === 'rect') add(obj('rect', x, y, w, r1(Math.min(20, doc.h * 0.5)), { thick: 0.5, fill: false }));
  if (t === 'image') $('#imgFile').click();
}
async function addImage(file) {
  const url = URL.createObjectURL(file), img = new Image(); img.src = url;
  try { await img.decode(); } catch { toast(T('Gambar ini tidak dapat dibuka.')); return; }
  // Had saiz supaya fail label kekal kecil; printer hanya perlu 8 titik/mm.
  const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
  const [c, g] = newCanvas(Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k));
  g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
  const src = c.toDataURL('image/png'); await loadImage(src);
  let w = Math.min(40, doc.w * 0.6), h = w * c.height / c.width;
  if (h > doc.h * 0.7) { h = doc.h * 0.7; w = h * c.width / c.height; }
  add(obj('image', 2, 2, r1(w), r1(h), { src, mode: 'threshold', thr: 128 }));
}
function duplicate() { const o = current(); if (!o) return; const n = { ...clone(o), id: crypto.randomUUID(), x: o.x + 2, y: o.y + 2 }; doc.objects.push(n); sel = n.id; }
const ACTS = {
  left: o => { o.x = 0; }, hcenter: o => { o.x = r1((doc.w - visual(o)[0]) / 2); }, right: o => { o.x = r1(doc.w - visual(o)[0]); },
  top: o => { o.y = 0; }, vcenter: o => { o.y = r1((doc.h - visual(o)[1]) / 2); }, bottom: o => { o.y = r1(doc.h - visual(o)[1]); },
  front: o => { doc.objects = [...doc.objects.filter(x => x !== o), o]; }, back: o => { doc.objects = [o, ...doc.objects.filter(x => x !== o)]; },
  copy: () => duplicate(), delete: () => removeSel(),
};
function act(k) { const o = current(); if (!o) return; ACTS[k](o); commit(); refresh(); }
function removeSel() { doc.objects = doc.objects.filter(o => o.id !== sel); sel = null; }

let drag = null, clip = null;
$('#work').addEventListener('pointerdown', e => {
  $('#menu').hidden = true;
  if (e.button === 1 || (e.button && !e.target.closest('.obj'))) return;
  const t = e.target.closest('.obj'), id = t ? t.dataset.id : null;
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  if (id !== sel) { sel = id; props(); objectList(); draw(); }
  const o = current(); if (!o || e.button) return;
  const g = e.target.classList.contains('grip') ? e.target.classList[1] : '';
  drag = { grip: g, x: e.clientX, y: e.clientY, o: clone(o), moved: false };
  t.setPointerCapture(e.pointerId); e.preventDefault();
});

// Lekat pada tepi dan tengah label serta objek lain; memulangkan anjakan dan garis panduan.
function snapTo(axis, edges, skip) {
  const lines = axis === 'x' ? [0, doc.w / 2, doc.w] : [0, doc.h / 2, doc.h];
  for (const o of doc.objects) if (o.id !== skip) { const [w, h] = visual(o), a = o[axis], n = axis === 'x' ? w : h; lines.push(a, a + n / 2, a + n); }
  let best = null; const near = 6 / (DPMM * zoom);
  for (const e of edges) for (const l of lines) { const d = l - e; if (Math.abs(d) < near && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, l }; }
  return best;
}
function guides(gx, gy) {
  document.querySelectorAll('.guide').forEach(e => e.remove());
  const k = DPMM * zoom;
  if (gx) $('#stage').append(el('div', { className: 'guide v', style: `left:${gx.l * k}px` }));
  if (gy) $('#stage').append(el('div', { className: 'guide h', style: `top:${gy.l * k}px` }));
}
$('#work').addEventListener('pointermove', e => {
  const o = current(); if (!drag || !o) return;
  const k = DPMM * zoom, free = e.altKey, s = v => free ? r1(v) : Math.round(v * 2) / 2;
  const dx = (e.clientX - drag.x) / k, dy = (e.clientY - drag.y) / k;
  if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
  drag.moved = true;
  const [w0, h0] = visual(drag.o), on = prefs.view.snap && !free;
  if (!drag.grip) {
    const x = drag.o.x + dx, y = drag.o.y + dy;
    const gx = on && snapTo('x', [x, x + w0 / 2, x + w0], o.id), gy = on && snapTo('y', [y, y + h0 / 2, y + h0], o.id);
    o.x = gx ? r1(x + gx.d) : s(x); o.y = gy ? r1(y + gy.d) : s(y); guides(gx, gy);
  } else {
    const G = drag.grip, min = o.type === 'line' ? 0.2 : 1;
    let l = drag.o.x, t = drag.o.y, r = l + w0, b = t + h0, gx = null, gy = null;
    const edge = (axis, v) => { const g = on && snapTo(axis, [v], o.id); if (g) { axis === 'x' ? gx = g : gy = g; return r1(v + g.d); } return s(v); };
    if (G.includes('w')) l = Math.min(r - min, edge('x', l + dx)); if (G.includes('e')) r = Math.max(l + min, edge('x', r + dx));
    if (G.includes('n')) t = Math.min(b - min, edge('y', t + dy)); if (G.includes('s')) b = Math.max(t + min, edge('y', b + dy));
    let w = r - l, h = b - t;
    if (G.length === 2 && (o.type === 'qr' || (o.type === 'image' && !e.shiftKey))) {
      const f = Math.max(w / w0, h / h0); w = r1(w0 * f); h = r1(h0 * f);
      if (G.includes('w')) l = r - w; if (G.includes('n')) t = b - h;
    }
    o.x = r1(l); o.y = r1(t); [o.w, o.h] = (o.rot % 180 ? [h, w] : [w, h]).map(r1); guides(gx, gy);
  }
  draw();
});
const drop = () => { if (drag && drag.moved) { commit(); props(); } drag = null; guides(); };
$('#work').addEventListener('pointerup', drop);
$('#work').addEventListener('pointercancel', drop);

$('#work').addEventListener('dblclick', e => { if (e.target.closest('.obj') && $('#content')) { $('#content').focus(); $('#content').select(); } });
$('#work').addEventListener('scroll', () => rulers());
$('#work').addEventListener('contextmenu', e => {
  e.preventDefault();
  const m = $('#menu'), o = current(), item = (ic, t, key, f, off) => el('button', { role: 'menuitem', disabled: !!off, onclick: () => { m.hidden = true; f(); } }, icon(ic), el('span', {}, t), el('kbd', {}, key));
  const onObj = o && e.target.closest('.obj');
  m.replaceChildren(...(onObj ? [item('copy', T('Salin'), 'Ctrl+C', () => { clip = clone(o); }), item('copy', T('Gandakan'), 'Ctrl+D', () => act('copy')), item('bring-to-front', T('Bawa ke depan'), '', () => act('front')), item('send-to-back', T('Hantar ke belakang'), '', () => act('back')), item('trash-2', T('Padam'), 'Delete', () => act('delete'))]
    : [item('clipboard-paste', T('Tampal'), 'Ctrl+V', pasteClip, !clip), item('maximize', T('Muatkan dalam tetingkap'), '', () => { fit = true; draw(); })]));
  m.hidden = false;
  m.style.left = Math.min(e.clientX, innerWidth - m.offsetWidth - 8) + 'px'; m.style.top = Math.min(e.clientY, innerHeight - m.offsetHeight - 8) + 'px';
});
document.addEventListener('pointerdown', e => { if (!e.target.closest('#menu')) $('#menu').hidden = true; }, true);
function pasteClip() { if (!clip) return; const n = { ...clone(clip), id: crypto.randomUUID(), x: clip.x + 2, y: clip.y + 2 }; clip = n; add(n); }

document.addEventListener('keydown', e => {
  if ($('#dlg').open) return;
  const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName), k = e.key.toLowerCase();
  if (e.ctrlKey && k === 's') { e.preventDefault(); document.activeElement.blur(); save(); return; }
  if (e.ctrlKey && k === 'p') { e.preventDefault(); document.activeElement.blur(); printDialog(); return; }
  if (e.ctrlKey && k === 'o') { e.preventDefault(); openDialog(); return; }
  if (typing) return;
  if (e.ctrlKey && k === 'z') { e.preventDefault(); step(undo, redo); } else if (e.ctrlKey && k === 'y') { e.preventDefault(); step(redo, undo); }
  const o = current();
  if (e.ctrlKey && k === 'v' && clip) { e.preventDefault(); pasteClip(); return; }
  if (!o) return;
  if (e.ctrlKey && k === 'c') clip = clone(o);
  if (e.ctrlKey && k === 'd') { e.preventDefault(); duplicate(); commit(); refresh(); }
  if (k === 'delete' || k === 'backspace') { removeSel(); commit(); refresh(); }
  if (k === 'escape') { sel = null; refresh(); }
  const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
  if (d) { e.preventDefault(); const n = e.shiftKey ? 5 : 0.5; o.x = r1(o.x + d[0] * n); o.y = r1(o.y + d[1] * n); commit(); refresh(); }
});

/* ---------- dialog ---------- */
let toastT;
function toast(m) { const t = $('#toast'); t.replaceChildren(icon('info'), m); t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3500); }
function dialog(small, ...kids) { const d = $('#dlg'); d.className = small ? 'small' : ''; d.oncancel = null; d.replaceChildren(...kids); if (!d.open) d.showModal(); return d; }
const close = () => $('#dlg').close();
const btn = (t, f, c = '', ic = '') => el('button', { className: c, onclick: f }, ic && icon(ic), t);
// Pangkah tetingkap berkelakuan seperti Esc, jadi cetakan yang sedang berjalan boleh dihentikan.
const head = (ic, t) => el('div', { className: 'head' }, icon(ic), el('h2', {}, t), el('button', { type: 'button', className: 'ib', title: T('Tutup'), ariaLabel: T('Tutup tetingkap'), onclick: () => {
  if ($('#dlg').dispatchEvent(new Event('cancel', { cancelable: true }))) close();
} }, icon('x')));
// Gambar kecil sesuatu label untuk senarai templat dan fail.
async function thumb(d) {
  d = upgrade(clone(d)); await loadImages(d);
  const [c, g] = newCanvas(dots(d.w), dots(d.h)), texts = [];
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  renderLabel(d, builtins(new Date(), 1, 3), g, 0, 0, texts); drawPrinterTexts(g, texts); return c;
}

function guard(next) {
  if (!dirty || !doc.objects.length) return next();
  dialog(true, head('save', T('Simpan perubahan dahulu?')), el('p', {}, TL(`"${name || T('Label tanpa nama')}" ada perubahan yang belum disimpan.`, `"${name || T('Label tanpa nama')}" has unsaved changes.`)),
    el('footer', {}, btn(T('Batal'), close), btn(T('Jangan simpan'), () => { close(); next(); }), btn(T('Simpan'), () => { close(); save(next); }, 'primary')));
}
function cards(list) {
  return el('div', { className: 'cards' }, list.map(c => {
    const pic = el('span', { className: 'pic' });
    c.doc().then(thumb).then(t => pic.append(t)).catch(() => pic.append(icon('triangle-alert')));
    return el('div', { className: 'card' }, el('button', { className: 'open', onclick: c.open }, pic, el('strong', {}, c.title), el('small', {}, c.sub)), c.remove && el('button', { className: 'ib del', title: T('Padam'), ariaLabel: TL(`Padam ${c.title}`, `Delete ${c.title}`), onclick: c.remove }, icon('trash-2')));
  }));
}
function newDialog() {
  guard(() => dialog(false, head('file-plus', T('Label baharu')), cards(Object.entries(TEMPLATES).map(([t, f]) => ({ title: t, doc: async () => f(), open: () => { close(); setDoc(f(), ''); }, sub: `${f().w} × ${f().h} mm` }))), el('footer', {}, btn(T('Batal'), close))));
}
async function openDialog() {
  let r; try { r = await api('GET', 'labels'); } catch (e) { return toast(e.message); }
  const file = el('input', { type: 'file', accept: '.label,.json', hidden: true, onchange: async () => {
    try { const d = JSON.parse(await file.files[0].text()); check(d); const n = file.files[0].name.replace(/\.[^.]+$/, ''); close(); guard(() => setDoc(d, n, true)); } catch { toast(T('Fail ini bukan label CetakLabel.')); }
  } });
  dialog(false, head('folder-open', T('Buka label')), r.labels.length ? cards(r.labels.map(l => ({ title: l.name, sub: new Date(l.modified).toLocaleDateString(LANG === 'en' ? 'en-GB' : 'ms-MY'),
    doc: () => api('GET', 'label?name=' + q(l.name)), open: () => { close(); guard(() => load(l.name)); }, remove: () => confirmDelete(l.name) }))) : el('p', {}, T('Belum ada label disimpan.')),
    el('p', { className: 'note' }, 'Folder: ' + r.dir), file, el('footer', {}, btn(T('Buka fail lain'), () => file.click(), '', 'folder-open'), btn(T('Tutup'), close)));
}
function confirmDelete(n) {
  dialog(true, head('trash-2', TL(`Padam "${n}"?`, `Delete "${n}"?`)), el('p', {}, T('Label ini akan dipadam terus dan tidak boleh dikembalikan.')),
    el('footer', {}, btn(T('Batal'), openDialog), btn(T('Padam label'), async () => { try { await api('DELETE', 'label?name=' + q(n)); } catch (e) { toast(e.message); } openDialog(); }, 'danger')));
}
function check(d) {
  if (!d || d.v !== 1 || !(d.w > 0) || !(d.h > 0) || !Array.isArray(d.objects) || d.objects.some(o => !Object.hasOwn(painters, o.type))) throw new Error(T('fail label tidak sah'));
}
async function load(n) { try { const d = await api('GET', 'label?name=' + q(n)); check(d); setDoc(d, n); } catch (e) { toast(T('Tidak dapat dibuka: ') + e.message); } }
async function put(n, over) { await api('PUT', `label?name=${q(n)}&overwrite=${over ? 1 : 0}`, JSON.stringify(doc)); name = n; dirty = false; header(); saveState(); toast(TL(`"${n}" disimpan.`, `"${n}" saved.`)); }
let savedName = null;
async function save(next) {
  if (!name || savedName !== name && dirty && !(await exists(name))) return saveAs(next);
  try { await put(name, true); savedName = name; if (next) next(); } catch (e) { toast(T('Tidak dapat disimpan: ') + e.message); }
}
async function exists(n) { try { return (await api('GET', 'labels')).labels.some(l => l.name === n); } catch { return false; } }
function saveAs(next) {
  const i = el('input', { type: 'text', value: name, maxLength: 100 }), err = el('p', { className: 'err' });
  let over = '';
  const go = async e => {
    e.preventDefault(); const n = i.value.trim();
    try { await put(n, over === n); savedName = n; close(); if (typeof next === 'function') next(); } catch (x) {
      if (x.status === 409) { over = n; err.textContent = T('Nama ini sudah ada. Tekan Simpan sekali lagi untuk menggantikannya.'); } else err.textContent = x.message;
    }
  };
  dialog(true, el('form', { onsubmit: go }, head('save', T('Simpan label')), field(T('Nama'), i), err, el('footer', {}, el('button', { type: 'button', onclick: close }, T('Batal')), el('button', { className: 'primary' }, T('Simpan')))));
  i.focus(); i.select();
}

/* ---------- data ---------- */
function dataDialog() {
  const err = el('p', { className: 'err' });
  const take = async body => {
    try {
      const rows = await api('POST', 'table', body), seen = new Set();
      const n = Math.max(...rows.map(r => r.length));
      const cols = Array.from({ length: n }, (_, i) => { let c = (rows[0][i] || '').replace(/[{}]/g, '').trim() || T('Lajur ') + (i + 1); const b = c; for (let k = 2; seen.has(c.toUpperCase()); k++) c = `${b} ${k}`; seen.add(c.toUpperCase()); return c; });
      table = { cols, rows: rows.slice(1) }; rowIx = 0; refresh(); dataDialog();
    } catch (e) { err.textContent = e.message; }
  };
  const file = el('input', { type: 'file', accept: '.xlsx,.csv,.tsv,.txt', hidden: true, onchange: () => file.files[0] && take(file.files[0]) });
  const paste = el('textarea', { id: 'paste', rows: 4, placeholder: T('Tampal sel daripada Excel di sini, termasuk baris tajuk') });
  dialog(false, head('table-2', T('Data Excel')), el('p', { className: 'note' }, T('Baris pertama ialah nama medan. Setiap baris berikutnya menjadi satu label.')),
    file, table && el('p', {}, TL(`${table.rows.length} baris dimuatkan.`, `${table.rows.length} rows loaded.`)),
    table && el('div', { className: 'list' }, el('table', {}, el('tr', {}, table.cols.map(c => el('th', {}, c))), table.rows.slice(0, 50).map(r => el('tr', {}, table.cols.map((_, i) => el('td', {}, r[i] || '')))))),
    paste, err, el('footer', {}, table && btn(T('Buang data'), () => { table = null; rowIx = 0; refresh(); dataDialog(); }, 'danger'), btn(T('Guna data yang ditampal'), () => take(paste.value), '', 'clipboard-paste'), btn(T('Pilih fail'), () => file.click(), '', 'upload'), btn(T('Selesai'), close, 'primary')));
}

/* ---------- fon printer ---------- */
const sendRaw = parts => api('POST', `print?printer=${q(prefs.print.printer)}&title=CetakLabel`, new Blob(parts));
async function choosePrinter() {
  const ps = await api('GET', 'printers'), P = prefs.print;
  if (!ps.some(p => p.name === P.printer)) {
    const x = ps.find(p => /xp-?420/i.test(p.name + p.driver)) || ps.find(p => /xprinter|label/i.test(p.name + p.driver)) || ps.find(p => p.default);
    P.printer = x ? x.name : '';
  }
  return ps;
}
async function fontDialog() {
  let printers = []; const err = el('p', { className: 'err' });
  try { printers = await choosePrinter(); } catch (e) { err.textContent = e.message; }
  const send = (parts, msg) => async () => { try { await sendRaw(parts()); toast(msg); } catch (e) { err.textContent = e.message; } };
  const L = grid(doc), pr = el('select', { onchange: e => { prefs.print.printer = e.target.value; saveState(); } }, printers.map(p => el('option', { value: p.name }, p.name)));
  pr.value = prefs.print.printer;
  dialog(false, head('type', T('Fon dalaman printer')),
    el('p', { className: 'note' }, T('Cetak helaian contoh, kemudian tandakan hanya fon yang keluar pada kertas. Fon bertanda dipaparkan dalam pilihan fon.')),
    field('Printer', pr),
    el('div', { className: 'btns' }, btn(TL(`Cetak contoh fon (kertas ${r1(L.w)} × ${r1(L.h)} mm)`, `Print font samples (${r1(L.w)} × ${r1(L.h)} mm paper)`), send(() => fontPages(prefs.print), T('Contoh fon dihantar.'))),
      btn(T('Cetak senarai fail printer'), send(() => [tsplHeader(L.w, L.h, prefs.print), enc('FILES\r\n')], T('Arahan senarai fail dihantar.')))), err,
    el('div', { className: 'fonts' }, PORDER.map(f => el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: prefs.fonts.includes(f), onchange: e => {
      prefs.fonts = e.target.checked ? [...prefs.fonts, f] : prefs.fonts.filter(x => x !== f); saveState();
    } }), `${PFONTS[f].label}${PFONTS[f].pt ? '' : TL(` (${PFONTS[f].w} × ${PFONTS[f].h} titik)`, ` (${PFONTS[f].w} × ${PFONTS[f].h} dots)`)}`))),
    el('footer', {}, btn(T('Selesai'), () => { close(); refresh(); }, 'primary')));
}
// Setiap fon dilabel dengan fon Windows, jadi nama tetap keluar walaupun fonnya tiada.
// Garis di bawah contoh menunjukkan lebar yang dijangka.
function fontPages(P) {
  const L = grid(doc), W = Math.min(L.w, 108), out = [tsplHeader(L.w, L.h, P)];
  let d, y;
  const flush = () => { if (d && d.objects.length) out.push(...tsplPage(renderPage(d, [{}]), 1, P)); d = blank(W, L.h); y = 3; };
  flush();
  for (const f of PORDER) {
    if (f === '9' || f === '1.EFT') flush(); // fon yang mungkin tiada diasingkan pada helaian lain
    const F = PFONTS[f], c = F.pt ? pmetric(f, 14, 14) : pmetric(f, 1, 1);
    let s = 'ABC abc 0123456789 /-.#';
    while (s.length > 3 && c.width(s) > dots(W - 6)) s = s.slice(0, -1);
    const h = c.h / DPMM;
    if (y + h + 6 > L.h - 2) flush();
    d.objects.push(text(3, y, W - 6, 3.4, F.label, '1x1', { font: 'Arial', size: 7 }),
      text(3, y + 3.6, W - 6, h, s, '1x1', { pf: f, ptw: 14, pth: 14, shrink: false }));
    if (!F.pt) d.objects.push(obj('line', 3, y + 3.9 + h, c.width(s) / DPMM, 0.125));
    y += h + 6;
  }
  flush();
  return out;
}

/* ---------- cetak ---------- */
function parseRange(s, n) {
  if (!s.trim()) return Array.from({ length: n }, (_, i) => i);
  const out = [];
  for (const p of s.split(',')) {
    const m = p.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/); if (!m) return null;
    const a = +m[1], b = +(m[2] || m[1]); if (a < 1 || b > n || a > b) return null;
    for (let i = a; i <= b; i++) out.push(i - 1);
  }
  return out;
}

async function printDialog() {
  const P = prefs.print;
  let printers = [], perr = '';
  try { printers = await choosePrinter(); } catch (e) { perr = e.message; }
  await loadImages(doc);
  const job = { count: 1, copies: 1, range: '' };
  const fields = fieldsOf(doc), usesNo = fields.has('NO');
  const ask = [...fields].filter(([k]) => !['NO', 'TARIKH', 'MASA', 'DATE', 'TIME'].includes(k) && !(table && table.cols.some(c => c.toUpperCase() === k)));
  const err = el('p', { className: 'err' }), info = el('p', { className: 'note' }), pv = el('div', { className: 'pv' });
  let pageIx = 0, busy = false, stop = false;

  // Senarai label: satu set nilai bagi setiap label yang berbeza.
  const items = () => {
    const rows = table ? parseRange(job.range, table.rows.length) : Array.from({ length: job.count }, () => -1);
    if (!rows) return null;
    const now = new Date(), typed = {};
    ask.forEach(([k]) => { typed[k] = prefs.values[k] || ''; });
    return rows.map((r, i) => ({ ...builtins(now, prefs.no.start + i, prefs.no.digits), ...typed, ...rowVars(r) }));
  };
  // Halaman: [senarai label, bilangan salinan].
  const pages = () => {
    const it = items(); if (!it) return null;
    const per = grid(doc).per; if (!per) return [];
    if (!doc.sheet.on) return it.map(v => [[v], job.copies]);
    const flat = it.flatMap(v => Array(job.copies).fill(v)), out = [];
    for (let i = 0; i < flat.length; i += per) out.push([flat.slice(i, i + per), 1]);
    return out;
  };
  let t;
  const preview = () => { clearTimeout(t); t = setTimeout(() => {
    err.textContent = '';
    const ps = pages();
    if (!ps || !ps.length) { info.textContent = ''; pv.replaceChildren(); go.disabled = true; err.textContent = ps ? T('Tiada label untuk dicetak. Semak saiz kertas.') : T('Julat baris tidak sah. Contoh: 1-5, 8'); return; }
    pageIx = clamp(pageIx, 0, ps.length - 1);
    const w = [], pg = renderPage(doc, ps[pageIx][0], w);
    drawPrinterTexts(pg.g, pg.texts);
    pv.replaceChildren(pg.canvas, el('div', {}, el('button', { disabled: !pageIx, className: 'ib', ariaLabel: T('Helaian sebelum'), onclick: () => { pageIx--; preview(); } }, icon('chevron-left')), ` ${pageIx + 1} / ${ps.length} `, el('button', { disabled: pageIx >= ps.length - 1, className: 'ib', ariaLabel: T('Helaian berikut'), onclick: () => { pageIx++; preview(); } }, icon('chevron-right'))));
    const sheets = ps.reduce((a, p) => a + p[1], 0);
    info.textContent = TL(`${sheets} helai kertas akan digunakan.`, `Paper needed: ${sheets} sheet${sheets === 1 ? '' : 's'}.`);
    if (w.length) err.textContent = T('Amaran: ') + w[0].msg + '.';
    else if (dots(grid(doc).w) > MAX_DOTS) err.textContent = T('Amaran: bahagian selepas 108 mm tidak akan dicetak.');
    go.disabled = busy || !P.printer;
  }, 60); };

  const inp = (o, k, label, min, max, stepBy = 1) => field(label, el('input', { type: 'number', value: o[k], min, max, step: stepBy, oninput: e => { const v = e.target.valueAsNumber; if (v >= min && v <= max && (stepBy < 1 || Number.isInteger(v))) { o[k] = v; preview(); saveState(); } }, onchange: e => { e.target.value = o[k]; } }));
  const psel = (k, label, opts) => { const s = el('select', { onchange: e => { P[k] = typeof P[k] === 'number' ? +e.target.value : e.target.value; saveState(); preview(); } }, opts.map(([v, x]) => el('option', { value: v }, x))); s.value = P[k]; return field(label, s); };
  const pchk = (k, label) => el('label', { className: 'chk' }, el('input', { type: 'checkbox', checked: P[k], onchange: e => { P[k] = e.target.checked; saveState(); } }), label);

  const send = async parts => { await api('POST', `print?printer=${q(P.printer)}&title=${q(name || 'CetakLabel')}`, new Blob(parts)); };
  const run = async () => {
    const ps = pages(); if (!ps || !ps.length || busy) return;
    const nItems = items().length;
    busy = true; stop = false; go.disabled = test.disabled = true; cancel.textContent = T('Henti');
    let done = 0;
    try {
      const L = grid(doc), head = tsplHeader(L.w, L.h, P);
      for (let i = 0; i < ps.length && !stop; i += 10) {
        const parts = [head], lot = ps.slice(i, i + 10);
        for (const [list, n] of lot) parts.push(...tsplPage(renderPage(doc, list), n, P));
        await send(parts); done += lot.length;
        info.textContent = TL(`Menghantar ${done} / ${ps.length}`, `Sending ${done} / ${ps.length}`);
        await new Promise(r => setTimeout(r));
      }
      if (stop) { err.textContent = TL(`Dihentikan selepas ${done} daripada ${ps.length} helai dihantar.`, `Stopped after sending ${done} of ${ps.length} sheets.`); return; }
      if (usesNo) prefs.no.start += nItems;
      saveState(); close(); refresh(); toast(T('Dihantar ke printer.'));
    } catch (e) { err.textContent = TL(`Gagal selepas ${done} helai dihantar: ${e.message}`, `Failed after sending ${done} sheets: ${e.message}`); } finally { busy = false; go.disabled = test.disabled = false; cancel.textContent = T('Tutup'); }
  };
  const go = btn(T('Cetak'), run, 'primary', 'printer'), cancel = btn(T('Tutup'), () => { if (busy) stop = true; else close(); });
  const test = btn(T('Cetak halaman ujian'), async () => { if (!P.printer) return; try { await send(testPage(P)); toast(T('Halaman ujian dihantar.')); } catch (e) { err.textContent = e.message; } });
  const png = btn(T('Simpan PNG'), () => { const c = pv.querySelector('canvas'); if (c) c.toBlob(b => { const a = el('a', { href: URL.createObjectURL(b), download: (name || 'label') + '.png' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }); }, '', 'image-down');

  dialog(false, head('printer', T('Cetak')), el('div', { className: 'two' }, pv, el('div', {},
    psel('printer', 'Printer', printers.length ? printers.map(p => [p.name, p.name + (p.offline ? T(' (luar talian)') : '')]) : [['', perr || T('Tiada printer dijumpai')]]),
    ask.map(([k, label]) => field(label, el('input', { type: 'text', value: prefs.values[k] || '', oninput: e => { prefs.values[k] = e.target.value; preview(); saveState(); } }))),
    el('div', { className: 'row' }, table ? field(TL(`Baris (1-${table.rows.length})`, `Rows (1-${table.rows.length})`), el('input', { type: 'text', placeholder: T('Semua'), oninput: e => { job.range = e.target.value; pageIx = 0; preview(); } })) : usesNo ? inp(job, 'count', T('Bilangan nombor'), 1, 5000) : null,
      inp(job, 'copies', usesNo || table ? T('Salinan setiap label') : T('Bilangan label'), 1, 999), usesNo && inp(prefs.no, 'start', T('Nombor mula'), 0, 999999999), usesNo && inp(prefs.no, 'digits', T('Bilangan digit'), 1, 12)),
    el('details', {}, el('summary', {}, T('Tetapan printer')), el('div', { className: 'row', style: 'margin-top:8px' },
      psel('media', T('Jenis kertas'), [['gap', T('Ada jarak antara label')], ['mark', T('Tanda hitam')], ['none', T('Gulungan berterusan')]]), inp(P, 'gap', T('Jarak (mm)'), 0, 25, 0.1),
      inp(P, 'density', T('Kegelapan (0-15)'), 0, 15), psel('speed', T('Kelajuan'), [[2, T('2 (paling tajam)')], [3, '3'], [4, '4'], [5, '5'], [6, T('6 (laju)')]]),
      inp(P, 'offx', T('Anjak kanan (mm)'), -20, 20, 0.1), inp(P, 'offy', T('Anjak bawah (mm)'), -20, 20, 0.1)),
      pchk('flip', T('Pusing 180°')), pchk('invert', T('Tukar hitam dan putih')), el('div', { className: 'btns' }, test, btn(T('Fon printer'), fontDialog, '', 'type'))), info, err)),
    el('footer', {}, png, cancel, go));
  $('#dlg').oncancel = e => { if (busy) { e.preventDefault(); stop = true; } };
  preview();
}

// Halaman ujian menunjukkan arah, sempadan dan semua fon dalaman printer.
function testPage(P) {
  const L = grid(doc), W = Math.min(L.w, 108), d = blank(W, L.h, [obj('rect', 1, 1, W - 2, L.h - 2, { thick: 0.3, fill: false })]);
  let y = 3;
  for (const s of ['1x1', '2x1', '3x1', '4x1', '5x1']) {
    const c = pcell(s), t = TL(`Fon ${c.f} AaBb 123`, `Font ${c.f} AaBb 123`), w = t.length * c.w / DPMM;
    if (y + c.h / DPMM + 1 > L.h - 2 || w > W - 5) break;
    // Garis bawah sama lebar dengan teks jika saiz fon printer seperti dijangka.
    d.objects.push(text(3, y, W - 4, c.h / DPMM, t, s, { shrink: false }), obj('line', 3, y + c.h / DPMM + 0.3, w, 0.2));
    y += c.h / DPMM + 1.5;
  }
  const s = Math.min(20, L.h - y - 3, W - 6);
  if (s >= 8) d.objects.push(obj('qr', 3, y, s, s, { sym: 'qrcode', ecl: 'M', text: 'CETAKLABEL' }));
  return [tsplHeader(L.w, L.h, P), ...tsplPage(renderPage(d, [{}]), 1, P)];
}

/* ---------- mula ---------- */
$('#bNew').onclick = newDialog; $('#bOpen').onclick = openDialog; $('#bSave').onclick = () => save(); $('#bSaveAs').onclick = () => saveAs();
$('#bUndo').onclick = () => step(undo, redo); $('#bRedo').onclick = () => step(redo, undo);
$('#bData').onclick = dataDialog; $('#bPrint').onclick = printDialog;
document.querySelectorAll('[data-lang]').forEach(b => { b.classList.toggle('on', b.dataset.lang === LANG); b.ariaPressed = String(b.dataset.lang === LANG); b.onclick = () => setLang(b.dataset.lang); });
document.querySelectorAll('[data-act]').forEach(b => { b.onclick = () => act(b.dataset.act); });
for (const [id, k] of [['#tGrid', 'grid'], ['#tSnap', 'snap']]) $(id).onclick = () => { prefs.view[k] = !prefs.view[k]; views(); saveState(); draw(); };
function views() { for (const [id, k] of [['#tGrid', 'grid'], ['#tSnap', 'snap']]) { $(id).classList.toggle('on', prefs.view[k]); $(id).ariaPressed = String(prefs.view[k]); } }
async function printerStatus() {
  const e = $('#sPrinter'), show = (c, t) => { e.className = c; e.lastChild.textContent = t; };
  try { const p = (await choosePrinter()).find(x => x.name === prefs.print.printer); p ? show(p.offline ? 'off' : 'on', p.name + (p.offline ? T(' (luar talian)') : '')) : show('off', T('Tiada printer')); } catch { show('off', T('Printer tidak dapat dibaca')); }
}
addEventListener('focus', printerStatus);
$('#dlg').addEventListener('close', () => { printerStatus(); header(); });
$('#zRange').oninput = e => setZoom(6 ** (e.target.value / 100));
document.querySelectorAll('[data-add]').forEach(b => { b.onclick = () => addKind(b.dataset.add); });
$('#imgFile').onchange = e => { if (e.target.files[0]) addImage(e.target.files[0]); e.target.value = ''; };
$('#rPrev').onclick = () => { rowIx = Math.max(0, rowIx - 1); header(); draw(); };
$('#rNext').onclick = () => { rowIx = Math.min(table.rows.length - 1, rowIx + 1); header(); draw(); };
const setZoom = z => { fit = false; zoom = clamp(z, 0.1, 6); draw(); };
$('#zIn').onclick = () => setZoom(zoom * 1.25); $('#zOut').onclick = () => setZoom(zoom / 1.25); $('#zFit').onclick = () => { fit = true; draw(); };
$('#work').addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); } }, { passive: false });
new ResizeObserver(() => doc && draw()).observe($('#work'));

(async () => {
  let s = {};
  try { s = await api('GET', 'state'); } catch { /* mula dengan tetapan asal */ }
  if (s.prefs) prefs = { ...prefs, ...s.prefs, print: { ...DEFAULT_PRINT, ...s.prefs.print } };
  if (!Array.isArray(prefs.fonts)) prefs.fonts = [...PDEFAULT];
  // ZPL D ditambah kepada pilihan asal dalam 0.4.0; tambah sekali sahaja kepada tetapan lama.
  if (!prefs.zplD && !prefs.fonts.includes('D.FNT')) prefs.fonts.push('D.FNT');
  prefs.zplD = true; prefs.lang = LANG;
  try { const d = JSON.parse(sessionStorage.getItem('table')); if (d && d.table) ({ table, rowIx } = d); } catch { /* tiada data */ }
  sessionStorage.removeItem('table');
  prefs.view = { grid: false, snap: true, ...prefs.view }; views(); printerStatus();
  try { check(s.draft.doc); setDoc(s.draft.doc, s.draft.name || '', !!s.draft.dirty); } catch { setDoc(blank(), ''); }
  new EventSource('/api/alive?t=' + q(token));
})();
