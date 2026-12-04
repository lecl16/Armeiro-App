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
const REG = [['N.º', m => m.n, 7], ['Data', m => dmy(m.date), 12], ['Ato', m => m.act_label, 18], ['Fabricante', m => m.item.make, 18], ['Modelo', m => m.item.model, 18],
  ['Calibre', m => m.item.calibre, 12], ['N.º série', m => m.item.serial, 16], ['Qtd.', m => m.qty, 8], ['Comprador / vendedor', m => m.party?.name, 28],
  ['NIF / doc.', m => [m.party?.nif, m.party?.doc_no].filter(Boolean).join(' / '), 20], ['Licença / alvará', m => m.licence || (m.party?.alvara ? 'Alvará n.º ' + m.party.alvara : ''), 28],
  ['Aut. compra', m => m.auth, 14], ['Livrete', m => m.weapon_livrete || m.item.livrete, 14], ['Fatura', m => m.invoice, 14],
  ['Observações', m => [m.notes, m.void_at ? `ANULADO em ${dmy(m.void_at)}: ${m.void_reason}` : ''].filter(Boolean).join(' | '), 30]];
function groups(rows) { // armas e munições em separado, por classe (art. 51.º n.º 3)
  const g = [];
  for (const [k, l] of [['weapon_id', 'Armas'], ['ammo_id', 'Munições']]) for (const c of R.CLASSES) {
    const r = rows.filter(m => m[k] && m.item.class === c); if (r.length) g.push([`${l} – Classe ${c}`, r]);
  }
  return g;
}
const table = (cols, rows) => `<table><thead><tr>${cols.map(c => `<th>${c[0]}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map((c, i) => `<td${r.void_at && i < cols.length - 1 ? ' class="x"' : ''}>${esc(c[1](r))}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
function registerHtml(shop, f, rows) {
  const sub = `Período: ${f.from ? dmy(f.from) : 'início'} a ${dmy(f.to || R.today())} · Emitido em ${dmy(R.today())}`;
  return page('Registo diário', shop, head('Registo diário de armas e munições', shop, sub) + (groups(rows).map(([t, r]) => `<h2>${t}</h2>${table(REG, r)}`).join('') || '<p>Sem registos neste período.</p>'));
}
const STW = [['Classe', x => x.class, 9], ['Tipo', x => x.type, 18], ['Fabricante', x => x.make, 20], ['Modelo', x => x.model, 20], ['Calibre', x => x.calibre, 14], ['N.º série', x => x.serial, 18], ['Livrete', x => x.livrete, 16], ['Local', x => x.where, 20]];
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
const registerXlsx = rows => sheets(groups(rows).map(([t, r]) => [t, REG, r]));
const stockXlsx = s => sheets([['Armas', STW, s.weapons], ['Munições', STA, s.ammo]]);
function declarationHtml(shop, d) {
  const p = d.party, buy = d.act === 'COMPRA';
  const me = [['Nome', shop.name], ['NIF', shop.nif], ['Morada', shop.address], ['Alvará de armeiro', [shop.alvara, shop.alvara_type && 'tipo ' + shop.alvara_type].filter(Boolean).join(', ')]];
  const them = [['Nome', p.name], ['NIF', p.nif], ['Documento', [p.doc_no && p.doc_type, p.doc_no, p.doc_valid && 'válido até ' + dmy(p.doc_valid)].filter(Boolean).join(', ')],
    ['Data de nascimento', dmy(p.birth)], ['Morada', p.address], ['Licença / alvará', d.licence || (p.alvara ? 'Alvará n.º ' + p.alvara : '')]];
  const dl = a => `<dl>${a.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v) || '________________________'}</dd>`).join('')}</dl>`;
  const lines = d.lines.filter(m => m.weapon_id && !m.void_at && R.FIREARM.includes(m.item.class));
  const cols = [['Classe', m => m.item.class], ['Tipo', m => m.item.type], ['Marca', m => m.item.make], ['Modelo', m => m.item.model], ['Calibre', m => m.item.calibre], ['Capacidade', m => m.item.capacity], ['N.º de série', m => m.item.serial], ['Livrete', m => m.item.livrete], ['Aut. compra', m => m.auth], ['Preço', m => eur(m.price)]];
  const one = c => `<section class="copy">${head('Declaração de compra e venda de arma', { name: c }, `Art. 31.º da Lei n.º 5/2006 · Registo n.º ${d.id}`)}
    <h2>Vendedor</h2>${dl(buy ? them : me)}<h2>Comprador</h2>${dl(buy ? me : them)}<h2>Arma(s)</h2>${table(cols, lines)}
    <p>Vendedor e comprador declaram que, em ${dmy(d.date)}, foi transmitida a propriedade da(s) arma(s) acima identificada(s).${d.act === 'CEDENCIA' ? ' Transmissão por cedência.' : ''}</p>
    ${d.invoice ? `<p>Fatura: ${esc(d.invoice)}</p>` : ''}<div class="sig"><div>O vendedor</div><div>O comprador</div></div></section>`;
  return page('Declaração de compra e venda', shop, one('Original – comprador') + one('Duplicado – vendedor'));
}
module.exports = { registerHtml, registerXlsx, stockHtml, stockXlsx, declarationHtml };
