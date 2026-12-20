const ExcelJS = require('exceljs');
const fs = require('node:fs');
const path = require('node:path');
const R = require('./rules');
const { UserError } = require('./service');
const strip = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
// campo: [rótulo, obrigatório, nomes de coluna reconhecidos]
const FIELDS = {
  armas: {
    class: ['Classe', 1, 'classe'], category: ['Tipo (Armas / Armas de fogo)', 0, 'categoria'], type: ['Subtipo', 0, 'subtipo tipo tipodearma'], make: ['Marca / fabricante', 1, 'marca fabricante'], model: ['Modelo', 0, 'modelo'],
    calibre: ['Calibre', 0, 'calibre cal'], serial: ['N.º de série', 0, 'nserie nodeserie numerodeserie serie nofabrico numero ndeserie nserial'],
    capacity: ['Capacidade', 0, 'capacidade'], barrels: ['N.º de canos', 0, 'canos ncanos nodecanos numerodecanos ndecanos'], livrete: ['Livrete', 0, 'livrete nlivrete nolivrete manifesto'],
    action: ['Funcionamento', 0, 'funcionamento'], ignition: ['Percussão', 0, 'percussao'], loading: ['Municiamento', 0, 'municiamento'], hammers: ['Cães', 0, 'caes'],
    length: ['Comprimento total (cm)', 0, 'comprimento comprimentototal'], barrel_sets: ['N.º de conjuntos de canos', 0, 'conjuntosdecanos nconjuntosdecanos numerodeconjuntodecanos'],
    shots: ['N.º de tiros', 0, 'tiros ntiros nodetiros numerodetiros'], punches: ['Punções', 0, 'puncoes'], active: ['Componente ativo (%)', 0, 'componenteativo componenteactivo'], voltage: ['Voltagem (volts)', 0, 'voltagem'], sale_price: ['Preço de venda', 0, 'preco pvp precodevenda'], notes: ['Notas', 0, 'notas observacoes'],
  },
  municoes: {
    class: ['Classe', 1, 'classe'], make: ['Marca / fabricante', 1, 'marca fabricante'], model: ['Modelo / carga', 0, 'modelo carga descricao'], calibre: ['Calibre', 1, 'calibre cal'],
    qty: ['Quantidade (munições)', 1, 'quantidade qtd stock qt'], min_stock: ['Stock mínimo', 0, 'stockminimo minimo'], price: ['Preço', 0, 'preco pvp'],
  },
  clientes: {
    ext_id: ['ID (faturação)', 0, 'id idcliente codigo codigocliente codcliente ncliente nodecliente numerocliente'],
    name: ['Nome', 1, 'nome cliente nomecompleto'], nif: ['NIF', 0, 'nif contribuinte ncontribuinte'], doc_no: ['N.º documento', 0, 'cc bi cartaocidadao ndocumento documento'],
    doc_valid: ['Validade documento', 0, 'validadecc validadedocumento'], birth: ['Data de nascimento', 0, 'nascimento datanascimento datadenascimento'],
    address: ['Morada', 0, 'morada endereco'], phone: ['Telefone', 0, 'telefone telemovel contacto tlm'], email: ['E-mail', 0, 'email'],
    lic_type: ['Tipo de licença', 0, 'licenca tipolicenca tipodelicenca'], lic_no: ['N.º de licença', 0, 'nlicenca numerolicenca nodelicenca ndelicenca'], lic_valid: ['Validade da licença', 0, 'validadelicenca validadedalicenca'],
    hunter_no: ['N.º da carta de caçador', 0, 'cartacacador ncartacacador cartadecacador ncartadecacador nodacartadecacador ndacartadecacador'], hunter_valid: ['Validade da carta de caçador', 0, 'validadecarta validadecartacacador validadedacartadecacador'], notes: ['Notas', 0, 'notas observacoes'],
  },
};
function cell(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return v; // mantém o número: 0.425 não pode passar por 425
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(x => x.text).join('');
    if ('result' in v) return cell(v.result);
    if (v.formula || v.sharedFormula || v.error) return '';
    if (v.text !== undefined) return cell(v.text);
    return '';
  }
  return String(v).trim();
}
function parseCsv(text) {
  const first = text.split(/\r?\n/, 1)[0];
  const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"' && f === '') q = true;
    else if (ch === sep) { row.push(f.trim()); f = ''; }
    else if (ch === '\n') { row.push(f.trim()); rows.push(row); row = []; f = ''; }
    else if (ch !== '\r') f += ch;
  }
  if (f !== '' || row.length) { row.push(f.trim()); rows.push(row); }
  return rows;
}
const isHead = r => r.filter(x => x !== '').length >= 2;
async function readTable(file, kind) {
  const ext = path.extname(file).toLowerCase(); let rows, nums, sheet = null;
  if (fs.statSync(file).size > 20e6) throw new UserError('O ficheiro é demasiado grande (máximo 20 MB).');
  if (ext === '.csv' || ext === '.txt') {
    const b = fs.readFileSync(file); let s;
    try { s = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { s = new TextDecoder('windows-1252').decode(b); }
    rows = parseCsv(s.replace(/^﻿/, ''));
  } else if (ext === '.xlsx') {
    const wb = new ExcelJS.Workbook();
    try { await wb.xlsx.readFile(file); } catch { throw new UserError('Não foi possível ler o ficheiro. Se estiver protegido, grave uma cópia sem palavra-passe.'); }
    // Escolhe a folha cujos títulos melhor correspondem ao que se está a importar
    const all = wb.worksheets.filter(w => w.actualRowCount > 0).map(ws => {
      const r = [], n = []; ws.eachRow((row, no) => { const a = []; for (let i = 1; i <= ws.columnCount; i++) a.push(cell(row.getCell(i).value)); r.push(a); n.push(no); });
      const head = r.find(isHead), map = head && kind ? autoMap(kind, head.map(String)) : {};
      const need = kind ? Object.entries(FIELDS[kind]).filter(([k, f]) => f[1] && map[k] >= 0).length : 0;
      const byName = kind && strip(ws.name) === kind ? 2 : kind && strip(ws.name).includes(kind) ? 1 : 0;
      return { name: ws.name, r, n, score: need * 10 + Object.keys(map).length + byName * 5 };
    }).sort((x, y) => y.score - x.score);
    if (all.length) { rows = all[0].r; nums = all[0].n; sheet = all[0].name; }
  } else throw new UserError('Formato não suportado. No Excel, use "Guardar como" e escolha .xlsx ou .csv.');
  // `lines` guarda o número real da linha no ficheiro, para o utilizador a encontrar no Excel
  const keep = (rows || []).map((r, i) => ({ r, n: nums ? nums[i] : i + 1 })).filter(x => x.r.some(v => v !== ''));
  const h = keep.findIndex(x => isHead(x.r)); // salta títulos por cima da tabela
  if (h < 0 || keep.length < h + 2) throw new UserError('O ficheiro não tem dados: é preciso uma linha de títulos e pelo menos uma linha de dados.');
  return { sheet, headers: keep[h].r.map((x, i) => String(x) || `Coluna ${i + 1}`), rows: keep.slice(h + 1).map(x => x.r), lines: keep.slice(h + 1).map(x => x.n) };
}
function autoMap(kind, headers) {
  const m = {};
  // Cada coluna serve um só campo; os nomes alternativos contam pela ordem (ex.: «Subtipo» antes de «Tipo»)
  const used = new Set(), find = n => headers.findIndex((h, j) => !used.has(j) && strip(h) === n);
  for (const k of [...Object.keys(FIELDS[kind])].sort((a, b) => (a === 'category') - (b === 'category'))) {
    const [label, , names] = FIELDS[kind][k];
    for (const n of [strip(label), ...names.split(' ')]) { const i = find(n); if (i >= 0) { m[k] = i; used.add(i); break; } }
  }
  // Com colunas «Tipo» e «Subtipo», a «Tipo» é a categoria (Armas / Armas de fogo)
  if (kind === 'armas' && m.category === undefined) { const i = find('tipo'); if (i >= 0) m.category = i; }
  return m;
}
function date(v) {
  if (!v) return '';
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(v);
  const s = m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v;
  if (!R.validDate(s)) throw new UserError(`Data inválida: "${v}" (use dd/mm/aaaa).`);
  return s;
}
function cents(v) {
  if (v === '' || v === null || v === undefined) return null;
  if (typeof v === 'number') { if (v < 0) throw new UserError(`Preço inválido: ${v}.`); return Math.round(Number((v * 100).toFixed(6))); }
  let s = v.replace(/[€\s\u00a0]/g, '');
  if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); // 1.250 = mil duzentos e cinquenta
  else if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) throw new UserError(`Preço inválido: "${v}".`);
  return Math.round(Number(s) * 100);
}
function int(v, label) {
  const s = String(v).replace(/[\s\u00a0]/g, '');
  if (typeof v !== 'number' && /^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ''));
  if (!/^\d+$/.test(s)) throw new UserError(`${label}: "${v}" não é um número inteiro.`);
  return Number(s);
}
const cls = v => v.toUpperCase().replace(/CLASSE|[\s.]/g, '');
// Testa ou grava linha a linha; cada linha com erro é ignorada e explicada.
function run(svc, { kind, rows, lines, map, date: day }, commit) {
  const before = svc.one('SELECT COALESCE(MAX(id),0) n FROM weapons').n;
  const errors = []; let ok = 0;
  const missing = Object.entries(FIELDS[kind]).filter(([k, f]) => f[1] && !(map[k] >= 0)).map(([, f]) => f[0]);
  if (missing.length) throw new UserError('Indique a coluna de: ' + missing.join(', ') + '.');
  const STOP = Symbol('teste');
  try {
    svc.tx(() => {
      rows.forEach((r, i) => {
        svc.db.exec('SAVEPOINT linha');
        try {
          const v = {}; for (const k in FIELDS[kind]) { const x = map[k] >= 0 ? r[map[k]] ?? '' : ''; v[k] = typeof x === 'number' && ['price', 'sale_price', 'qty', 'min_stock'].includes(k) ? x : String(x).trim(); }
          one(svc, kind, v, day, before); svc.db.exec('RELEASE linha'); ok++;
        } catch (e) {
          svc.db.exec('ROLLBACK TO linha'); svc.db.exec('RELEASE linha');
          if (!e.user) throw e;
          errors.push({ line: lines ? lines[i] : i + 1, message: e.issues ? e.issues.join(' ') : e.message, row: r.join(' | ') });
        }
      });
      if (!commit) throw STOP; // teste: desfaz tudo
    });
  } catch (e) { if (e !== STOP) throw e; }
  return { ok, errors };
}
function one(svc, kind, v, day, before) {
  const eq = (a, b) => String(a ?? '').toUpperCase().replace(/\s+/g, '') === String(b ?? '').toUpperCase().replace(/\s+/g, '');
  const base = { act: 'STOCK_INICIAL', date: day, override: 'Importação de dados' };
  // Sem n.º de série não há como distinguir: recusa o que já existia antes desta importação
  if (kind === 'armas' && !v.serial && svc.all('SELECT * FROM weapons WHERE id<=? AND profile_id=?', before, svc.p).some(w => !w.serial && w.status === 'stock' && eq(w.class, cls(v.class)) && ['make', 'model', 'calibre'].every(k => eq(w[k], v[k]))))
    throw new UserError(`${v.make} ${v.model}: já existe em stock um artigo igual sem n.º de série.`);
  if (kind === 'armas') svc.record({ ...base, lines: [{ kind: 'arma', weapon: { ...v, class: cls(v.class), sale_price: cents(v.sale_price) } }] });
  else if (kind === 'municoes') {
    const a = { class: cls(v.class), make: v.make, model: v.model, calibre: v.calibre, min_stock: v.min_stock !== '' ? int(v.min_stock, 'Stock mínimo') : 0, price: cents(v.price) };
    const n = s => String(s ?? '').toUpperCase().replace(/\s+/g, '');
    const same = svc.all('SELECT * FROM ammo WHERE profile_id=?', svc.p).find(x => ['class', 'make', 'model', 'calibre'].every(k => n(x[k]) === n(a[k])));
    // Evita duplicar o stock se o mesmo ficheiro for importado duas vezes
    if (same && svc.one("SELECT 1 x FROM movements WHERE ammo_id=? AND act='STOCK_INICIAL' AND void_at IS NULL", same.id)) throw new UserError('Esta munição já tem stock inicial registado.');
    const id = same ? same.id : svc.saveAmmo(a), qty = int(v.qty, 'Quantidade');
    if (qty) svc.record({ ...base, lines: [{ kind: 'municao', ammo_id: id, qty }] });
  } else {
    if (svc.listParties({ all: true }).some(p => p.kind === 'particular' && !v.nif && !v.doc_no && !v.ext_id && strip(p.name) === strip(v.name))) throw new UserError('Já existe uma ficha com este nome.');
    const licences = [];
    if (v.lic_type || v.lic_no) {
      const t = v.lic_type.replace(/licen[çc]a|tipo|["']/gi, '').trim();
      const type = [...Object.keys(R.LICENCES), ...R.OTHER_LICENCES].find(x => strip(x) === strip(t)) || 'Outra';
      licences.push({ type, number: v.lic_no, valid_until: date(v.lic_valid) });
    }
    v.nif = v.nif.replace(/\s/g, '');
    const cur = svc.listParties({ all: true }).find(p => p.kind === 'particular' && strip(p.name) === strip(v.name) && ((v.ext_id && eq(p.ext_id, v.ext_id)) || (v.nif && eq(p.nif, v.nif)) || (v.doc_no && eq(p.doc_no, v.doc_no))));
    // Mesma pessoa noutra linha: junta só a licença nova
    if (cur && licences.length && (!v.ext_id || !cur.ext_id || eq(v.ext_id, cur.ext_id)) && (!v.nif || !cur.nif || eq(v.nif, cur.nif)) && (!v.doc_no || !cur.doc_no || eq(v.doc_no, cur.doc_no))) {
      if (cur.licences.some(l => l.type === licences[0].type && eq(l.number, licences[0].number))) throw new UserError('Este cliente e esta licença já estão registados.');
      svc.saveParty({ ...cur, ...(cur.hunter_no ? {} : { hunter_no: v.hunter_no, hunter_valid: date(v.hunter_valid) }), licences: [...cur.licences, ...licences] }); return;
    }
    svc.saveParty({ ...v, kind: 'particular', doc_type: v.doc_no ? 'Cartão de Cidadão' : '', birth: date(v.birth), doc_valid: date(v.doc_valid), hunter_valid: date(v.hunter_valid), licences });
  }
}
module.exports = { FIELDS, readTable, parseCsv, autoMap, run };
