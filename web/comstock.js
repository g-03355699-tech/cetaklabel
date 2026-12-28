'use strict';
// Import eksport stok ComStock: name, category, footprint, quantity, lcsc, supplier_url.
const CATEGORY = {
  perintang: 'R', resistor: 'R', kapasitor: 'C', capacitor: 'C', induktor: 'L', inductor: 'L', diod: 'D', diode: 'D', led: 'LED', transistor: 'Q',
  ic: 'IC', mikropengawal: 'IC', penyambung: 'J', connector: 'J', kristal: 'Y', crystal: 'Y', fius: 'F', fuse: 'F', suis: 'SW', switch: 'SW',
  display: 'DISP', 'lain-lain': '',
};
// Lebar pita biasa bagi pakej yang lebih besar daripada 8 mm.
const TAPE = [[/^SOT-?223|^SOIC-8|^SMA$|^SMB$|^TSSOP/, 12], [/^SOIC-(14|16)|^TO-252|^SMC$|^SSOP/, 16]];

// Nama footprint KiCad kepada pakej pendek. Kosong jika tiada pakej yang jelas.
function shortPackage(fp) {
  fp = fp.trim();
  let m;
  if (/^\d{4}$/.test(fp)) return fp;
  if ((m = fp.match(/^(?:R|C|L|D|LED|LED_RGB|Fuse|FB|Crystal_SMD)_(\d{4})(?!\d)/))) return m[1];
  if ((m = fp.match(/^CP_Elec_([\d.]+x[\d.]+)/))) return m[1];
  if ((m = fp.match(/^(?:Pin(?:Header|Socket)|JST_[A-Z]+|HY2\.0|Molex_PicoBlade).*?_?(\d+x\d+)/))) return m[1];
  if ((m = fp.match(/(?:^|_)((?:SOT|SOD|SOIC|SOP|SSOP|TSSOP|MSOP|TO|LQFP|TQFP|QFN|DFN|DO)-\d+(?:-\d+(?![A-Z\d]))?)/))) return m[1];
  if ((m = fp.match(/^(?:D_)?(SMA|SMB|SMC)$/))) return m[1];
  return '';
}

function comstockRow(r) {
  const t = k => String(r[k] || '').trim(), cat = t('category').toLowerCase(), fp = t('footprint');
  let kind = CATEGORY[cat] ?? t('category'), value = t('name'), tolerance = '', rating = '', subtype = '';
  if (/^LED_/.test(fp)) kind = 'LED';
  if (kind === 'LED') value = value.replace(/^LED\s+/i, '');
  // "12.4k 1%" dan "1n 2kV" menggabungkan nilai, toleransi dan kadar.
  if ('RCL'.includes(kind) && kind && /^[\d.]+\s*[a-zµ]*\s/i.test(value)) {
    const [first, ...rest] = value.split(/\s+/); value = first;
    for (const w of rest) if (/%$/.test(w)) tolerance = w; else if (/^[\d.]+k?[VW]$|^(C0G|NP0|X\dR)$/i.test(w)) rating = join(rating, w); else subtype = join(subtype, w);
  }
  const pkg = shortPackage(fp), sku = t('lcsc'), tape = TAPE.find(([re]) => re.test(pkg));
  return {
    row: { kind, value, tolerance, rating, subtype, footprint: pkg, supplier: sku ? 'LCSC' : '', sku, url: sku ? '' : t('supplier_url'), feeder: String(tape ? tape[1] : 8), copies: '1' },
    name: t('name'), category: t('category'), stock: parseFloat(t('quantity')) || 0,
    // Pakej yang lazimnya datang dalam pita, bukan penyambung atau modul.
    smd: /^\d{4}$|^(SOT|SOD|SOIC|SMA|SMB|SMC|TO-25|TSSOP|SSOP|MSOP|QFN|DFN)/.test(pkg) && kind !== 'J' && kind !== 'SW',
  };
}

const isComstock = names => names.includes('name') && names.includes('category');

function comstockDialog(names, rows, done, back) {
  const items = rows.map(c => comstockRow(Object.fromEntries(names.map((n, i) => [n, c[i] || ''])))).filter(i => i.name);
  const picked = new Set(items.filter(i => i.smd && i.stock > 0));
  const body = el('tbody'), search = el('input', { type: 'text', placeholder: T('Cari nama atau kategori'), oninput: () => show() });
  const add = btn('', () => done(items.filter(i => picked.has(i)).map(i => i.row)), 'primary');
  const count = () => { add.textContent = TL(`Tambah ${picked.size} komponen`, `Add ${picked.size} components`); add.disabled = !picked.size; };
  const visible = () => { const s = search.value.trim().toLowerCase(); return items.filter(i => !s || `${i.name} ${i.category} ${i.row.footprint}`.toLowerCase().includes(s)); };
  const show = () => {
    body.replaceChildren(...visible().map(i => el('tr', {},
      el('td', {}, el('input', { type: 'checkbox', checked: picked.has(i), ariaLabel: TL(`Pilih ${i.name}`, `Choose ${i.name}`), onchange: e => { e.target.checked ? picked.add(i) : picked.delete(i); count(); } })),
      el('td', {}, i.name), el('td', {}, i.category), el('td', {}, magPackage(CLASS[i.row.kind.toUpperCase()] || 'X', i.row.kind, i.row.footprint)), el('td', {}, String(i.stock)), el('td', {}, i.row.sku))));
    count();
  };
  const pick = f => () => { for (const i of visible()) f(i) ? picked.add(i) : picked.delete(i); show(); };
  dialog(false, head('list-checks', T('Pilih komponen dari ComStock')),
    el('p', { className: 'note' }, T('Komponen SMD yang ada stok sudah ditanda. Ubah pilihan sebelum menambahnya.')),
    field(T('Cari'), search),
    el('div', { className: 'btns' }, btn(T('SMD ada stok'), pick(i => i.smd && i.stock > 0)), btn(T('Semua SMD'), pick(i => i.smd)), btn(T('Semua'), pick(() => true)), btn(T('Tiada'), pick(() => false))),
    el('div', { className: 'list pick' }, el('table', {}, el('thead', {}, el('tr', {}, ['', T('Nama'), T('Kategori'), T('Pakej'), T('Stok'), T('Kod LCSC')].map(h => el('th', {}, h)))), body)),
    el('footer', {}, btn(T('Batal'), back), add));
  show();
}
