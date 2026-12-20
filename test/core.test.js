const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { open } = require('../src/core/db'), { Service } = require('../src/core/service'), R = require('../src/core/rules'), I = require('../src/core/importer'), P = require('../src/core/reports');
const D = R.today();
function mk() {
  const s = new Service(open(':memory:'));
  s.saveProfile({ name: 'Loja', alvara: '1', auth_classes: ['B', 'B1'] });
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
  const h = P.registerHtml(x.s.getShop(), {}, x.s.register()); assert.ok(!h.includes('<script>')); assert.match(h, /Registo de entradas – Classe C[\s\S]*Munições – Classe C/);
});
test('ficheiros de exemplo: todas as folhas, linhas reais, repetição segura', async () => {
  let s = new Service(open(':memory:')); s.saveProfile({ name: 'L' }); const dir = path.join(__dirname, '../exemplos/');
  const imp = async (f, kind, commit = true) => { const t = await I.readTable(dir + f, kind); return I.run(s, { ...t, kind, map: I.autoMap(kind, t.headers), date: D }, commit); };
  const n = { clientes: 4, armas: 6, municoes: 4 };
  for (const k in n) { assert.deepEqual([(await imp('Exemplo-Loja.xlsx', k, false)).ok, (await imp('Exemplo-Loja.xlsx', k)).ok], [n[k], n[k]], k); const r = await imp('Exemplo-Loja.xlsx', k); assert.equal(r.ok, 0, k + ' repetido'); assert.equal(r.errors.length, n[k]); }
  assert.deepEqual(s.listParties().map(p => p.ext_id), ['1002', null, 'C0001']); assert.equal(s.listParties({ search: 'c0001' })[0].name, 'Cliente Exemplo Um');
  const um = s.listParties({ search: 'Um' })[0]; assert.deepEqual(um.licences.map(l => l.type).sort(), ['C', 'D']); assert.equal(um.birth, '1968-03-14'); assert.deepEqual([um.hunter_no, um.hunter_valid], ['CC-0001', '2027-09-30']); assert.equal(um.doc_no, '00000001');
  const w = q => s.listWeapons().find(x => x.serial === q); assert.deepEqual([w('A000123').price, w('700123').price, w('C9001').calibre, w('00077').calibre], [125050, 189000, '6.35', '6.5']);
  assert.deepEqual(s.listAmmo().map(a => [a.calibre, a.model, a.stock, a.price]).sort(), [['.308 Win', 'SP 150gr', 800, 180], ['12', 'Bala', 1250, 115], ['12', 'Chumbo 7', 5000, 43], ['6.35', 'FMJ', 300, 63]]);
  s = new Service(open(':memory:')); s.saveProfile({ name: 'L' });
  const E = async k => { const r = await imp('Exemplo-Com-Erros.xlsx', k, false); return [r.ok, r.errors.map(e => e.line)]; };
  assert.deepEqual(await E('clientes'), [1, [2, 3, 4, 5, 7, 8]]); assert.deepEqual(await E('armas'), [2, [5, 7, 8, 9, 10]]); assert.deepEqual(await E('municoes'), [1, [2, 3, 4, 5, 7]]);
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
  assert.equal(wb.getWorksheet('Clientes').getCell('O2').value, '=1+1'); // texto, nunca fórmula
  const s = new Service(open(':memory:')); s.saveProfile({ name: 'Nova' });
  for (const kind of ['clientes', 'armas', 'municoes']) { const t = await I.readTable(f, kind); assert.equal(t.sheet, { clientes: 'Clientes', armas: 'Armas', municoes: 'Munições' }[kind]); assert.equal(Object.keys(I.autoMap(kind, t.headers)).length, Object.keys(I.FIELDS[kind]).length); assert.deepEqual(I.run(s, { ...t, kind, map: I.autoMap(kind, t.headers), date: D }, true).errors, []); }
  const P1 = v => v.listParties({ all: true }).filter(p => p.kind === 'particular').map(p => [p.name, p.nif, p.doc_no, p.birth, p.address, p.licences.map(l => [l.type, l.number, l.valid_until])]);
  assert.deepEqual(P1(s), P1(x.s)); const W1 = v => v.listWeapons({ status: 'stock' }).map(w => [w.class, w.make, w.model, w.calibre, w.serial, w.price]); assert.deepEqual(W1(s), W1(x.s));
  const A1 = v => v.listAmmo().map(q => [q.class, q.make, q.model, q.calibre, q.stock, q.price]); assert.deepEqual(A1(s), A1(x.s)); fs.rmSync(dir, { recursive: true });
});
test('exportação de app vazia e de muitos registos', async () => {
  const X = require('../src/core/export'); const vazio = new Service(open(':memory:')); vazio.saveProfile({ name: 'V' }); assert.ok((await X.exportAll(vazio)).data.length > 3000);
  const x = mk(); x.s.tx(() => { for (let i = 0; i < 20000; i++) x.s.record({ act: 'COMPRA', date: D, party_id: x.arm, lines: [{ kind: 'municao', ammo_id: x.a, qty: 1 }] }); });
  const t = Date.now(); await X.exportAll(x.s); console.log('20 000 registos em', Date.now() - t, 'ms');
});

