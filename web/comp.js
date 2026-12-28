'use strict';
// Label komponen: satu label dibahagi kepada kotak kecil, setiap kotak tiga baris
// (nilai, pakej, spesifikasi) dengan fon sendiri bagi setiap baris.
const COMP_COLS = [['value', T('Nilai'), 14], ['pkg', T('Pakej'), 10], ['spec', T('Label / Spesifikasi'), 12], ['copies', T('Salinan'), 4]];
const COMP_ALIAS = {
  nilai: 'value', name: 'value', nama: 'value', pakej: 'pkg', package: 'pkg', footprint: 'pkg', salinan: 'copies',
  spesifikasi: 'spec', specification: 'spec', label: 'spec', 'label_/_spesifikasi': 'spec', 'label/spesifikasi': 'spec', kadar: 'spec', rating: 'spec', marking: 'spec',
};
const COMP_EXAMPLE = [
  ['10u', 'C0805', '10V'], ['TP4056', 'SOT-23', 'LTH7'], ['100n', 'C1210', '50V'], ['10k', 'R0603', '1%'],
  ['XC6206', 'SOT-23', '662K'], ['2N3906', 'SOT-23', '2A'], ['AO3401', 'SOT-23', 'A19T'], ['USBLC6', 'SOT-23-6', 'UL26'],
].map(([value, pkg, spec]) => ({ value, pkg, spec, copies: '1' }));
const COMP_LINES = [{ f: '3', n: 1, pt: 8 }, { f: '2', n: 1, pt: 6 }, { f: '3', n: 1, pt: 8 }];

// Fon printer hanya ada aksara ASCII, jadi simbol biasa ditukar.
const compAscii = s => s.replace(/([kKM])[ΩΩ]/g, '$1').replace(/[ΩΩ]/g, 'R').replace(/[µμ]/g, 'u').replace(/±/g, '');

// Satu baris pada satu fon: { h, wide, next } dan salah satu daripada c (fon printer) atau px (fon Windows).
function compLine(text, l) {
  const F = PFONTS[l.f], s = F ? compAscii(text) : text;
  if (F && isAscii(s)) {
    const t = F.upper ? s.toUpperCase() : s, at = c => ({
      s: t, c, h: c.h, wide: c.width(t),
      next: () => { const d = smaller(c) || (/^[12]$/.test(c.f) ? null : pmetric(c.h > 20 ? '2' : '1', 1, 1)); return d && at(d); },
    });
    return at(F.pt ? pmetric(l.f, l.pt, l.pt) : pmetric(l.f, l.n, l.n));
  }
  const family = F ? 'Arial' : l.f, font = px => `bold ${px}px "${family}", Arial, sans-serif`;
  const at = px => { ruler.font = font(px); return { s, px, font: font(px), h: Math.ceil(px * 0.95), wide: ruler.measureText(s).width, next: () => (px > 10 ? at(Math.max(10, px * 0.94)) : null) }; };
  return at(F ? (F.pt ? ptDots(l.pt) : F.h * l.n) : ptDots(l.pt));
}

painters.trio = (o, g, w, h, _t, warn) => {
  // Setiap baris dikecilkan sehingga muat; yang masih panjang dipecah dua, kemudian dipotong.
  const fit = (text, l) => {
    let x = compLine(text, l);
    while (x.wide > w) { const n = x.next(); if (!n) return null; x = n; }
    return x;
  };
  const lines = o.lines.map((l, i) => {
    const text = o.texts[i].trim(), one = fit(text, l);
    if (one) { if (one.h < compLine(text, l).h) warn('small'); return [one]; }
    warn('small');
    const mid = Math.ceil(text.length / 2), two = splitTwo(text) || [text.slice(0, mid), text.slice(mid)];
    return two.map(s => { let x = fit(s, l); while (!x) { warn(TL(`"${text}" terlalu panjang dan dipotong`, `"${text}" is too long and was cut`)); s = s.slice(0, -1); x = fit(s, l); } return x; });
  }).flat();
  let gap = o.gap;
  const total = () => lines.reduce((a, l) => a + l.h, 0) + gap * (lines.length - 1);
  while (total() > h) {
    if (gap > 2) { gap--; continue; }
    const tall = lines.map((l, i) => [l.h, i]).sort((a, b) => b[0] - a[0]).find(([, i]) => lines[i].next());
    if (!tall) { warn(T('tiga baris tidak muat dalam kotak ini')); break; }
    lines[tall[1]] = lines[tall[1]].next(); warn('small');
  }
  // Tinggi setiap baris mengikut fon pilihan, supaya baris selari antara kotak walaupun ada yang dikecilkan.
  const want = o.lines.map((l, i) => compLine(o.texts[i].trim(), l).h), even = lines.length === 3 && want.reduce((a, b) => a + b, 0) + gap * 2 <= h;
  const slot = i => (even ? Math.max(want[i], lines[i].h) : lines[i].h);
  let y = Math.max(0, Math.floor((h - lines.reduce((a, _, i) => a + slot(i), 0) - gap * (lines.length - 1)) / 2));
  const out = [];
  for (const [i, l] of lines.entries()) {
    const top = y + Math.floor((slot(i) - l.h) / 2);
    if (l.s) {
      if (l.c) out.push({ x: Math.floor((w - l.wide) / 2), y: top, c: l.c, s: l.s });
      else { g.font = l.font; g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(l.s, w / 2, top + l.h / 2); }
    }
    y += slot(i) + gap;
  }
  return out;
};

