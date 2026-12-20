// Exportação de todos os dados para Excel. Não inclui palavra-passe nem código de recuperação.
const ExcelJS = require('exceljs');
const R = require('./rules');
const { FIELDS } = require('./importer');
const day = s => (R.validDate(s) ? new Date(s + 'T00:00:00Z') : s || '');
const eur = c => (c === null || c === undefined ? '' : c / 100);
const clean = v => (typeof v === 'string' ? v.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, 32767) : v ?? '');
const moment = s => (s ? new Date(s).toLocaleString('pt-PT') : '');
const KIND = { particular: 'Particular', armeiro: 'Armeiro / fornecedor', empresa: 'Empresa / entidade' };
const ST = { novo: 'Entrada anulada', stock: 'Em stock', saiu: 'Vendida / saiu', oficina: 'Na oficina', guarda: 'À guarda', devolvida: 'Devolvida' };
const heads = kind => Object.values(FIELDS[kind]).map(f => f[0]);
function build(svc) {
  const L = l => [l?.type ?? '', l?.number ?? '', day(l?.valid_until)];
  const parties = svc.listParties({ all: true }), rows = k => parties.filter(p => (p.kind === 'particular') === k);
  const state = x => (x.active ? 'Ativo' : 'Inativo');
  const weapons = svc.all('SELECT * FROM weapons WHERE profile_id=? ORDER BY id', svc.p), ammo = svc.listAmmo({ all: true });
  // Pela ordem de FIELDS.armas (as colunas da importação), mais os números e os canos/kits em texto
  const list = (j, f) => JSON.parse(j || '[]').map(f).join('; ');
  const W = w => [...Object.keys(FIELDS.armas).map(k => (k === 'sale_price' ? eur(w.price) : w[k])),
    list(w.idnums, r => `${r.type || 'Número'}: ${r.number}`), list(w.kits, r => [r.type || 'Cano', r.class && 'classe ' + r.class, r.number && 'n.º ' + r.number, r.calibre, r.bore, r.length && r.length + ' cm'].filter(Boolean).join(' '))];
  const reg = svc.register({ voided: true }).sort((a, b) => a.id - b.id), shop = svc.getShop();
  const docs = svc.all('SELECT * FROM docs WHERE profile_id=? AND psp_due IS NOT NULL ORDER BY id', svc.p);
  return [
    // Nas três primeiras, as colunas são as da importação (a ordem de FIELDS)
    ['Clientes', [...heads('clientes'), 'Tipo de documento', 'Estado'], rows(true).flatMap(p => (p.licences.length ? p.licences : [null]).map(l =>
      [p.ext_id, p.name, p.nif, p.doc_no, day(p.doc_valid), day(p.birth), p.address, p.phone, p.email, ...L(l), p.hunter_no, day(p.hunter_valid), p.notes, p.doc_type, state(p)]))],
    ['Armas', [...heads('armas'), 'Outros números', 'Canos e kits'], weapons.filter(w => w.status === 'stock').map(W)],
    ['Munições', heads('municoes'), ammo.map(a => [a.class, a.make, a.model, a.calibre, a.stock, a.min_stock, eur(a.price)])],
    ['Fornecedores e empresas', ['Tipo de ficha', 'ID (faturação)', 'Nome da entidade', 'NIF', 'N.º de alvará', 'Tipo de alvará', 'Validade do alvará', 'Morada', 'Telefone', 'E-mail', 'Notas', 'Estado'],
      rows(false).map(p => [KIND[p.kind], p.ext_id, p.name, p.nif, p.alvara, p.alvara_type, day(p.alvara_valid), p.address, p.phone, p.email, p.notes, state(p)])],
    ['Histórico de armas', [...heads('armas'), 'Outros números', 'Canos e kits', 'Estado'], weapons.map(w => [...W(w), ST[w.status]])],
    // Só a lista: os ficheiros anexados só se repõem com a cópia .sqlite
    ['Anexos (lista)', ['Arma', 'N.º de série', 'Tipo de documento', 'Ficheiro', 'Tamanho (KB)', 'Movimento', 'Anexado em'],
      weapons.flatMap(w => svc.listAttachments(w.id).map(a => [`${w.make} ${w.model || ''}`.trim(), w.serial, a.kind, a.name, Math.ceil(a.size / 1024), a.movement, day(a.created.slice(0, 10))]))],
    ['Registo diário', ['Id', 'Livro', 'Classe da série', 'N.º', 'N.º de entrada', 'Documento', 'Data', 'Ato', 'Artigo', 'Classe', 'Subtipo', 'Fabricante', 'Modelo', 'Calibre', 'N.º de série', 'Capacidade', 'N.º de canos', 'Quantidade', 'Variação do stock', 'Preço (€)', 'Pessoa', 'ID (faturação)', 'NIF', 'N.º documento', 'Morada', 'Licença / alvará', 'Aut. compra', 'Livrete', 'Fatura', 'Observações', 'Registado em', 'Anulado em', 'Motivo da anulação'],
      reg.map(m => [m.id, m.book_label, m.sclass, m.seq, m.ref_seq, m.doc_id, day(m.date), m.act_label, m.weapon_id ? 'Arma' : 'Munição', m.item.class, m.item.type, m.item.make, m.item.model, m.item.calibre, m.item.serial, m.item.capacity, m.item.barrels, m.qty, m.delta, eur(m.price), m.party?.name, m.party?.ext_id, m.party?.nif, m.party?.doc_no, m.party?.address,
        m.licence || (m.party?.alvara ? 'Alvará n.º ' + m.party.alvara : ''), m.auth, m.weapon_livrete || m.item.livrete, m.invoice, m.notes, moment(m.created), moment(m.void_at), m.void_reason])],
    ['Declarações PSP', ['Documento', 'Data da venda', 'Cliente', 'Prazo', 'Entregue em', 'Referência', 'Anulada'], docs.map(d => [d.id, day(d.date), d.party ? JSON.parse(d.party).name : '', day(d.psp_due), day(d.psp_done), d.psp_ref,
      reg.some(m => m.doc_id === d.id && m.weapon_id && !m.void_at) ? '' : 'Sim'])],
    ['Loja', ['Dado', 'Valor'], [['Alvará (perfil)', shop.profile], ['Nome', shop.name], ['NIF', shop.nif], ['Morada', shop.address], ['Telefone', shop.phone], ['N.º de alvará', shop.alvara], ['Tipo de alvará', shop.alvara_type], ['Validade do alvará', day(shop.alvara_valid)],
      ['Classes com autorização de compra obrigatória', (shop.auth_classes || []).join(', ')], ['Exportado em', moment(new Date().toISOString())]]],
  ];
}
async function exportAll(svc) {
  const sheets = build(svc), wb = new ExcelJS.Workbook(), info = wb.addWorksheet('Leia-me');
  info.getColumn(1).width = 110; info.getCell('A1').font = { bold: true, size: 14 };
  info.addRows([[`Dados da app Armeiro – ${svc.getShop().profile || ''}`], ['Este ficheiro contém dados pessoais e não está protegido. Guarde-o em local seguro.'],
    ['Os clientes e fornecedores são de todos os alvarás. As armas, munições, registos e declarações são só deste alvará.'], ['As folhas Clientes, Armas e Munições podem ser importadas de novo em Definições > Importar.'],
    ['As restantes folhas são para consulta. Alterar este ficheiro não altera a app.'],
    ['Para recuperar tudo tal como estava, use uma cópia de segurança (.sqlite) em Definições > Repor uma cópia.'], ...sheets.map(([n, , r]) => [`${n}: ${r.length} linha(s)`])].map(([t]) => [t]));
  for (const [name, head, rows] of sheets) {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.addRow(head).font = { bold: true };
    head.forEach((h, i) => { const c = ws.getColumn(i + 1); c.width = Math.min(40, Math.max(12, h.length + 3)); if (/preço/i.test(h)) c.numFmt = '#,##0.00'; });
    for (const r of rows) ws.addRow(r.map(clean)).eachCell(c => { if (c.value instanceof Date) c.numFmt = 'dd/mm/yyyy'; });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: head.length } };
  }
  return { data: Buffer.from(await wb.xlsx.writeBuffer()), total: sheets.reduce((s, x) => s + x[2].length, 0) };
}
module.exports = { exportAll, build };
