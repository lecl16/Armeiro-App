const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { open } = require('../src/core/db'), { Service } = require('../src/core/service'), R = require('../src/core/rules'), I = require('../src/core/importer'), P = require('../src/core/reports');
const D = R.today();
function mk() {
  const s = new Service(open(':memory:'));
  s.saveShop({ name: 'Loja', auth_classes: ['B', 'B1'] });
  const c = s.saveParty({ kind: 'particular', name: 'Ana Caça', doc_no: '111', address: 'Rua', birth: '1980-01-01', licences: [{ type: 'C', number: 'L1', valid_until: R.addDays(D, 100) }] });
  const arm = s.saveParty({ kind: 'armeiro', name: 'Forn', alvara: '9', alvara_type: '2', alvara_valid: R.addDays(D, 100) });
  const a = s.saveAmmo({ class: 'C', make: 'Norma', calibre: '.308 Win' });
  return { s, c, arm, a };
}
const W = (serial, o) => ({ kind: 'arma', weapon: { class: 'C', make: 'Tikka', model: 'T3', calibre: '.308', serial, ...o } });
const buyW = (x, serial, o, date = D) => { x.s.record({ act: 'COMPRA', date, party_id: x.arm, lines: [W(serial, o)] }); return x.s.listWeapons().find(w => w.serial === serial).id; };
const buyA = (x, qty, date = D) => x.s.record({ act: 'COMPRA', date, party_id: x.arm, lines: [{ kind: 'municao', ammo_id: x.a, qty }] });
const sale = (x, lines, o) => ({ act: 'VENDA', date: D, party_id: x.c, lines, confirmed: true, ...o });
const sellA = (x, qty, o, l) => sale(x, [{ kind: 'municao', ammo_id: x.a, qty, weapon_livrete: 'LV', ...l }], o);
const errs = (x, p) => x.s.validate(p).errors.join('\n');