function compPages(M) {
  const cw = M.w / M.cols, ch = M.h / M.rows, notes = [], list = [];
  const doc = { v: 1, w: cw, h: ch, objects: [], sheet: { on: true, w: M.w, h: M.h, gx: 0, gy: 0, cut: M.cut } };
  M.items.forEach((r, i) => {
    const texts = ['value', 'pkg', 'spec'].map(k => String(r[k] || '').trim());
    if (!texts.some(Boolean)) return;
    const o = { id: '', type: 'trio', x: 0.25, y: 0.5, w: cw - 0.5, h: ch - 1, rot: 0, texts, lines: M.lines, gap: 8 };
    const cell = { $doc: { v: 1, w: cw, h: ch, objects: [o] }, $row: i + 1 };
    for (let n = clamp(parseInt(r.copies, 10) || 1, 1, 999); n > 0; n--) list.push(cell);
  });
  const per = M.cols * M.rows, pages = [];
  for (let i = 0; i < list.length; i += per) pages.push({ doc, list: list.slice(i, i + per) });
  // Semakan muat dibuat sekali bagi setiap komponen, bukan setiap salinan.
  let small = 0;
  for (const cell of new Set(list)) {
    const w = [], [, g] = newCanvas(dots(cw), dots(ch));
    renderLabel(cell.$doc, null, g, 0, 0, [], w);
    const msgs = new Set(w.map(x => x.msg)); if (msgs.delete('small')) small++;
    msgs.forEach(m => notes.push(TL(`Baris ${cell.$row}: ${m}`, `Row ${cell.$row}: ${m}`)));
  }
  return { pages, notes, small, count: list.length, empty: pages.length * per - list.length };
}

// Baris ComStock kepada tiga baris: 10uF 0805 10V -> 10u / C0805 / 10V.
function compFromComstock(r) {
  const cls = CLASS[r.kind.toUpperCase()] || 'X';
  let value = r.value, spec = r.rating || r.tolerance || r.subtype;
  if ('CL'.includes(cls)) value = value.replace(/^([\d.]+\s*[pnuµm])[FH]$/, '$1');
  // "AO3401A A19T": perkataan kedua ialah tanda pada komponen.
  const m = 'QDU'.includes(cls) && !spec && value.match(/^(\S+)\s+(\S{1,8})$/);
  if (m) { value = m[1]; spec = m[2]; }
  return { value, pkg: magPackage(cls, r.kind, r.footprint), spec, copies: '1' };
}

