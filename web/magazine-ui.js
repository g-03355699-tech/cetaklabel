'use strict';
// Butang Cetak dan Tutup yang menghantar halaman lima helai sekali; Tutup menjadi Henti semasa mencetak.
function pageJob(M, getPages, info, err) {
  const job = { busy: false, stop: false };
  const cancel = btn(T('Tutup'), () => { if (job.busy) job.stop = true; else close(); });
  const go = btn(T('Cetak'), async () => {
    const pages = getPages(), P = prefs.print; if (!pages.length || job.busy) return;
    job.busy = true; job.stop = false; go.disabled = true; cancel.textContent = T('Henti');
    let done = 0, msg = '';
    try {
      for (let i = 0; i < pages.length && !job.stop; i += 5) {
        const lot = pages.slice(i, i + 5), parts = [tsplHeader(M.w, M.h, P)];
        for (const p of lot) parts.push(...tsplPage(renderPage(p.doc, p.list), 1, P));
        await sendRaw(parts); done += lot.length; info.textContent = TL(`Menghantar ${done} / ${pages.length}`, `Sending ${done} / ${pages.length}`);
        await new Promise(r => setTimeout(r));
      }
      msg = job.stop && done < pages.length ? TL(`Dihentikan selepas ${done} helai dihantar.`, `Stopped after sending ${done} sheets.`) : '';
      if (!msg) toast(T('Dihantar ke printer.'));
    } catch (e) { msg = TL(`Gagal selepas ${done} helai dihantar: ${e.message}`, `Failed after sending ${done} sheets: ${e.message}`); } finally { job.busy = false; go.disabled = false; cancel.textContent = T('Tutup'); }
    if (msg) err.textContent = msg;
  }, 'primary', 'printer');
  return { go, cancel, job };
}