test('compra e venda de arma, declaração e prazo PSP', () => {
  const x = mk(), id = buyW(x, 'A1');
  const r = x.s.record(sale(x, [{ kind: 'arma', weapon_id: id, price: 100000 }]));
  assert.equal(r.declaration, true); assert.equal(x.s.getWeapon(id).status, 'saiu');
  const p = x.s.pspList(); assert.equal(p[0].psp_due, R.addDays(D, 15));
  x.s.pspDone({ id: p[0].id, date: D, ref: 'r' }); assert.equal(x.s.pspList().length, 0);
  assert.match(P.declarationHtml(x.s.getShop(), x.s.getDoc(r.doc_id)), /Tikka/);
  assert.match(errs(x, sale(x, [{ kind: 'arma', weapon_id: id }])), /não está em stock/);
});
test('venda exige licença válida, idade, confirmação', () => {
  const x = mk(), id = buyW(x, 'A1'), l = [{ kind: 'arma', weapon_id: id }];
  assert.throws(() => x.s.record(sale(x, l, { confirmed: false })), /Confirme/);
  const set = o => x.s.saveParty({ ...x.s.getParty(x.c), ...o });
  set({ licences: [{ type: 'C', number: '1', valid_until: R.addDays(D, -1) }] }); assert.match(errs(x, sale(x, l)), /caducou/);
  set({ licences: [{ type: 'D', number: '1', valid_until: D }] }); assert.match(errs(x, sale(x, l)), /não tem licença/);
  set({ licences: [{ type: 'B', number: '1', valid_until: D }], birth: '2015-01-01' }); assert.match(errs(x, sale(x, l)), /menor/);
  set({ birth: '1980-01-01', licences: [{ type: 'Colecionador', number: '1', valid_until: D }] });
  assert.throws(() => x.s.record(sale(x, l)), /justificação/); x.s.record(sale(x, l, { override: 'visto' }));
});
test('classe B exige autorização; B1 limita armas', () => {
  const x = mk(), id = buyW(x, 'P1', { class: 'B1', calibre: '6,35' });
  x.s.saveParty({ ...x.s.getParty(x.c), licences: [{ type: 'B1', number: '1', valid_until: D }] });
  assert.match(errs(x, sale(x, [{ kind: 'arma', weapon_id: id }])), /autorização de compra/);
  assert.match(x.s.validate(sale(x, [{ kind: 'arma', weapon_id: id, auth: '1' }], { declared_weapons_b: 2 })).warnings.join(), /limite geral da licença é 2/);
});
test('limites de munições', () => {
  const x = mk(); buyA(x, 5000);
  assert.match(errs(x, sellA(x, 100, {}, { weapon_livrete: '' })), /livrete/);
  assert.equal(errs(x, sellA(x, 1000)), ''); assert.match(errs(x, sellA(x, 1001)), /limite é 1000/);
  assert.match(errs(x, sellA(x, 500, {}, { declared: 501 })), /limite/);
  const l = { kind: 'municao', ammo_id: x.a, qty: 600, weapon_livrete: 'x' }; assert.match(errs(x, sale(x, [l, l])), /limite/);
  assert.equal(errs(x, sellA(x, 1001, { special_auth: 'PSP1' })), '');
  x.s.record(sellA(x, 600)); assert.match(x.s.validate(sellA(x, 500)).warnings.join(), /30 dias/);
});
test('stock de munições nunca negativo, incluindo datas passadas', () => {
  const x = mk(); buyA(x, 100);
  assert.match(errs(x, sellA(x, 101)), /insuficiente/); assert.match(errs(x, sellA(x, 1, { date: R.addDays(D, -1) })), /insuficiente/);
  for (const q of [0, -5, 1.5, 'x']) assert.match(errs(x, sellA(x, q)), /inteiro/);
  x.s.record(sellA(x, 60)); const m = x.s.register()[0];
  assert.throws(() => x.s.voidMovement({ id: m.id, reason: 'e' }), /já saiu/);
  x.s.voidMovement({ id: x.s.register()[1].id, reason: 'e' }); x.s.voidMovement({ id: m.id, reason: 'e' }); assert.equal(x.s.listAmmo()[0].stock, 0);
});
test('registo inalterável', () => {
  const x = mk(); buyA(x, 5);
  for (const q of ['DELETE FROM movements', 'UPDATE movements SET qty=9', "UPDATE movements SET qty=9,void_at='x'", 'DELETE FROM docs', "UPDATE docs SET date='2000-01-01'"]) assert.throws(() => x.s.db.exec(q), /registo/i);
  x.s.voidMovement({ id: 1, reason: 'e' }); assert.throws(() => x.s.db.exec('UPDATE movements SET void_at=NULL'), /alterado/);
});
test('arma duplicada, recompra e anulação repõem estado', () => {
  const x = mk(), id = buyW(x, 'A 1'); assert.throws(() => buyW(x, 'a1'), e => /já está/.test(e.issues.join()));
  x.s.record(sale(x, [{ kind: 'arma', weapon_id: id }]));
  x.s.record({ act: 'COMPRA', date: D, party_id: x.c, lines: [W('A1', { livrete: 'LV9' })] });
  assert.equal(x.s.listWeapons().length, 1); assert.equal(x.s.getWeapon(id).history.length, 3);
  assert.throws(() => x.s.voidMovement({ id: 1, reason: 'e' }), /posteriores/);
  x.s.voidMovement({ id: 3, reason: 'e' }); assert.equal(x.s.getWeapon(id).status, 'saiu'); assert.equal(x.s.getWeapon(id).livrete, null);
});
test('oficina, guarda e desativação', () => {
  const x = mk(); assert.match(errs(x, { act: 'REP_ENT', date: D, party_id: x.c, lines: [W('R1')] }), /livrete/);
  x.s.record({ act: 'REP_ENT', date: D, party_id: x.c, lines: [W('R1', { livrete: '1' })] });
  const id = x.s.listWeapons()[0].id; assert.match(errs(x, sale(x, [{ kind: 'arma', weapon_id: id }])), /stock/);
  assert.equal(x.s.stockAt(D).weapons[0].where, 'Oficina (de cliente)');
  x.s.record({ act: 'REP_SAI', date: D, party_id: x.c, lines: [{ kind: 'arma', weapon_id: id }] }); assert.equal(x.s.stockAt(D).weapons.length, 0);
  const d = buyW(x, 'D1'); x.s.record({ act: 'DESATIVACAO', date: D, notes: 'm', lines: [{ kind: 'arma', weapon_id: d }] });
  assert.equal(x.s.getWeapon(d).class, 'G'); x.s.voidMovement({ id: x.s.register().at(-1).id, reason: 'e' }); assert.equal(x.s.getWeapon(d).class, 'C');
});
test('stock numa data e falha a meio não grava nada', () => {
  const x = mk(), y = R.addDays(D, -10); buyA(x, 100, y); x.s.record(sellA(x, 30));
  assert.equal(x.s.stockAt(R.addDays(D, -1)).ammo[0].qty, 100); assert.equal(x.s.stockAt(D).ammo[0].qty, 70); assert.equal(x.s.stockAt(R.addDays(y, -1)).ammo.length, 0);
  const n = x.s.register().length; assert.throws(() => x.s.record({ act: 'COMPRA', date: D, party_id: x.arm, lines: [W('Z'), W('')] })); assert.equal(x.s.register().length, n); assert.equal(x.s.listWeapons().length, 0);
});
test('NIF, datas e fichas duplicadas', () => {
  assert.ok(R.validNif('501964843')); assert.ok(!R.validNif('501964844')); assert.ok(!R.validDate('2025-02-30'));
  const x = mk(); assert.throws(() => x.s.saveParty({ kind: 'particular', name: 'Z', doc_no: '111' }), /mesmo/);
});
test('importação CSV e Excel', async () => {
  const x = mk(), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-')), f = path.join(dir, 'a.csv');
  fs.writeFileSync(f, Buffer.from('Classe;Marca;Modelo;Calibre;N.º de série;Preço\nC;Säuer;202;.308;S1;1.250,50\nD;Beretta;A400;12;;1\nC;Säuer;202;.308;S1;1\n', 'latin1'));
  const t = await I.readTable(f), p = { kind: 'armas', rows: t.rows, map: I.autoMap('armas', t.headers), date: D };
  assert.equal(I.run(x.s, p, false).ok, 1); assert.equal(x.s.listWeapons().length, 0);
  const r = I.run(x.s, p, true); assert.equal(r.errors.length, 2); assert.equal(x.s.listWeapons()[0].price, 125050); assert.equal(x.s.listWeapons()[0].make, 'Säuer');
  const g = path.join(dir, 'm.xlsx'), wb = new (require('exceljs').Workbook)(), ws = wb.addWorksheet('S');
  ws.addRows([['Classe', 'Marca', 'Calibre', 'Quantidade'], ['Classe D', 'Melior', '12', 500], ['D', 'Melior', '20', 'x']]); await wb.xlsx.writeFile(g);
  const u = await I.readTable(g), q = { kind: 'municoes', rows: u.rows, map: I.autoMap('municoes', u.headers), date: D };
  assert.deepEqual([I.run(x.s, q, true).ok, I.run(x.s, q, true).ok], [1, 0]); assert.equal(x.s.listAmmo().find(a => a.make === 'Melior').stock, 500);
  const c = I.run(x.s, { kind: 'clientes', rows: [['Rui', 'D', '77', '01/02/2030', '3/4/1970']], map: { name: 0, lic_type: 1, lic_no: 2, lic_valid: 3, birth: 4 }, date: D }, true);
  assert.equal(c.ok, 1); assert.equal(x.s.listParties({ search: 'rui' })[0].licences[0].valid_until, '2030-02-01');
  assert.ok((await P.registerXlsx(x.s.register())).byteLength > 1000); fs.rmSync(dir, { recursive: true });
});
test('relatórios escapam HTML e separam por classe', () => {
  const x = mk(); buyW(x, 'A1', { model: '<script>' }); buyA(x, 10);
  const h = P.registerHtml(x.s.getShop(), {}, x.s.register()); assert.ok(!h.includes('<script>')); assert.match(h, /Armas – Classe C[\s\S]*Munições – Classe C/);
});
test('ficheiros de exemplo: todas as folhas, linhas reais, repetição segura', async () => {
  let s = new Service(open(':memory:')); const dir = path.join(__dirname, '../exemplos/');
  const imp = async (f, kind, commit = true) => { const t = await I.readTable(dir + f, kind); return I.run(s, { ...t, kind, map: I.autoMap(kind, t.headers), date: D }, commit); };
  const n = { clientes: 4, armas: 6, municoes: 4 };
  for (const k in n) { assert.deepEqual([(await imp('Exemplo-Loja.xlsx', k, false)).ok, (await imp('Exemplo-Loja.xlsx', k)).ok], [n[k], n[k]], k); const r = await imp('Exemplo-Loja.xlsx', k); assert.equal(r.ok, 0, k + ' repetido'); assert.equal(r.errors.length, n[k]); }
  const um = s.listParties({ search: 'Um' })[0]; assert.deepEqual(um.licences.map(l => l.type).sort(), ['C', 'D']); assert.equal(um.birth, '1968-03-14'); assert.equal(um.doc_no, '00000001');
  const w = q => s.listWeapons().find(x => x.serial === q); assert.deepEqual([w('A000123').price, w('700123').price, w('C9001').calibre, w('00077').calibre], [125050, 189000, '6.35', '6.5']);
  assert.deepEqual(s.listAmmo().map(a => [a.calibre, a.model, a.stock, a.price]).sort(), [['.308 Win', 'SP 150gr', 800, 180], ['12', 'Bala', 1250, 115], ['12', 'Chumbo 7', 5000, 43], ['6.35', 'FMJ', 300, 63]]);
  s = new Service(open(':memory:'));
  const E = async k => { const r = await imp('Exemplo-Com-Erros.xlsx', k, false); return [r.ok, r.errors.map(e => e.line)]; };
  assert.deepEqual(await E('clientes'), [1, [2, 3, 4, 5, 7]]); assert.deepEqual(await E('armas'), [2, [5, 7, 8, 9, 10]]); assert.deepEqual(await E('municoes'), [1, [2, 3, 4, 5, 7]]);
});
test('exportação completa: tudo no Excel, sem segredos, e reimportável', async () => {
  const X = require('../src/core/export'), x = mk(), ana = { ...x.s.getParty(x.c) };
  x.s.setSetting('password', 'SEGREDO'); x.s.setSetting('recovery', 'SEGREDO');
  x.s.saveParty({ ...ana, notes: '=1+1\u0001', nif: '501964843', licences: [...ana.licences, { type: 'Tiro desportivo', number: '007', valid_until: '2030-02-01' }] });
  x.s.saveParty({ kind: 'particular', name: 'Sem Licença', doc_no: '00012' }); x.s.saveParty({ kind: 'particular', name: 'Inativo', doc_no: '13', active: 0 });
  const sold = buyW(x, '0001'); buyW(x, '0002', { calibre: '6.5', sale_price: 125050 }); buyA(x, 900); x.s.record(sellA(x, 250, { invoice: 'FT 1' }));
  const r = x.s.record(sale(x, [{ kind: 'arma', weapon_id: sold }])); x.s.record({ act: 'REP_ENT', date: D, party_id: x.c, lines: [W('OF1', { livrete: '1' })] }); x.s.voidMovement({ id: x.s.register().at(-1).id, reason: 'erro meu' });
  x.s.pspDone({ id: r.doc_id, date: D, ref: 'REF9' });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-')), f = path.join(dir, 'd.xlsx'), dump = () => JSON.stringify(['parties', 'licences', 'weapons', 'ammo', 'docs', 'movements', 'settings'].map(t => x.s.all('SELECT * FROM ' + t)));
  const a = dump(); fs.writeFileSync(f, (await X.exportAll(x.s)).data); assert.equal(dump(), a, 'exportar não altera dados');
  const wb = new (require('exceljs').Workbook)(); await wb.xlsx.readFile(f); let all = ''; wb.eachSheet(w => w.eachRow(q => { all += JSON.stringify(q.values); }));
  for (const t of ['Forn', 'Inativo', 'FT 1', 'erro meu', 'REF9', 'OF1', '0001']) assert.ok(all.includes(t), t);
  assert.ok(!all.includes('SEGREDO')); assert.equal(wb.getWorksheet('Registo diário').rowCount - 1, x.s.register({ voided: true }).length);
  assert.equal(wb.getWorksheet('Clientes').getCell('L2').value, '=1+1'); // texto, nunca fórmula
  const s = new Service(open(':memory:'));
  for (const kind of ['clientes', 'armas', 'municoes']) { const t = await I.readTable(f, kind); assert.equal(t.sheet, { clientes: 'Clientes', armas: 'Armas', municoes: 'Munições' }[kind]); assert.equal(Object.keys(I.autoMap(kind, t.headers)).length, Object.keys(I.FIELDS[kind]).length); assert.deepEqual(I.run(s, { ...t, kind, map: I.autoMap(kind, t.headers), date: D }, true).errors, []); }
  const P1 = v => v.listParties({ all: true }).filter(p => p.kind === 'particular').map(p => [p.name, p.nif, p.doc_no, p.birth, p.address, p.licences.map(l => [l.type, l.number, l.valid_until])]);
  assert.deepEqual(P1(s), P1(x.s)); const W1 = v => v.listWeapons({ status: 'stock' }).map(w => [w.class, w.make, w.model, w.calibre, w.serial, w.price]); assert.deepEqual(W1(s), W1(x.s));
  const A1 = v => v.listAmmo().map(q => [q.class, q.make, q.model, q.calibre, q.stock, q.price]); assert.deepEqual(A1(s), A1(x.s)); fs.rmSync(dir, { recursive: true });
});
test('exportação de app vazia e de muitos registos', async () => {
  const X = require('../src/core/export'); assert.ok((await X.exportAll(new Service(open(':memory:')))).data.length > 3000);
  const x = mk(); x.s.tx(() => { for (let i = 0; i < 20000; i++) x.s.record({ act: 'COMPRA', date: D, party_id: x.arm, lines: [{ kind: 'municao', ammo_id: x.a, qty: 1 }] }); });
  const t = Date.now(); await X.exportAll(x.s); console.log('20 000 registos em', Date.now() - t, 'ms');
});