async function compDialog() {
  prefs.comp = { items: [], w: 50, h: 30, cols: 4, rows: 2, cut: 'marks', lines: COMP_LINES, ...prefs.comp };
  const M = prefs.comp; M.lines = clone(M.lines);
  if (typeof M.cut === 'boolean') M.cut = M.cut ? 'lines' : 'marks'; // tetapan daripada 0.6.0
  const blankRow = () => ({ value: '', pkg: '', spec: '', copies: '1' });
  if (!M.items.length) M.items = clone(COMP_EXAMPLE);
  let printers = [], ix = 0, timer;
  const err = el('p', { className: 'err' }), info = el('p', { className: 'note' }), pv = el('div', { className: 'pv' }), body = el('tbody');
  try { printers = await choosePrinter(); } catch (e) { err.textContent = e.message; }

  const { go, cancel, job } = pageJob(M, () => compPages(M).pages, info, err);
  const preview = () => { clearTimeout(timer); timer = setTimeout(() => {
    const r = compPages(M); ix = clamp(ix, 0, Math.max(0, r.pages.length - 1));
    go.disabled = job.busy || !r.pages.length || !prefs.print.printer;
    const p = r.pages[ix];
    if (!p) pv.replaceChildren(); else {
      const pg = renderPage({ ...p.doc, sheet: { ...p.doc.sheet, cut: M.cut === 'marks' && 'marks' } }, p.list), z = 2; drawPrinterTexts(pg.g, pg.texts);
      // Sempadan kotak ditunjukkan pada skrin sahaja, kecuali garis penuh dipilih.
      const [c, g] = newCanvas(pg.W * z, pg.H * z); g.imageSmoothingEnabled = false; g.drawImage(pg.canvas, 0, 0, c.width, c.height);
      g.strokeStyle = M.cut === 'lines' ? '#000' : '#8fb4dc'; g.setLineDash([8, 6]); g.beginPath();
      for (let i = 1; i < M.cols; i++) { g.moveTo(c.width * i / M.cols, 0); g.lineTo(c.width * i / M.cols, c.height); }
      for (let i = 1; i < M.rows; i++) { g.moveTo(0, c.height * i / M.rows); g.lineTo(c.width, c.height * i / M.rows); }
      g.stroke();
      pv.replaceChildren(c, el('div', {}, el('button', { disabled: !ix, className: 'ib', ariaLabel: T('Label sebelum'), onclick: () => { ix--; preview(); } }, icon('chevron-left')), TL(` Label ${ix + 1} / ${r.pages.length} `, ` Label ${ix + 1} / ${r.pages.length} `), el('button', { disabled: ix >= r.pages.length - 1, className: 'ib', ariaLabel: T('Label berikut'), onclick: () => { ix++; preview(); } }, icon('chevron-right'))));
    }
    info.textContent = TL(`${r.count} kotak pada ${r.pages.length} label.`, `Boxes: ${r.count}, labels: ${r.pages.length}.`)
      + (r.empty ? TL(` ${r.empty} kotak kosong pada label terakhir.`, ` Empty boxes on the last label: ${r.empty}.`) : '')
      + (r.small ? TL(` ${r.small} komponen dicetak dengan fon lebih kecil supaya muat.`, ` Components printed in a smaller font to fit: ${r.small}.`) : '');
    err.textContent = r.notes.slice(0, 3).join('. ') + (r.notes.length > 3 ? TL(` (+${r.notes.length - 3} lagi)`, ` (+${r.notes.length - 3} more)`) : '');
  }, 80); };
  const changed = () => { saveState(); preview(); };

  const table = () => body.replaceChildren(...M.items.map((r, i) => el('tr', {}, COMP_COLS.map(([k, label, size]) => el('td', {}, el('input', {
    type: 'text', value: r[k] ?? '', size, ariaLabel: TL(`${label} baris ${i + 1}`, `${label} row ${i + 1}`), oninput: e => { r[k] = e.target.value; changed(); } }))),
  el('td', {}, el('button', { className: 'ib', ariaLabel: TL(`Padam baris ${i + 1}`, `Delete row ${i + 1}`), onclick: () => { M.items.splice(i, 1); table(); changed(); } }, icon('x'))))));

  const append = add => {
    const example = JSON.stringify(M.items) === JSON.stringify(COMP_EXAMPLE);
    M.items = example ? add : [...M.items.filter(r => r.value || r.pkg || r.spec), ...add];
    saveState(); toast(TL(`${add.length} komponen ditambah.`, `${add.length} components added.`));
  };
  const take = async data => {
    try {
      const rows = await api('POST', 'table', data), raw = rows[0].map(h => h.trim().toLowerCase().replace(/\s+/g, '_'));
      if (isComstock(raw)) { comstockDialog(raw, rows.slice(1), list => { append(list.map(compFromComstock)); compDialog(); }, compDialog); return; }
      const names = raw.map(n => COMP_ALIAS[n] || n);
      if (!names.includes('value')) throw new Error(T('Lajur "value", "nilai" atau "name" tidak dijumpai.'));
      append(rows.slice(1).map(c => { const r = blankRow(); names.forEach((n, i) => { if (n in r && (c[i] || '').trim()) r[n] = c[i].trim(); }); return r; }).filter(r => r.value || r.pkg || r.spec)); table(); changed();
    } catch (e) { err.textContent = e.message; }
  };
  const file = el('input', { type: 'file', accept: '.xlsx,.csv,.tsv,.txt', hidden: true, onchange: () => { if (file.files[0]) take(file.files[0]); file.value = ''; } });
  let sure = false;
  const clear = btn(T('Kosongkan'), () => {
    if (!sure) { sure = true; clear.textContent = T('Tekan lagi untuk kosongkan'); setTimeout(() => { sure = false; clear.textContent = T('Kosongkan'); }, 3000); return; }
    M.items = [blankRow()]; table(); changed();
  }, 'danger');

  const pr = el('select', { onchange: e => { prefs.print.printer = e.target.value; saveState(); preview(); } }, printers.length ? printers.map(p => el('option', { value: p.name }, p.name)) : el('option', { value: '' }, T('Tiada printer dijumpai')));
  pr.value = prefs.print.printer;
  const num = (o, k, label, min, max, whole) => field(label, el('input', { type: 'number', min, max, step: whole ? 1 : 0.5, value: o[k], oninput: e => { const v = e.target.valueAsNumber; if (v >= min && v <= max && (!whole || Number.isInteger(v))) { o[k] = v; changed(); } }, onchange: e => { e.target.value = o[k]; } }));
  const fontRow = (l, label) => {
    const box = el('div', { className: 'row lf' }), sel = el('select', { onchange: e => { l.f = e.target.value; size(); changed(); } },
      el('optgroup', { label: T('Fon dalaman printer (tajam)') }, usable(l.f).filter(f => PFONTS[f]).map(f => el('option', { value: f }, PFONTS[f].label))),
      el('optgroup', { label: T('Fon Windows') }, FONTS.map(f => el('option', { value: f }, f))));
    sel.value = l.f;
    const size = () => box.replaceChildren(field(label, sel), PFONTS[l.f] && !PFONTS[l.f].pt ? num(l, 'n', T('Gandaan'), 1, 6, true) : num(l, 'pt', T('Saiz (pt)'), 4, 40));
    size(); return box;
  };

  const cut = el('select', { onchange: e => { M.cut = e.target.value; changed(); } }, [['marks', T('Tanda pendek')], ['lines', T('Garis putus-putus penuh')], ['', T('Tiada')]].map(([v, t]) => el('option', { value: v }, t)));
  cut.value = M.cut;

  dialog(false, head('layout-grid', T('Label komponen')), file,
    el('div', { className: 'two' }, el('div', {},
      el('div', { className: 'parts' }, el('table', {}, el('thead', {}, el('tr', {}, COMP_COLS.map(c => el('th', {}, c[1])), el('th'))), body)),
      el('div', { className: 'btns' }, btn(T('Tambah baris'), () => { M.items.push(blankRow()); table(); changed(); body.lastChild.querySelector('input').focus(); }, '', 'plus'), btn(T('Import Excel atau CSV'), () => file.click(), '', 'upload'), clear),
      pv),
    el('div', {}, field('Printer', pr),
      el('div', { className: 'row' }, num(M, 'w', T('Lebar label (mm)'), 10, 108), num(M, 'h', T('Tinggi label (mm)'), 8, 300), num(M, 'cols', T('Kotak melintang'), 1, 10, true), num(M, 'rows', T('Kotak menegak'), 1, 20, true)),
      el('h3', {}, T('Fon setiap baris')), fontRow(M.lines[0], T('Baris 1: nilai')), fontRow(M.lines[1], T('Baris 2: pakej')), fontRow(M.lines[2], T('Baris 3: spesifikasi')),
      field(T('Tanda potong'), cut),
      info, err)),
    el('footer', {}, cancel, go));
  $('#dlg').classList.add('wide', 'comp');
  $('#dlg').oncancel = e => { if (job.busy) { e.preventDefault(); job.stop = true; } };
  table(); preview();
}
$('#bComp').onclick = compDialog;