test('perfis: dados separados por alvará, clientes partilhados', () => {
  const x = mk(), p1 = x.s.pid, id1 = buyW(x, 'P1-A'); buyA(x, 100);
  assert.throws(() => x.s.saveProfile({ name: 'Loja', alvara: '1', profile: 'Outro' }), /esse n.º de alvará/); assert.throws(() => x.s.saveProfile({ name: 'Loja', alvara: '3', profile: 'alvará 1' }), /esse nome/);
  const p2 = x.s.saveProfile({ name: 'Loja', alvara: '2', profile: 'Armazém' }); assert.equal(x.s.pid, p1, 'criar não muda o perfil ativo');
  x.s.useProfile(p2);
  assert.equal(x.s.getShop().alvara, '2'); assert.deepEqual(x.s.listProfiles().map(q => [q.profile, q.name, q.current]), [['Alvará 1', 'Loja', false], ['Armazém', 'Loja', true]]); assert.deepEqual([x.s.listWeapons().length, x.s.listAmmo().length, x.s.register().length, x.s.pspList().length], [0, 0, 0, 0]);
  assert.equal(x.s.listParties().length, 2, 'clientes partilhados');
  // ids de outro alvará são recusados
  assert.throws(() => x.s.getWeapon(id1), /não encontrada/); assert.match(errs(x, sale(x, [{ kind: 'arma', weapon_id: id1 }])), /não encontrada/);
  assert.match(errs(x, sellA(x, 1)), /Escolha a munição/); assert.throws(() => x.s.voidMovement({ id: 1, reason: 'x' }), /não encontrado/); assert.throws(() => x.s.getDoc(1), /não encontrado/);
  // a mesma arma (marca + série) pode existir nos dois alvarás, ex.: transferência entre eles
  const a2 = x.s.saveAmmo({ class: 'C', make: 'Norma', calibre: '.308 Win' }); assert.notEqual(a2, x.a);
  x.s.record({ act: 'COMPRA', date: D, party_id: x.arm, lines: [W('P1-A'), { kind: 'municao', ammo_id: a2, qty: 700 }] });
  x.s.record(sale(x, [{ kind: 'municao', ammo_id: a2, qty: 600, weapon_livrete: 'LV' }]));
  assert.deepEqual([x.s.listWeapons().length, x.s.listAmmo()[0].stock, x.s.stockAt(D).weapons.length], [1, 100, 1]);
  // limites do cliente contam as compras nos dois alvarás
  x.s.useProfile(p1); assert.match(x.s.validate(sellA(x, 500)).warnings.join(), /todos os alvarás/); assert.equal(x.s.validate(sellA(x, 300)).warnings.length, 0);
  assert.deepEqual([x.s.listAmmo()[0].stock, x.s.listWeapons().length, x.s.register().length], [100, 1, 2]);
  assert.deepEqual(x.s.getParty(x.c).history.map(m => m.profile), ['Armazém']);
  // escolha guardada entre arranques
  x.s.useProfile(p2); assert.equal(new Service(x.s.db).pid, p2);
  assert.throws(() => x.s.db.exec('UPDATE movements SET profile_id=1'), /alterado/); assert.throws(() => x.s.db.exec('UPDATE docs SET profile_id=1'), /alterado/);
});
test('migração da versão 1: tudo passa para o primeiro alvará', () => {
  const fs2 = require('node:fs'), { DatabaseSync } = require('node:sqlite'), dir = fs2.mkdtempSync(path.join(os.tmpdir(), 'arm-')), f = path.join(dir, 'v1.sqlite');
  // base de dados criada com o esquema da 1.1.0
  const old = require('./fixtures/db-v1.js'); const d = old.open(f); const s1 = new old.Service(d); s1.saveShop({ name: 'Antiga', alvara: '77', auth_classes: ['B'] });
  const c = s1.saveParty({ kind: 'armeiro', name: 'F', alvara: '9', alvara_type: '2', alvara_valid: '2099-01-01' }); const a = s1.saveAmmo({ class: 'D', make: 'M', calibre: '12' });
  s1.record({ act: 'COMPRA', date: D, party_id: c, lines: [W('V1', { type: 'carabina' }), W('V2', { type: 'Caçadeira' }), { kind: 'municao', ammo_id: a, qty: 50 }] }); s1.setSetting('password', 'x'); d.close();
  const s = new Service(open(f));
  assert.equal(s.db.prepare('PRAGMA user_version').get().user_version, 8);
  assert.deepEqual(s.register().map(m => m.seq), [null, null, null], 'registos antigos ficam sem número');
  assert.deepEqual(s.listWeapons().map(w => [w.serial, w.category, w.type]), [['V1', 'Armas de fogo', 'Carabina'], ['V2', null, 'Caçadeira']], 'tipos antigos: os da lista ganham o Tipo');
  assert.deepEqual([s.listProfiles().length, s.getShop().name, s.getShop().profile, s.getShop().auth_classes.join()], [1, 'Antiga', 'Alvará 77', 'B']);
  assert.deepEqual([s.listWeapons().length, s.listAmmo()[0].stock, s.register().length, s.setting('shop'), s.setting('password')], [2, 50, 3, null, 'x']);
  assert.throws(() => s.db.exec('DELETE FROM movements'), /apagado/); assert.throws(() => s.db.exec('UPDATE movements SET profile_id=9'), /alterado/);
  s.db.close(); const again = new Service(open(f)); assert.equal(again.listProfiles().length, 1, 'abrir de novo não migra outra vez'); again.db.close(); fs2.rmSync(dir, { recursive: true });
});

