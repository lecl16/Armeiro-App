const ExcelJS = require('exceljs');
const R = require('./rules');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dmy = s => (s ? s.slice(0, 10).split('-').reverse().join('/') : '');
const eur = c => (c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ',') + ' €');
const page = (title, shop, body) => `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><style>
body{font:10pt "Segoe UI",Arial,sans-serif;color:#111}h1{font-size:15pt;margin:0}h2{font-size:11pt;margin:14pt 0 4pt}.s{color:#444;margin:2pt 0 10pt}
table{border-collapse:collapse;width:100%;font-size:8pt}th,td{border:1px solid #999;padding:3pt;text-align:left;vertical-align:top}th{background:#eee}
tr{break-inside:avoid}thead{display:table-header-group}.x{text-decoration:line-through;color:#777}.copy{break-after:page}.copy:last-child{break-after:auto}
dl{display:grid;grid-template-columns:140pt 1fr;gap:3pt;margin:0}dt{color:#444}dd{margin:0}.sig{display:grid;grid-template-columns:1fr 1fr;gap:40pt;margin-top:50pt}.sig div{border-top:1px solid #111;padding-top:4pt;text-align:center}
</style>${body}`;
const head = (title, shop, sub) => `<h1>${esc(title)}</h1><p class="s">${esc(shop.name || '')}${shop.nif ? ' · NIF ' + esc(shop.nif) : ''}${shop.alvara ? ' · Alvará n.º ' + esc(shop.alvara) + (shop.alvara_type ? ' (tipo ' + esc(shop.alvara_type) + ')' : '') : ''}<br>${esc(sub)}</p>`;
const VOID = m => (m.void_at ? `ANULADO em ${dmy(m.void_at)}: ${m.void_reason}` : '');
// Formato geral: munições e movimentos de armas sem livro (desativação)
const REG = [['Data', m => dmy(m.date), 12], ['Ato', m => m.act_label, 18], ['Fabricante', m => m.item.make, 18], ['Modelo', m => m.item.model, 18],
  ['Calibre', m => m.item.calibre, 12], ['N.º série', m => m.item.serial, 16], ['Qtd.', m => m.qty, 8], ['Comprador / vendedor', m => m.party?.name, 28],
  ['NIF / doc.', m => [m.party?.nif, m.party?.doc_no].filter(Boolean).join(' / '), 20], ['Licença / alvará', m => m.licence || (m.party?.alvara ? 'Alvará n.º ' + m.party.alvara : ''), 28],
  ['Aut. compra', m => m.auth, 14], ['Livrete', m => m.weapon_livrete || m.item.livrete, 14], ['Fatura', m => m.invoice, 14],
  ['Observações', m => [m.notes, VOID(m)].filter(Boolean).join(' | '), 30]];

// Munições: o formato geral mais o «Saldo» da munição depois do movimento (como no livro em papel)
const AMMO = REG.flatMap(c => (c[0] === 'Qtd.' ? [c, ['Saldo', m => (m.void_at ? '' : m.balance ?? ''), 9]] : [c]));
// Pedido 10: livros de entradas e saídas de armas, com colunas conforme a classe
// A licença usada na venda ficou gravada em texto no registo ("D n.º 123 (val. 31/12/2030)"; "Alvará n.º 9")
function licOf(m) {
  const parts = String(m.licence || '').split('; '), l = parts.map(x => x.match(/^(.+?) n\.º (.+) \(val\. (\d\d\/\d\d\/\d{4})\)$/)).filter(Boolean);
  const x = l.find(y => R.LICENCES[y[1]]?.includes(m.item.class)) || l[0];
  if (x) return { no: `${x[2]} (${x[1]})`, valid: x[3] };
  if (parts.some(y => y.startsWith('Alvará n.º')) && m.party?.alvara) return { no: `${m.party.alvara} (alvará)`, valid: dmy(m.party.alvara_valid) };
  return { no: '', valid: '' };
}
const OBS = ['OBSERVAÇÕES', m => [['COMPRA', 'VENDA'].includes(m.act) || m.act.startsWith('REP_') || m.act.startsWith('GUARDA_') ? '' : m.act_label,
  m.auth && `Aut. compra ${m.auth}`, m.invoice && `Fatura ${m.invoice}`, ...String(m.licence || '').split('; ').filter(x => x.startsWith('Aut. especial')),
  m.notes, VOID(m)].filter(Boolean).join(' | '), 34];