async function magazineDialog() {
  prefs.mag = { rows: [], w: 100, h: 150, ...prefs.mag };
  prefs.mag.font = magFont(prefs.mag); delete prefs.mag.printerFont;
  const M = prefs.mag, blankRow = () => ({ ...Object.fromEntries(MAG_COLS.map(([k]) => [k, ''])), supplier: 'LCSC', feeder: '8', copies: '1' });
  if (!M.rows.length) M.rows = clone(MAG_EXAMPLE);
  let printers = [], ix = 0, timer;
  const err = el('p', { className: 'err' }), info = el('p', { className: 'note' }), pv = el('div', { className: 'pv' }), body = el('tbody');
  try { printers = await choosePrinter(); } catch (e) { err.textContent = e.message; }
  await document.fonts.load(`bold 20px "${MAG_FONT}"`);

  const build = () => magPages(M.rows, M);
  const preview = () => { clearTimeout(timer); timer = setTimeout(() => {
    const r = build(); ix = clamp(ix, 0, Math.max(0, r.pages.length - 1));
    go.disabled = job.busy || !r.pages.length || !prefs.print.printer;
    const p = r.pages[ix];
    if (!p) pv.replaceChildren(); else {
      const w = [], pg = renderPage(p.doc, p.list, w); drawPrinterTexts(pg.g, pg.texts);
      r.notes.push(...new Set(w.filter(x => x.msg !== T('kod QR halus dan mungkin sukar diimbas, besarkan kotaknya')).map(x => x.msg)));
      pv.replaceChildren(pg.canvas, el('div', {}, el('button', { disabled: !ix, className: 'ib', ariaLabel: T('Helaian sebelum'), onclick: () => { ix--; preview(); } }, icon('chevron-left')), TL(` Helaian ${ix + 1} / ${r.pages.length}, pita ${p.w} mm `, ` Sheet ${ix + 1} / ${r.pages.length}, ${p.w} mm tape `), el('button', { disabled: ix >= r.pages.length - 1, className: 'ib', ariaLabel: T('Helaian berikut'), onclick: () => { ix++; preview(); } }, icon('chevron-right'))));
    }
    info.textContent = TL(`${r.count} pasang label, ${r.pages.length} helai kertas.`, `${r.count} label pairs, sheets of paper: ${r.pages.length}.`);
    err.textContent = r.notes.slice(0, 3).join('. ') + (r.notes.length > 3 ? TL(` (+${r.notes.length - 3} lagi)`, ` (+${r.notes.length - 3} more)`) : '');
  }, 80); };
  const changed = () => { saveState(); preview(); };

  const table = () => body.replaceChildren(...M.rows.map((r, i) => el('tr', {}, MAG_COLS.map(([k, label, size]) => el('td', {}, el('input', {
    type: 'text', value: r[k] ?? '', size, ariaLabel: TL(`${label} baris ${i + 1}`, `${label} row ${i + 1}`), oninput: e => { r[k] = e.target.value; changed(); } }))),
  el('td', {}, el('button', { className: 'ib', ariaLabel: TL(`Padam baris ${i + 1}`, `Delete row ${i + 1}`), onclick: () => { M.rows.splice(i, 1); table(); changed(); } }, icon('x'))))));

  const append = add => {
    const example = JSON.stringify(M.rows) === JSON.stringify(MAG_EXAMPLE);
    M.rows = example ? add : [...M.rows.filter(r => r.value || r.kind || r.sku), ...add];
    saveState(); toast(TL(`${add.length} komponen ditambah.`, `${add.length} components added.`));
  };
  const take = async data => {
    try {
      const rows = await api('POST', 'table', data);
      const raw = rows[0].map(h => h.trim().toLowerCase().replace(/\s+/g, '_')), names = raw.map(n => MAG_ALIAS[n] || n);
      if (isComstock(raw)) { comstockDialog(raw, rows.slice(1), list => { append(list); magazineDialog(); }, magazineDialog); return; }
      if (!names.includes('value')) throw new Error(T('Lajur "value", "nilai" atau "name" tidak dijumpai.'));
      append(rows.slice(1).map(c => { const r = blankRow(); names.forEach((n, i) => { if (n in r && (c[i] || '').trim()) r[n] = c[i].trim(); }); return r; }).filter(r => r.value || r.kind)); table(); changed();
    } catch (e) { err.textContent = e.message; }
  };
  const file = el('input', { type: 'file', accept: '.xlsx,.csv,.tsv,.txt', hidden: true, onchange: () => { if (file.files[0]) take(file.files[0]); file.value = ''; } });
  let sure = false;
  const clear = btn(T('Kosongkan'), () => {
    if (!sure) { sure = true; clear.textContent = T('Tekan lagi untuk kosongkan'); setTimeout(() => { sure = false; clear.textContent = T('Kosongkan'); }, 3000); return; }
    M.rows = [blankRow()]; table(); changed();
  }, 'danger');

  const { go, cancel, job } = pageJob(M, () => build().pages, info, err);
  const pr = el('select', { onchange: e => { prefs.print.printer = e.target.value; saveState(); } }, printers.length ? printers.map(p => el('option', { value: p.name }, p.name)) : el('option', { value: '' }, T('Tiada printer dijumpai')));
  pr.value = prefs.print.printer;
  const font = el('select', { onchange: e => { M.font = e.target.value; changed(); } }, el('option', { value: 'barlow' }, T('Barlow (seperti gambar)')), el('option', { value: 'auto' }, T('Fon printer 1 hingga 4 (automatik)')),
    usable(M.font).filter(f => !PFONTS[f].pt).map(f => el('option', { value: f }, TL(`Fon printer: ${PFONTS[f].label}`, `Printer font: ${PFONTS[f].label}`))));
  font.value = M.font;
  const size = (k, label, max) => field(label, el('input', { type: 'number', min: 20, max, value: M[k], oninput: e => { const v = e.target.valueAsNumber; if (v >= 20 && v <= max) { M[k] = v; changed(); } } }));

  dialog(false, head('microchip', T('Label magazin SMD')), file,
    el('div', { className: 'parts' }, el('table', {}, el('thead', {}, el('tr', {}, MAG_COLS.map(c => el('th', {}, c[1])), el('th'))), body)),
    el('div', { className: 'btns' }, btn(T('Tambah baris'), () => { M.rows.push(blankRow()); table(); changed(); body.lastChild.querySelector('input').focus(); }, '', 'plus'), btn(T('Import Excel atau CSV'), () => file.click(), '', 'upload'), clear),
    el('div', { className: 'two' }, pv, el('div', {}, field('Printer', pr), field(T('Fon'), font),
      el('div', { className: 'row' }, size('w', T('Lebar kertas (mm)'), 108), size('h', T('Tinggi kertas (mm)'), 500)),
      info, err)),
    el('footer', {}, cancel, go));
  $('#dlg').classList.add('wide');
  $('#dlg').oncancel = e => { if (job.busy) { e.preventDefault(); job.stop = true; } };
  table(); preview();
}
$('#bMag').onclick = magazineDialog;