test('numeração: séries por livro e classe, por alvará, sem repetições', () => {
  const x = mk(), D1 = { class: 'D', calibre: '12' };
  x.s.saveSeries([{ book: 'ENT', class: 'D', next: 8651 }, { book: 'SAI', class: 'D', next: 11953 }]);
  assert.throws(() => x.s.saveSeries([{ book: 'ENT', class: 'D', next: 0 }]), /maior que zero/);
  const r = x.s.record({ act: 'COMPRA', date: D, party_id: x.arm, lines: [W('D1', D1), W('D2', D1), W('C1'), { kind: 'municao', ammo_id: x.a, qty: 50 }] });
  assert.deepEqual(r.numbers.map(n => [n.book, n.class, n.seq]), [['ENT', 'D', 8651], ['ENT', 'D', 8652], ['ENT', 'C', 1]]);
  const w = q => x.s.listWeapons({ status: '' }).find(v => v.serial === q);
  assert.equal(w('D2').num, 'Entrada 8652');
  assert.throws(() => x.s.saveSeries([{ book: 'ENT', class: 'D', next: 8652 }]), /maior que 8652/);
  x.s.saveParty({ ...x.s.getParty(x.c), licences: [{ type: 'D', number: 'L', valid_until: R.addDays(D, 9) }] });
  const v = x.s.record(sale(x, [{ kind: 'arma', weapon_id: w('D2').id }]));
  assert.deepEqual(v.numbers.map(n => [n.book, n.seq, n.ref_seq]), [['SAI', 11953, 8652]]);
  // anulado: o número fica gasto
  x.s.voidMovement({ id: x.s.register().find(m => m.seq === 11953).id, reason: 'erro' });
  const v2 = x.s.record(sale(x, [{ kind: 'arma', weapon_id: w('D2').id }])); assert.equal(v2.numbers[0].seq, 11954);
  // a arma volta a entrar: novo número de entrada
  x.s.record({ act: 'COMPRA', date: D, party_id: x.c, lines: [W('D2', { ...D1, livrete: 'LV' })] }); assert.equal(w('D2').num, 'Entrada 8653');
  // reparação e guarda: séries próprias
  x.s.record({ act: 'REP_ENT', date: D, party_id: x.c, lines: [W('R1', { ...D1, livrete: 'L1' })] });
  x.s.record({ act: 'GUARDA_ENT', date: D, party_id: x.c, notes: 'férias', lines: [W('G1', { ...D1, livrete: 'L2' })] });
  const o = x.s.record({ act: 'REP_SAI', date: D, party_id: x.c, lines: [{ kind: 'arma', weapon_id: w('R1').id }] });
  assert.deepEqual([w('G1').num, o.numbers[0].book, o.numbers[0].seq, o.numbers[0].ref_seq], ['Guarda – entrada 1', 'REP_SAI', 1, 1]);
  // desativação não recebe número; munições também não
  x.s.record({ act: 'DESATIVACAO', date: D, notes: 'm', lines: [{ kind: 'arma', weapon_id: w('C1').id }] });
  assert.equal(x.s.register().at(-1).seq, null); assert.ok(x.s.register().filter(m => m.ammo_id).every(m => m.seq === null));
  // outro alvará começa em 1
  const p2 = x.s.saveProfile({ name: 'L', alvara: '2' }); x.s.useProfile(p2);
  assert.equal(x.s.record({ act: 'COMPRA', date: D, party_id: x.arm, lines: [W('D9', D1)] }).numbers[0].seq, 1);
  assert.equal(x.s.listSeries().find(b => b.book === 'ENT').classes.find(c => c.class === 'D').next, 2);
  // protegido: não se altera nem duplica
  const db = x.s.db; assert.throws(() => db.exec('UPDATE movements SET seq=99 WHERE seq IS NOT NULL'), /alterado/);
  assert.throws(() => db.exec(`INSERT INTO movements(profile_id,doc_id,date,act,weapon_id,item,qty,delta,created,book,sclass,seq) SELECT profile_id,doc_id,date,act,weapon_id,item,qty,delta,created,book,sclass,seq FROM movements WHERE seq IS NOT NULL LIMIT 1`), /UNIQUE/);
});
test('migração da versão 2 (perfis) para a 3 (numeração)', () => {
  const { DatabaseSync } = require('node:sqlite'), { migrate2 } = require('../src/core/db'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-')), f = path.join(dir, 'v2.sqlite');
  const old = require('./fixtures/db-v1.js'), d = old.open(f), s1 = new old.Service(d); s1.saveShop({ name: 'A', alvara: '5' });
  const c = s1.saveParty({ kind: 'armeiro', name: 'F', alvara: '9', alvara_type: '2', alvara_valid: '2099-01-01' }); s1.record({ act: 'COMPRA', date: D, party_id: c, lines: [W('Z1')] }); d.close();
  const raw = new DatabaseSync(f); raw.exec('BEGIN'); migrate2(raw); raw.exec('PRAGMA user_version=2; COMMIT'); raw.close();
  const s = new Service(open(f)); assert.equal(s.db.prepare('PRAGMA user_version').get().user_version, 8);
  assert.equal(s.listWeapons()[0].num, ''); s.saveSeries([{ book: 'SAI', class: 'C', next: 40 }]);
  assert.deepEqual(s.record({ act: 'ACERTO_MENOS', date: D, notes: 'perda', lines: [{ kind: 'arma', weapon_id: s.listWeapons()[0].id }] }).numbers.map(n => [n.seq, n.ref_seq]), [[40, null]]);
  s.db.close(); fs.rmSync(dir, { recursive: true });
});

test('ID do cliente (faturação): opcional, único, pesquisável, guardado no registo', async () => {
  const x = mk(), ana = x.s.getParty(x.c);
  x.s.saveParty({ ...ana, ext_id: ' 4521 ' }); assert.equal(x.s.getParty(x.c).ext_id, '4521');
  assert.throws(() => x.s.saveParty({ kind: 'empresa', name: 'Outra', ext_id: '4521' }), /mesmo ID/);
  x.s.saveParty({ ...x.s.getParty(x.arm), ext_id: 'F-9' }); assert.throws(() => x.s.saveParty({ kind: 'particular', name: 'Z', ext_id: 'f-9' }), /mesmo ID/);
  x.s.saveParty({ kind: 'particular', name: 'Sem ID' }); x.s.saveParty({ kind: 'particular', name: 'Sem ID 2' }); // vários sem ID
  assert.deepEqual(x.s.listParties({ search: '4521' }).map(p => p.name), ['Ana Caça']);
  const id = buyW(x, 'X1'); x.s.record(sale(x, [{ kind: 'arma', weapon_id: id }]));
  x.s.saveParty({ ...x.s.getParty(x.c), ext_id: '9999' }); assert.equal(x.s.register().at(-1).party.ext_id, '4521', 'o registo guarda o ID da altura');
  x.s.saveParty({ ...x.s.getParty(x.c), ext_id: '' }); assert.equal(x.s.getParty(x.c).ext_id, null);
  assert.throws(() => x.s.db.exec(`INSERT INTO parties(kind,name,ext_id) VALUES('particular','a','F-9')`), /UNIQUE/);
  const X = require('../src/core/export'); const sh = Object.fromEntries(X.build(x.s).map(([n, h, r]) => [n, [h, r]]));
  assert.equal(sh['Fornecedores e empresas'][1][0][1], 'F-9'); assert.ok(sh['Registo diário'][1].some(r => r.includes('4521')));
});

test('preço de venda: não se indica na compra, regista-se na venda', () => {
  const x = mk(); x.s.saveParty({ ...x.s.getParty(x.c), licences: [{ type: 'C', number: 'L', valid_until: R.addDays(D, 9) }] });
  const id = buyW(x, 'PV1'); assert.equal(x.s.getWeapon(id).price, null);
  x.s.saveWeapon({ id, price: 90000 }); x.s.record(sale(x, [{ kind: 'arma', weapon_id: id, price: 95000 }]));
  assert.equal(x.s.register().at(-1).price, 95000, 'o registo guarda o preço da venda');
  x.s.record({ act: 'COMPRA', date: D, party_id: x.c, lines: [W('PV1', { livrete: 'LV' })] }); assert.equal(x.s.getWeapon(id).price, 90000, 'nova entrada sem preço não apaga o previsto');
  x.s.saveAmmo({ id: x.a, class: 'C', make: 'Norma', calibre: '.308 Win', price: 43 }); buyA(x, 100);
  x.s.record(sellA(x, 10, {}, { price: 500 })); assert.equal(x.s.register().at(-1).price, 500);
});

test('carta de caçador: n.º e validade na ficha, importação e exportação', async () => {
  const x = mk(), ana = x.s.getParty(x.c);
  x.s.saveParty({ ...ana, hunter_no: 'CC-123', hunter_valid: '2028-05-31' }); assert.deepEqual([x.s.getParty(x.c).hunter_no, x.s.getParty(x.c).hunter_valid], ['CC-123', '2028-05-31']);
  assert.throws(() => x.s.saveParty({ ...ana, hunter_no: '', hunter_valid: '2028-01-01' }), /n.º da carta/);
  assert.throws(() => x.s.saveParty({ ...ana, hunter_valid: '2028-02-30' }), /Validade da carta de caçador: data inválida/);
  assert.throws(() => x.s.saveParty({ kind: 'particular', name: 'Z', hunter_no: 'cc-123' }), /mesmo n.º de carta/);
  assert.equal(x.s.listParties({ search: 'cc-123' })[0].name, 'Ana Caça');
  const X = require('../src/core/export'), cl = X.build(x.s).find(q => q[0] === 'Clientes'), h = cl[1], r = cl[2].find(q => q[1] === 'Ana Caça');
  assert.equal(r[h.indexOf('N.º da carta de caçador')], 'CC-123'); assert.equal(r[h.indexOf('Validade da carta de caçador')].toISOString().slice(0, 10), '2028-05-31');
  const s = new Service(open(':memory:')); s.saveProfile({ name: 'L' });
  const rows = [['Rui', '', 'C', 'L1', '01/01/2030', '', ''], ['Rui', 'CC-9', 'D', 'L2', '01/01/2030', 'CC-9', '15/06/2029']], map = { name: 0, ext_id: 1, lic_type: 2, lic_no: 3, lic_valid: 4, hunter_no: 5, hunter_valid: 6 };
  rows[0][1] = 'R1'; rows[1][1] = 'R1';
  assert.equal(I.run(s, { kind: 'clientes', rows, map, date: D }, true).ok, 2);
  const rui = s.listParties()[0]; assert.deepEqual([rui.hunter_no, rui.hunter_valid, rui.licences.length], ['CC-9', '2029-06-15', 2]);
});

test('alertas de validade: amarelo até 2 meses, vermelho até 1 mês ou caducado', () => {
  const T = '2026-12-20', lv = d => R.expiry(d, T)?.level ?? null;
  assert.deepEqual(['2027-02-21', '2027-02-20', '2027-01-21', '2027-01-20', '2026-12-20', '2026-11-01'].map(lv), [null, 'yellow', 'yellow', 'red', 'red', 'red']);
  assert.deepEqual([R.addMonths('2027-01-31', 1), R.addMonths('2028-01-31', 1), R.addMonths('2026-12-31', 2)], ['2027-02-28', '2028-02-29', '2027-02-28']);
  assert.deepEqual([R.expiry('2026-12-19', T).expired, R.expiry('2026-12-30', T).days], [true, 10]);
  assert.equal(R.expiry('', T), null);
  const x = mk(), d = n => R.addDays(R.today(), n);
  x.s.saveParty({ ...x.s.getParty(x.c), hunter_no: 'CC1', hunter_valid: d(45), licences: [{ type: 'C', number: 'L1', valid_until: d(400) }, { type: 'D', number: 'L2', valid_until: d(10) }] });
  x.s.saveParty({ kind: 'particular', name: 'Tudo em dia', doc_no: '77', hunter_no: 'CC2', hunter_valid: d(400), licences: [{ type: 'D', number: 'L3', valid_until: d(400) }] });
  x.s.saveParty({ kind: 'particular', name: 'Caducou há muito', doc_no: '78', licences: [{ type: 'D', number: 'L4', valid_until: d(-90) }] });
  const ana = x.s.listParties({ search: 'Ana' })[0];
  assert.deepEqual([ana.licences.map(l => l.alert.level), ana.hunter_alert.level, ana.alert], [['red', null], 'yellow', 'red']);
  assert.equal(x.s.listParties({ search: 'Forn' })[0].alvara_alert.level, null);
  assert.deepEqual(x.s.listParties({ alerts: true }).map(p => p.name), ['Ana Caça', 'Caducou há muito']);
  // Início: licença e carta de caçador; caducados há mais de 30 dias saem
  assert.deepEqual(x.s.dashboard().licences.map(l => [l.name, l.doc, l.alert.level]), [['Ana Caça', 'Licença D n.º L2', 'red'], ['Ana Caça', 'Carta de caçador n.º CC1', 'yellow']]);
});

test('registos de movimentos: colunas por livro e classe (pedido 10)', async () => {
  const x = mk(); x.s.saveParty({ ...x.s.getParty(x.c), doc_type: 'Cartão de Cidadão', nif: '123456789', licences: [{ type: 'C', number: 'L1', valid_until: '2030-12-31' }] });
  const id = buyW(x, 'S1', { barrels: '2', type: 'Carabina' }), g = buyW(x, 'G1', { class: 'G', model: 'Alarme', calibre: '9 mm', type: 'Alarme' }), e = buyW(x, 'E1', { class: 'E', capacity: '50 ml', type: 'Aerossol' });
  assert.equal(x.s.getWeapon(id).barrels, 2);
  assert.match(errs(x, { act: 'COMPRA', date: D, party_id: x.arm, lines: [W('S2', { barrels: 'dois' })] }), /n.º de canos tem de ser um número inteiro/);
  x.s.record(sale(x, [{ kind: 'arma', weapon_id: id, auth: 'AUT-1' }, { kind: 'arma', weapon_id: g }, { kind: 'arma', weapon_id: e }], { invoice: 'FT 9', override: 'ok' }));
  const G = P.groups(x.s.register()), by = t => { const q = P.groups(x.s.register()).find(y => y.title === t); return q.rows.map(r => Object.fromEntries(q.cols.map(c => [c[0], String(c[1](r))]))); };
  assert.deepEqual(G.map(y => y.title), ['Registo de entradas – Classe C', 'Registo de entradas – Classe E', 'Registo de entradas – Classe G', 'Registo de saídas – Classe C', 'Registo de saídas – Classe E', 'Registo de saídas – Classe G']);
  assert.deepEqual(by('Registo de entradas – Classe C')[0], { 'Nº DE ENTRADA': '1', DATA: D.split('-').reverse().join('/'), SUBTIPO: 'Carabina', 'Nº DE CANOS': '2', CALIBRE: '.308', 'FABRICANTE/MARCA': 'Tikka', MODELO: 'T3', 'Nº DE SÉRIE': 'S1', 'Nº DO LIVRETE': '', 'NOME DO PROPRIETÁRIO': 'Forn', NIF: '', 'OBSERVAÇÕES': '' });
  const sc = by('Registo de saídas – Classe C')[0];
  assert.deepEqual(Object.keys(sc), ['Nº DE SAÍDA', 'Nº DE ENTRADA', 'DATA', 'SUBTIPO', 'Nº DE CANOS', 'CALIBRE', 'FABRICANTE/MARCA', 'MODELO', 'Nº DE SÉRIE', 'Nº DO LIVRETE', 'NOME DO COMPRADOR', 'NIF', 'Nº LICENÇA/ALVARÁ', 'VALIDADE DA LICENÇA/ALVARÁ', 'OBSERVAÇÕES']);
  assert.deepEqual([sc['Nº DE SAÍDA'], sc['Nº DE ENTRADA'], sc['NOME DO COMPRADOR'], sc.NIF, sc['Nº LICENÇA/ALVARÁ'], sc['VALIDADE DA LICENÇA/ALVARÁ']], ['1', '1', 'Ana Caça', '123456789', 'L1 (C)', '31/12/2030']);
  assert.match(sc['OBSERVAÇÕES'], /Aut. compra AUT-1 \| Fatura FT 9/);
  assert.deepEqual(Object.keys(by('Registo de entradas – Classe G')[0]), ['Nº DE ENTRADA', 'DATA', 'SUBTIPO', 'CALIBRE', 'FABRICANTE/MARCA', 'MODELO', 'Nº DE SÉRIE', 'NOME DO PROPRIETÁRIO', 'OBSERVAÇÕES']);
  const sg = by('Registo de saídas – Classe G')[0];
  assert.deepEqual(Object.keys(sg), ['Nº DE SAÍDA', 'Nº DE ENTRADA', 'DATA', 'SUBTIPO', 'CALIBRE', 'FABRICANTE/MARCA', 'MODELO', 'Nº DE SÉRIE', 'NOME DO COMPRADOR', 'TIPO DE IDENTIFICAÇÃO', 'Nº DE IDENTIFICAÇÃO', 'OBSERVAÇÕES']);
  assert.deepEqual([sg['TIPO DE IDENTIFICAÇÃO'], sg['Nº DE IDENTIFICAÇÃO']], ['Cartão de Cidadão', '111']);
  assert.deepEqual(Object.keys(by('Registo de entradas – Classe E')[0]), ['Nº DE ENTRADA', 'DATA', 'SUBTIPO', 'CAPACIDADE', 'FABRICANTE/MARCA', 'NOME DO PROPRIETÁRIO', 'OBSERVAÇÕES']);
  const se = by('Registo de saídas – Classe E')[0];
  assert.deepEqual(Object.keys(se), ['Nº DE SAÍDA', 'Nº DE ENTRADA', 'DATA', 'SUBTIPO', 'CAPACIDADE', 'FABRICANTE/MARCA', 'NOME DO COMPRADOR', 'Nº DA LICENÇA', 'VALIDADE DA LICENÇA', 'OBSERVAÇÕES']);
  assert.deepEqual([se.CAPACIDADE, se['Nº DA LICENÇA']], ['50 ml', 'L1 (C)']);
  // ordenado pelo n.º; venda a armeiro mostra o alvará; nova entrada sem canos não apaga
  x.s.record({ act: 'COMPRA', date: D, party_id: x.c, lines: [W('S1', { livrete: 'LV9' })] }); assert.equal(x.s.getWeapon(id).barrels, 2);
  x.s.record({ act: 'VENDA', date: D, party_id: x.arm, lines: [{ kind: 'arma', weapon_id: id }], override: 'ok' });
  const sai = by('Registo de saídas – Classe C'); assert.deepEqual(sai.map(r => [r['Nº DE SAÍDA'], r['Nº DE ENTRADA'], r['Nº DE CANOS'], r['Nº LICENÇA/ALVARÁ']]), [['1', '1', '2', 'L1 (C)'], ['2', '2', '2', '9 (alvará)']]);
  const ExcelJS = require('exceljs'), wb = new ExcelJS.Workbook(); await wb.xlsx.load(await P.registerXlsx(x.s.register()));
  assert.deepEqual(wb.worksheets.map(w => w.name), ['Entradas C', 'Entradas E', 'Entradas G', 'Saídas C', 'Saídas E', 'Saídas G']);
  assert.equal(wb.getWorksheet('Saídas C').getCell('M3').value, '9 (alvará)');
});

test('anexos: guardados na base de dados, por arma e por alvará (pedido 12)', async () => {
  const x = mk(), id = buyW(x, 'AX1'), r = x.s.record(sale(x, [{ kind: 'arma', weapon_id: id }])), mv = x.s.register({ weapon_id: id }).at(-1).id;
  const pdf = Buffer.from('%PDF-1.4 teste'), A = o => x.s.addAttachment({ weapon_id: id, kind: 'Documento H assinado', name: 'h.pdf', data: pdf, ...o });
  const a1 = A({ movement_id: mv }), a2 = A({ kind: 'LUPA', name: 'C:\\Digitalizações\\lupa.JPG' });
  const l = x.s.getWeapon(id).attachments;
  assert.deepEqual(l.map(a => [a.kind, a.name, a.size]), [['Documento H assinado', 'h.pdf', pdf.length], ['LUPA', 'lupa.JPG', pdf.length]]);
  assert.match(l[0].movement, /^Venda .* – Ana Caça$/); assert.equal(l[1].movement, '');
  assert.equal(Buffer.from(x.s.getAttachment(a1).data).toString(), '%PDF-1.4 teste');
  assert.equal(x.s.listWeapons({ status: 'saiu' }).find(w => w.id === id).docs, 2);
  assert.throws(() => A({ name: 'virus.exe' }), /não pode ser anexado/);
  assert.throws(() => A({ kind: 'Qualquer' }), /tipo de documento/);
  assert.throws(() => A({ data: Buffer.alloc(0) }), /vazio/);
  assert.throws(() => A({ data: Buffer.alloc(R.ATTACH_MAX + 1) }), /25 MB/);
  const other = buyW(x, 'AX2'); assert.throws(() => A({ weapon_id: other, movement_id: mv }), /não é desta arma/);
  // noutro alvará não se vê nem se apaga
  const p1 = x.s.pid; x.s.useProfile(x.s.saveProfile({ name: 'Outro', alvara: '2' }));
  assert.throws(() => x.s.getAttachment(a1), /não encontrado/); assert.throws(() => x.s.removeAttachment(a1), /não encontrado/);
  assert.throws(() => x.s.addAttachment({ weapon_id: id, kind: 'LUPA', name: 'a.pdf', data: pdf }), /Arma não encontrada/);
  x.s.useProfile(p1); x.s.removeAttachment(a2); assert.equal(x.s.getWeapon(id).attachments.length, 1);
  // a exportação lista os anexos, sem o conteúdo
  const X = require('../src/core/export'), sh = X.build(x.s).find(q => q[0] === 'Anexos (lista)');
  assert.deepEqual(sh[2].map(q => q.slice(0, 4)), [['Tikka T3', 'AX1', 'Documento H assinado', 'h.pdf']]);
  assert.ok(r.doc_id);
});

test('ficha da arma: tipo, subtipo, características, números e canos (pedido 5)', () => {
  const x = mk(), err = o => errs(x, { act: 'COMPRA', date: D, party_id: x.arm, lines: [W('E1', o)] });
  const id = buyW(x, 'F1', { category: 'Armas de fogo', type: 'espingarda', action: 'tiro a tiro', ignition: 'Central', loading: 'Posterior', hammers: 'Sem', length: '118', barrel_sets: '1', shots: '2',
    idnums: [{ type: 'Corrediça', number: 'K-1' }, { type: '', number: '' }], kits: [{ type: 'Cano', class: 'D', number: 'C-9', calibre: '12', bore: 'liso', length: '74' }] });
  let w = x.s.getWeapon(id);
  assert.deepEqual([w.category, w.type, w.action, w.ignition, w.loading, w.hammers, w.length, w.barrel_sets, w.shots], ['Armas de fogo', 'Espingarda', 'Tiro a tiro', 'Central', 'Posterior', 'Sem', '118', '1', '2']);
  assert.deepEqual(w.idnums, [{ type: 'Corrediça', number: 'K-1' }], 'linhas vazias saem');
  assert.deepEqual(w.kits, [{ type: 'Cano', class: 'D', number: 'C-9', calibre: '12', bore: 'Liso', length: '74' }]);
  assert.equal(x.s.register().at(-1).item.action, 'Tiro a tiro', 'o registo guarda a cópia');
  // o tipo vem do subtipo; texto fora da lista sem tipo fica como está
  assert.deepEqual((({ category, type }) => [category, type])(x.s.getWeapon(buyW(x, 'F2', { type: 'CARABINA' }))), ['Armas de fogo', 'Carabina']);
  assert.deepEqual((({ category, type }) => [category, type])(x.s.getWeapon(buyW(x, 'F3', { type: 'Caçadeira' }))), [null, 'Caçadeira']);
  assert.match(err({ category: 'Armas', type: 'Pistola' }), /subtipo «Pistola» não existe em «Armas»/);
  assert.match(err({ category: 'Navios' }), /Tipo tem de ser/);
  assert.match(err({ ignition: 'Lateral' }), /Percussão» tem de ser Central, Anelar/);
  assert.match(err({ kits: [{ bore: 'Polígono' }] }), /Liso ou Estriado/);
  assert.match(err({ idnums: [{ type: 'Corrediça' }] }), /falta o número/);
  // nova entrada sem características não apaga; a ficha edita e limpa
  x.s.record({ act: 'VENDA', date: D, party_id: x.arm, lines: [{ kind: 'arma', weapon_id: id }], override: 'ok' });
  x.s.record({ act: 'COMPRA', date: D, party_id: x.arm, lines: [W('F1', { model: 'T3', type: '' })] });
  w = x.s.getWeapon(id); assert.deepEqual([w.type, w.action, w.kits.length], ['Espingarda', 'Tiro a tiro', 1]);
  x.s.saveWeapon({ ...w, action: '', category: 'Armas', type: 'Arma de ar comprimido', kits: [] });
  w = x.s.getWeapon(id); assert.deepEqual([w.category, w.type, w.action, w.kits, w.idnums.length], ['Armas', 'Arma de ar comprimido', null, [], 1]);
  assert.equal(w.class, 'C', 'a identificação não muda na ficha');
  // importação: «Tipo» + «Subtipo»; só «Tipo» continua a ser o subtipo
  const m = I.autoMap('armas', ['Classe', 'Tipo', 'Subtipo', 'Marca', 'Funcionamento', 'Cães']);
  assert.deepEqual([m.category, m.type, m.action, m.hammers], [1, 2, 4, 5]);
  assert.deepEqual([I.autoMap('armas', ['Classe', 'Tipo', 'Marca']).type, I.autoMap('armas', ['Classe', 'Tipo', 'Marca']).category], [1, undefined]);
  const s = new Service(open(':memory:')); s.saveProfile({ name: 'L' });
  assert.equal(I.run(s, { kind: 'armas', rows: [['D', 'Arma de fogo', 'Espingarda', 'Zeta', 'Z1', '12', 'S9', 'Repetição']], map: { class: 0, category: 1, type: 2, make: 3, model: 4, calibre: 5, serial: 6, action: 7 }, date: D }, true).ok, 1);
  assert.deepEqual((({ category, type, action }) => [category, type, action])(s.listWeapons()[0]), ['Armas de fogo', 'Espingarda', 'Repetição']);
  // exportação: colunas da importação + números e canos
  const X = require('../src/core/export'), ar = X.build(x.s).find(q => q[0] === 'Histórico de armas'), hd = ar[1], r = ar[2].find(q => q[hd.indexOf('N.º de série')] === 'F1');
  assert.deepEqual([r[hd.indexOf('Tipo (Armas / Armas de fogo)')], r[hd.indexOf('Subtipo')], r[hd.indexOf('Outros números')], r[hd.indexOf('Canos e kits')]], ['Armas', 'Arma de ar comprimido', 'Corrediça: K-1', '']);
});

test('Documento H: modelo oficial preenchido nas compras a particulares (pedido 7)', async () => {
  const JSZip = require('jszip'), DH = require('../src/core/docH'), fs = require('node:fs');
  // o modelo tem os campos onde o código os espera
  const blank = await (await JSZip.loadAsync(fs.readFileSync(DH.TEMPLATE))).file('word/document.xml').async('string'), f = DH.fields(blank);
  assert.equal(f.length, 101);
  const label = i => blank.slice(0, f[i - 1].begin).replace(/<w:p[ >]/g, '\n<').replace(/<[^>]+>/g, '').split('\n').pop();
  for (const [i, l] of [[DH.F.seller.name, 'Nome completo'], [DH.F.seller.doc, 'Nº documento'], [DH.F.seller.street, 'Rua/lugar'], [DH.F.buyer.name, 'Nome completo'], [DH.F.buyer.exempt, 'Isento'],
    [DH.F.livrete, 'Número do livrete'], [DH.F.calibre, 'Calibre'], [DH.F.type, 'tipo'], [DH.F.make, 'Marca'], [DH.F.model, 'modelo'], [DH.F.serial, 'Número(s) de série']]) assert.ok(label(i).includes(l), `${i}: ${label(i)}`);
  assert.deepEqual([DH.F.class.A, DH.F.class.G].map(i => f[i - 1].kind), ['check', 'check']); assert.equal(f[DH.F.date[1] - 1].kind, 'list');
  // compra a particular → Documento H; a armeiro → nada; venda → declaração da app
  const x = mk(); x.s.saveParty({ ...x.s.getParty(x.c), doc_valid: '2030-05-31', phone: '912 000 000' });
  x.s.saveShop({ ...x.s.getShop(), name: 'Loja <&> Teste', nif: '500000000', address: 'Rua 1' });
  const r = x.s.record({ act: 'COMPRA', date: '2026-03-05', party_id: x.c, lines: [W('H1', { livrete: 'LV1', type: 'Carabina', idnums: [{ type: 'Corrediça', number: 'K1' }] }), W('H2', { livrete: 'LV2' }), { kind: 'municao', ammo_id: x.a, qty: 10 }], override: 'ok' });
  assert.deepEqual([r.declaration, r.docH.map(d => d.label)], [false, ['Tikka T3 n.º H1', 'Tikka T3 n.º H2']]);
  assert.deepEqual(x.s.record({ act: 'COMPRA', date: D, party_id: x.arm, lines: [W('H3')] }).docH, []);
  const v = x.s.record(sale(x, [{ kind: 'arma', weapon_id: x.s.listWeapons().find(w => w.serial === 'H3').id }]));
  assert.deepEqual([v.declaration, v.docH], [true, []]);
  assert.throws(() => x.s.docHData(x.s.register().at(-1).id), /só se preenche nas compras de armas a particulares/);
  // preenchimento
  const { shop, d, m } = x.s.docHData(r.docH[0].id), xml = await (await JSZip.loadAsync(await DH.documentH(shop, d, m))).file('word/document.xml').async('string');
  const g = DH.fields(xml), text = i => xml.slice(g[i - 1].sep, g[i - 1].end).match(/<w:t[^>]*>([^<]*)<\/w:t>/g)?.map(t => t.replace(/<[^>]+>/g, '')).join('') ?? '';
  const ff = i => xml.slice(g[i - 1].begin, g[i - 1].sep ?? g[i - 1].end);
  assert.equal(g.length, 101);
  assert.deepEqual([DH.F.seller.name, DH.F.seller.doc, DH.F.seller.street, DH.F.seller.mobile, DH.F.buyer.name, DH.F.buyer.doc, DH.F.buyer.exempt, DH.F.livrete, DH.F.calibre, DH.F.type, DH.F.make, DH.F.model, DH.F.serial].map(text),
    ['Ana Caça', '111', 'Rua', '912 000 000', 'Loja &lt;&amp;&gt; Teste', 'NIF 500000000', 'Alvará de armeiro n.º 1', 'LV1', '.308', 'Carabina', 'Tikka', 'T3', 'H1; Corrediça K1']);
  assert.deepEqual([text(DH.F.seller.valid[0]), text(DH.F.seller.valid[2]), text(DH.F.seller.birth[2]), text(DH.F.date[0]), text(DH.F.date[2])], ['31', '2030', '1980', '05', '2026']);
  assert.match(ff(DH.F.date[1]), /<w:result w:val="3"\/>/, 'mês: março'); assert.match(ff(DH.F.seller.valid[1]), /<w:result w:val="5"\/>/);
  assert.match(ff(DH.F.class.C), /<w:checked\/>/); assert.doesNotMatch(ff(DH.F.class.D), /<w:checked\/>/);
  assert.equal(text(DH.F.seller.phone).trim(), '', 'telemóvel não vai para o telefone fixo');
  // fica no processo da arma, sem duplicar ao gerar de novo
  x.s.keepDocH(m, 'Documento_H.docx', Buffer.from('1')); x.s.keepDocH(m, 'Documento_H.docx', Buffer.from('22'));
  const at = x.s.getWeapon(m.weapon_id).attachments; assert.deepEqual(at.map(a => [a.kind, a.size, a.movement_id]), [['Documento H (preenchido pela app)', 2, m.id]]);
});

test('registo de munições: coluna Saldo, contada desde o início (pedido 3)', async () => {
  const x = mk(), d = n => R.addDays(D, n), b = x.s.saveAmmo({ class: 'C', make: 'Sako', calibre: '.243' });
  x.s.saveParty({ ...x.s.getParty(x.c), licences: [{ type: 'C', number: 'L1', valid_until: d(400) }] });
  buyA(x, 500, d(-10)); x.s.record({ act: 'COMPRA', date: d(-9), party_id: x.arm, lines: [{ kind: 'municao', ammo_id: b, qty: 40 }] });
  x.s.record(sellA(x, 100, { date: d(-5) })); x.s.record(sellA(x, 50, { date: d(-2) }));
  buyA(x, 200, d(-7)); // gravada depois, mas com data anterior: o saldo segue a data
  const v = x.s.register().filter(m => m.ammo_id).at(-1); x.s.voidMovement({ id: v.id, reason: 'teste' });
  const rows = x.s.withBalance(x.s.register({ from: d(-6), voided: true })), g = P.groups(rows).find(q => q.title === 'Munições – Classe C');
  const col = k => g.cols.findIndex(c => c[0] === k), cell = (r, k) => g.cols[col(k)][1](r);
  assert.equal(col('Saldo'), col('Qtd.') + 1);
  assert.deepEqual(g.rows.map(r => [r.act, cell(r, 'Qtd.'), cell(r, 'Saldo')]), [['VENDA', 100, 600], ['VENDA', 50, '']], 'saldo inclui o anterior ao período; anulado sem saldo');
  assert.deepEqual(x.s.withBalance(x.s.register()).filter(m => m.ammo_id).map(m => [m.date, m.balance]), [[d(-10), 500], [d(-9), 40], [d(-7), 700], [d(-5), 600]], 'cada munição tem o seu saldo');
  const ExcelJS = require('exceljs'), wb = new ExcelJS.Workbook(); await wb.xlsx.load(await P.registerXlsx(rows));
  const ws = wb.getWorksheet('Munições C'); assert.equal(ws.getRow(1).getCell(col('Saldo') + 1).value, 'Saldo'); assert.equal(ws.getRow(2).getCell(col('Saldo') + 1).value, 600);
});

test('marcas sugeridas: as comuns e as já usadas, sem repetir', () => {
  const x = mk(); buyW(x, 'M1', { make: 'Armas Exemplo' }); buyW(x, 'M2', { make: 'BERETTA' }); buyW(x, 'M3', { make: 'Ánschutz' });
  const l = x.s.listMakes();
  assert.ok(l.includes('Armas Exemplo') && l.includes('Tikka'), 'a da loja e as comuns');
  assert.deepEqual([l.filter(m => R.fold(m) === 'beretta'), l.filter(m => R.fold(m) === 'anschutz')], [['Beretta'], ['Anschütz']], 'sem repetir: fica o nome da lista');
  assert.deepEqual(l, [...l].sort((a, b) => a.localeCompare(b, 'pt', { sensitivity: 'base' })));
  const p1 = x.s.pid; x.s.useProfile(x.s.saveProfile({ name: 'Outro', alvara: '2' })); assert.ok(!x.s.listMakes().includes('Armas Exemplo'), 'por alvará'); x.s.useProfile(p1);
});