const FAMILY = c => (R.FIREARM.includes(c) ? 'BCD' : c === 'E' ? 'E' : 'G'); // a classe F segue o formato da G
function bookCols(book, cls) {
  const out = book.endsWith('SAI'), sale = book === 'SAI', f = FAMILY(cls), i = k => m => m.item[k] ?? '';
  const c = {
    entry: ['Nº DE ENTRADA', m => (out ? m.ref_seq : m.seq) ?? '', 11], date: ['DATA', m => dmy(m.date), 11], sub: ['SUBTIPO', i('type'), 16],
    barrels: ['Nº DE CANOS', i('barrels'), 8], cal: ['CALIBRE', i('calibre'), 11], make: ['FABRICANTE/MARCA', i('make'), 18], model: ['MODELO', i('model'), 16],
    serial: ['Nº DE SÉRIE', i('serial'), 16], livrete: ['Nº DO LIVRETE', i('livrete'), 14], cap: ['CAPACIDADE', i('capacity'), 11],
    who: [sale ? 'NOME DO COMPRADOR' : 'NOME DO PROPRIETÁRIO', m => m.party?.name ?? '', 26], nif: ['NIF', m => m.party?.nif ?? '', 12],
  };
  const cols = { BCD: ['entry', 'date', 'sub', 'barrels', 'cal', 'make', 'model', 'serial', 'livrete', 'who', 'nif'], G: ['entry', 'date', 'sub', 'cal', 'make', 'model', 'serial', 'who'],
    E: ['entry', 'date', 'sub', 'cap', 'make', 'who'] }[f].map(k => c[k]);
  const extra = !sale ? [] : f === 'BCD' ? [['Nº LICENÇA/ALVARÁ', m => licOf(m).no, 16], ['VALIDADE DA LICENÇA/ALVARÁ', m => licOf(m).valid, 13]]
    : f === 'G' ? [['TIPO DE IDENTIFICAÇÃO', m => m.party?.doc_type ?? '', 16], ['Nº DE IDENTIFICAÇÃO', m => m.party?.doc_no ?? '', 16]]
      : [['Nº DA LICENÇA', m => licOf(m).no, 16], ['VALIDADE DA LICENÇA', m => licOf(m).valid, 13]];
  return [...(out ? [['Nº DE SAÍDA', m => m.seq ?? '', 11]] : []), ...cols, ...extra, OBS];
}
const BOOK_NAMES = { ENT: ['Registo de entradas', 'Entradas'], SAI: ['Registo de saídas', 'Saídas'], REP_ENT: ['Reparação – entradas', 'Reparação entradas'],
  REP_SAI: ['Reparação – saídas', 'Reparação saídas'], GUARDA_ENT: ['Guarda – entradas', 'Guarda entradas'], GUARDA_SAI: ['Guarda – saídas', 'Guarda saídas'] };
const bySeq = (a, b) => (a.seq ?? Infinity) - (b.seq ?? Infinity) || a.date.localeCompare(b.date) || a.id - b.id;
// Um quadro por livro e por classe (art. 51.º n.º 3), ordenado pelo n.º; depois as munições
function groups(rows) {
  const g = [], arms = rows.filter(m => m.weapon_id), book = m => m.book || R.bookOf(m.act);
  for (const b of Object.keys(R.BOOKS)) for (const c of R.CLASSES) {
    const r = arms.filter(m => book(m) === b && (m.sclass || m.item.class) === c).sort(bySeq);
    if (r.length) g.push({ title: `${BOOK_NAMES[b][0]} – Classe ${c}`, sheet: `${BOOK_NAMES[b][1]} ${c}`, cols: bookCols(b, c), rows: r });
  }
  const other = arms.filter(m => !book(m));
  if (other.length) g.push({ title: 'Outros movimentos de armas (desativação)', sheet: 'Outros movimentos de armas', cols: REG, rows: other });
  for (const c of R.CLASSES) {
    const r = rows.filter(m => m.ammo_id && m.item.class === c);
    if (r.length) g.push({ title: `Munições – Classe ${c}`, sheet: `Munições ${c}`, cols: AMMO, rows: r });
  }
  return g;
}
const table = (cols, rows) => `<table><thead><tr>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map((c, i) => `<td${r.void_at && i < cols.length - 1 ? ' class="x"' : ''}>${esc(c[1](r))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
function registerHtml(shop, f, rows) {
  const sub = `Registo diário (art. 51.º da Lei n.º 5/2006) · Período: ${f.from ? dmy(f.from) : 'início'} a ${dmy(f.to || R.today())} · Emitido em ${dmy(R.today())}`;
  return page('Registos de Movimentos', shop, head('Registos de movimentos de armas e munições', shop, sub) + (groups(rows).map(x => `<h2>${esc(x.title)}</h2>${table(x.cols, x.rows)}`).join('') || '<p>Sem registos neste período.</p>'));
}
const STW = [['Classe', x => x.class, 9], ['Subtipo', x => x.type, 18], ['Fabricante', x => x.make, 20], ['Modelo', x => x.model, 20], ['Calibre', x => x.calibre, 14], ['N.º série', x => x.serial, 18], ['Livrete', x => x.livrete, 16], ['Local', x => x.where, 20]];
const STA = [['Classe', x => x.class, 9], ['Fabricante', x => x.make, 20], ['Modelo', x => x.model, 20], ['Calibre', x => x.calibre, 14], ['Quantidade', x => x.qty, 12]];
function stockHtml(shop, s) {
  return page('Stock', shop, head('Existências de armas e munições', shop, `Em ${dmy(s.date)} · Emitido em ${dmy(R.today())}`) +
    `<h2>Armas (${s.weapons.length})</h2>${table(STW, s.weapons)}<h2>Munições (${s.ammo.reduce((t, a) => t + a.qty, 0)})</h2>${table(STA, s.ammo)}`);
}
async function sheets(list) {
  const wb = new ExcelJS.Workbook();
  for (const [name, cols, rows] of list) {
    const ws = wb.addWorksheet(name.replace(/[\\/*?:[\]]/g, ' ').slice(0, 31));
    ws.columns = cols.map(c => ({ header: c[0], width: c[2] })); ws.getRow(1).font = { bold: true }; ws.views = [{ state: 'frozen', ySplit: 1 }];
    rows.forEach(r => ws.addRow(cols.map(c => c[1](r) ?? '')));
  }
  if (!list.length) wb.addWorksheet('Sem registos');
  return wb.xlsx.writeBuffer();
}
const registerXlsx = rows => sheets(groups(rows).map(x => [x.sheet, x.cols, x.rows]));
const stockXlsx = s => sheets([['Armas', STW, s.weapons], ['Munições', STA, s.ammo]]);
function declarationHtml(shop, d) {
  const p = d.party, buy = d.act === 'COMPRA';
  const me = [['Nome', shop.name], ['NIF', shop.nif], ['Morada', shop.address], ['Alvará de armeiro', [shop.alvara, shop.alvara_type && 'tipo ' + shop.alvara_type].filter(Boolean).join(', ')]];
  const them = [['Nome', p.name], ['NIF', p.nif], ['Documento', [p.doc_no && p.doc_type, p.doc_no, p.doc_valid && 'válido até ' + dmy(p.doc_valid)].filter(Boolean).join(', ')],
    ['Data de nascimento', dmy(p.birth)], ['Morada', p.address], ['Licença / alvará', d.licence || (p.alvara ? 'Alvará n.º ' + p.alvara : '')]];
  const dl = a => `<dl>${a.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v) || '________________________'}</dd>`).join('')}</dl>`;
  const lines = d.lines.filter(m => m.weapon_id && !m.void_at && R.FIREARM.includes(m.item.class));
  const cols = [['Classe', m => m.item.class], ['Subtipo', m => m.item.type], ['Marca', m => m.item.make], ['Modelo', m => m.item.model], ['Calibre', m => m.item.calibre], ['Capacidade', m => m.item.capacity], ['N.º de série', m => m.item.serial], ['Livrete', m => m.item.livrete], ['Aut. compra', m => m.auth], ['Preço', m => eur(m.price)]];
  const one = c => `<section class="copy">${head('Declaração de compra e venda de arma', { name: c }, `Art. 31.º da Lei n.º 5/2006 · Registo n.º ${d.id}`)}
    <h2>Vendedor</h2>${dl(buy ? them : me)}<h2>Comprador</h2>${dl(buy ? me : them)}<h2>Arma(s)</h2>${table(cols, lines)}
    <p>Vendedor e comprador declaram que, em ${dmy(d.date)}, foi transmitida a propriedade da(s) arma(s) acima identificada(s).${d.act === 'CEDENCIA' ? ' Transmissão por cedência.' : ''}</p>
    ${d.invoice ? `<p>Fatura: ${esc(d.invoice)}</p>` : ''}<div class="sig"><div>O vendedor</div><div>O comprador</div></div></section>`;
  return page('Declaração de compra e venda', shop, one('Original – comprador') + one('Duplicado – vendedor'));
}
module.exports = { groups, bookCols, registerHtml, registerXlsx, stockHtml, stockXlsx, declarationHtml };
