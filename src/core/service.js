const R = require('./rules');
const now = () => new Date().toISOString();
const t = v => (v === undefined || v === null ? '' : String(v)).trim();
const orNull = v => t(v) || null;
const norm = s => t(s).toUpperCase().replace(/\s+/g, '');
// N.º de canos: vazio ou um inteiro de 1 a 20
function barrels(v, who) {
  const b = String(v ?? '').trim();
  if (b === '') return null;
  if (!/^\d{1,2}$/.test(b) || +b < 1 || +b > 20) fail(`${who}: o n.º de canos tem de ser um número inteiro (ex.: 1 ou 2).`);
  return +b;
}
class UserError extends Error { constructor(m, issues) { super(m); this.user = true; this.issues = issues; } }
const fail = m => { throw new UserError(m); };
const dmy = s => (s ? s.split('-').reverse().join('/') : '');
const posInt = v => Number.isSafeInteger(Number(v)) && Number(v) > 0;
function money(v) {
  if (v === null || v === undefined || v === '') return null;
  if (!Number.isSafeInteger(Number(v)) || Number(v) < 0) fail('Preço inválido.');
  return Number(v);
}

class Service {
  constructor(db) {
    this.db = db;
    const want = Number(this.setting('profile')), ids = this.all('SELECT id FROM profiles ORDER BY id').map(x => x.id);
    this.pid = ids.includes(want) ? want : ids[0] ?? null;
  }
  // Perfil ativo (alvará): todas as armas, munições e registos pertencem a um perfil
  get p() { return this.pid ?? fail('Crie primeiro um alvará em Definições.'); }
  all(q, ...a) { return this.db.prepare(q).all(...a).map(r => ({ ...r })); }
  one(q, ...a) { const r = this.db.prepare(q).get(...a); return r ? { ...r } : null; }
  run(q, ...a) { return this.db.prepare(q).run(...a); }
  insert(table, o) {
    const k = Object.keys(o);
    return Number(this.run(`INSERT INTO ${table}(${k}) VALUES(${k.map(() => '?')})`, ...k.map(x => o[x])).lastInsertRowid);
  }
  update(table, id, o) {
    const k = Object.keys(o);
    this.run(`UPDATE ${table} SET ${k.map(x => x + '=?')} WHERE id=?`, ...k.map(x => o[x]), id);
  }
  tx(fn) {
    if (this.inTx) return fn();
    this.db.exec('BEGIN IMMEDIATE'); this.inTx = true;
    try { const r = fn(); this.db.exec('COMMIT'); return r; }
    catch (e) { this.db.exec('ROLLBACK'); throw e; } finally { this.inTx = false; }
  }

  // ---- Definições
  setting(k) { return this.one('SELECT value FROM settings WHERE key=?', k)?.value ?? null; }
  setSetting(k, v) { this.run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, v); }
  // ---- Perfis (um por alvará)
  listProfiles() {
    return this.all('SELECT id, name, shop FROM profiles ORDER BY id').map(x => ({ ...JSON.parse(x.shop), id: x.id, profile: x.name, current: x.id === this.pid }));
  }
  getShop() {
    if (!this.pid) return { auth_classes: ['B', 'B1'] };
    const r = this.one('SELECT name, shop FROM profiles WHERE id=?', this.pid);
    return { ...JSON.parse(r.shop), profile: r.name, profile_id: this.pid };
  }
  shopData(s) {
    if (!t(s.name)) fail('Indique o nome da loja.');
    if (t(s.nif) && !R.validNif(t(s.nif))) fail('O NIF da loja não é válido.');
    if (t(s.alvara_valid) && !R.validDate(s.alvara_valid)) fail('Validade do alvará inválida.');
    const o = {};
    for (const k of ['name', 'nif', 'address', 'phone', 'alvara', 'alvara_type', 'alvara_valid']) o[k] = t(s[k]);
    o.auth_classes = (s.auth_classes || []).filter(c => R.CLASSES.includes(c));
    return o;
  }
  // Cria (sem id) ou altera um perfil. O nome distingue os alvarás na app.
  saveProfile(s) {
    const id = Number(s.id) || 0, o = this.shopData(s), name = t(s.profile) || (o.alvara ? `Alvará ${o.alvara}` : id ? '' : `Alvará ${this.one('SELECT COUNT(*) n FROM profiles').n + 1}`);
    if (!name) fail('Dê um nome a este alvará (por exemplo, "Alvará 123 – Loja").');
    const others = this.all('SELECT id, name, shop FROM profiles WHERE id<>?', id);
    if (others.some(x => norm(x.name) === norm(name))) fail('Já existe um alvará com esse nome.');
    if (o.alvara && others.some(x => norm(JSON.parse(x.shop).alvara) === norm(o.alvara))) fail('Já existe um perfil com esse n.º de alvará.');
    return this.tx(() => {
      if (id) { this.one('SELECT id FROM profiles WHERE id=?', id) || fail('Alvará não encontrado.'); this.run('UPDATE profiles SET name=?, shop=? WHERE id=?', name, JSON.stringify(o), id); return id; }
      const n = Number(this.run('INSERT INTO profiles(name, shop, created) VALUES(?,?,?)', name, JSON.stringify(o), now()).lastInsertRowid);
      if (!this.pid) this.useProfile(n);
      return n;
    });
  }
  saveShop(s) { return this.saveProfile({ ...s, id: this.p }); }
  useProfile(id) {
    this.one('SELECT id FROM profiles WHERE id=?', Number(id)) || fail('Alvará não encontrado.');
    this.pid = Number(id); this.setSetting('profile', String(this.pid));
  }

  // ---- Clientes e fornecedores
  listParties({ search = '', all = false, alerts = false } = {}) {
    const q = t(search).toLocaleLowerCase('pt');
    return this.all('SELECT * FROM parties ORDER BY name COLLATE NOCASE')
      .filter(p => (all || p.active) && (!alerts || p.alert || this.withAlerts({ ...p, licences: this.all('SELECT * FROM licences WHERE party_id=?', p.id) }).alert) && (!q || [p.name, p.nif, p.doc_no, p.phone, p.alvara, p.ext_id, p.hunter_no].some(x => t(x).toLocaleLowerCase('pt').includes(q))))
      .map(p => this.withAlerts({ ...p, licences: this.all('SELECT * FROM licences WHERE party_id=? ORDER BY valid_until', p.id) }));
  }
  // Acrescenta o alerta de validade a cada documento (licenças, carta de caçador, alvará) e o pior alerta da ficha
  withAlerts(p, d = R.today()) {
    const e = x => R.expiry(x, d);
    p.licences = p.licences.map(l => ({ ...l, alert: e(l.valid_until) }));
    p.hunter_alert = p.kind === 'particular' && p.hunter_no ? e(p.hunter_valid) : null;
    p.alvara_alert = p.kind !== 'particular' && p.alvara ? e(p.alvara_valid) : null;
    const levels = [...p.licences.map(l => l.alert), p.hunter_alert, p.alvara_alert].map(a => a?.level);
    p.alert = levels.includes('red') ? 'red' : levels.includes('yellow') ? 'yellow' : null;
    return p;
  }
  getParty(id) {
    const p = this.one('SELECT * FROM parties WHERE id=?', id) || fail('Cliente não encontrado.');
    p.licences = this.all('SELECT * FROM licences WHERE party_id=? ORDER BY valid_until', id);
    p.history = this.register({ party_id: id, voided: true, all_profiles: true });
    return p;
  }
  saveParty(p) {
    if (!t(p.name)) fail('Indique o nome.');
    if (!['particular', 'armeiro', 'empresa'].includes(p.kind)) fail('Indique o tipo de cliente/fornecedor.');
    if (t(p.nif) && p.kind === 'particular' && !R.validNif(t(p.nif))) fail('O NIF não é válido. Confirme os 9 algarismos.');
    for (const [k, l] of [['doc_valid', 'Validade do documento'], ['birth', 'Data de nascimento'], ['alvara_valid', 'Validade do alvará'], ['hunter_valid', 'Validade da carta de caçador']])
      if (t(p[k]) && !R.validDate(t(p[k]))) fail(`${l}: data inválida.`);
    const o = { kind: p.kind, name: t(p.name) };
    for (const k of ['ext_id', 'nif', 'doc_type', 'doc_no', 'doc_valid', 'birth', 'address', 'phone', 'email', 'alvara', 'alvara_type', 'alvara_valid', 'notes', 'hunter_no', 'hunter_valid']) o[k] = orNull(p[k]);
    if (o.hunter_valid && !o.hunter_no) fail('Indique o n.º da carta de caçador.');
    // O ID liga a ficha ao programa de faturação: não pode haver duas fichas com o mesmo
    for (const k of ['ext_id', 'nif', 'doc_no', 'hunter_no'])
      if (o[k] && this.all(`SELECT id,${k} v FROM parties WHERE ${k} IS NOT NULL`).some(x => x.id !== Number(p.id) && norm(x.v) === norm(o[k])))
        fail(`Já existe uma ficha com o mesmo ${{ ext_id: 'ID', nif: 'NIF', doc_no: 'n.º de documento', hunter_no: 'n.º de carta de caçador' }[k]}.`);
    return this.tx(() => {
      let id = Number(p.id) || 0;
      if (id) this.update('parties', id, { ...o, active: p.active === false || p.active === 0 ? 0 : 1 });
      else id = this.insert('parties', o);
      if (p.licences) {
        this.run('DELETE FROM licences WHERE party_id=?', id); // as vendas guardam cópia da licença usada
        for (const l of p.licences) {
          if (!t(l.type) || !t(l.number) || !R.validDate(l.valid_until)) fail('Cada licença precisa de tipo, número e validade.');
          if (!R.LICENCES[l.type] && !R.OTHER_LICENCES.includes(l.type)) fail('Tipo de licença inválido.');
          this.insert('licences', { party_id: id, type: l.type, number: t(l.number), valid_until: l.valid_until });
        }
      }
      return id;
    });
  }

  // ---- Armas e munições
  listWeapons({ search = '', status = '' } = {}) {
    const q = t(search).toLocaleLowerCase('pt');
    // num: o último número (entrada, reparação ou guarda) da arma neste alvará
    return this.all(`SELECT w.*, (SELECT COUNT(*) FROM attachments a WHERE a.weapon_id=w.id) docs, (SELECT book FROM movements m WHERE m.weapon_id=w.id AND m.profile_id=w.profile_id AND m.seq IS NOT NULL AND m.void_at IS NULL ORDER BY m.id DESC LIMIT 1) num_book,
      (SELECT seq FROM movements m WHERE m.weapon_id=w.id AND m.profile_id=w.profile_id AND m.seq IS NOT NULL AND m.void_at IS NULL ORDER BY m.id DESC LIMIT 1) num_seq
      FROM weapons w WHERE profile_id=? ORDER BY make COLLATE NOCASE, model COLLATE NOCASE, id`, this.p)
      .map(w => ({ ...w, num: w.num_seq ? `${R.BOOKS[w.num_book]} ${w.num_seq}` : '' }))
      .filter(w => w.status !== 'novo' && (!status || w.status === status) &&
        (!q || [w.make, w.model, w.serial, w.calibre, w.type, w.livrete].some(x => t(x).toLocaleLowerCase('pt').includes(q))));
  }
  getWeapon(id) {
    const w = this.one('SELECT * FROM weapons WHERE id=? AND profile_id=?', id, this.p) || fail('Arma não encontrada.');
    w.idnums = JSON.parse(w.idnums || '[]'); w.kits = JSON.parse(w.kits || '[]');
    w.history = this.register({ weapon_id: id, voided: true });
    w.attachments = this.listAttachments(id);
    return w;
  }
  // Anexos (pedido 12): ficheiros da arma, opcionalmente ligados a um movimento dela (ex.: a venda)
  listAttachments(weapon_id) {
    return this.all(`SELECT a.id, a.weapon_id, a.movement_id, a.kind, a.name, a.size, a.created FROM attachments a WHERE a.weapon_id=? AND a.profile_id=? ORDER BY a.id`, weapon_id, this.p)
      .map(a => { const m = a.movement_id && this.register({ weapon_id, voided: true }).find(x => x.id === a.movement_id); return { ...a, movement: m ? `${m.act_label} ${m.date.split('-').reverse().join('/')}${m.party ? ' – ' + m.party.name : ''}` : '' }; });
  }
  addAttachment({ weapon_id, movement_id, kind, name, data }) {
    this.one('SELECT id FROM weapons WHERE id=? AND profile_id=?', weapon_id, this.p) || fail('Arma não encontrada.');
    if (movement_id && !this.one('SELECT id FROM movements WHERE id=? AND weapon_id=? AND profile_id=?', movement_id, weapon_id, this.p)) fail('Esse movimento não é desta arma.');
    if (!R.ATTACH_KINDS.includes(kind)) fail('Escolha o tipo de documento.');
    const n = t(name).replace(/^.*[\\/]/, ''), ext = (n.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
    if (!R.ATTACH_EXT.includes(ext)) fail(`«${n}» não pode ser anexado. Aceites: PDF, imagens (JPG, PNG…), Word, Excel e texto.`);
    if (!data?.length) fail(`«${n}» está vazio.`);
    if (data.length > R.ATTACH_MAX) fail(`«${n}» tem mais de 25 MB. Digitalize com menos qualidade ou divida-o.`);
    return this.insert('attachments', { profile_id: this.p, weapon_id, movement_id: movement_id || null, kind, name: n, size: data.length, data, created: now() });
  }
  getAttachment(id) { return this.one('SELECT * FROM attachments WHERE id=? AND profile_id=?', id, this.p) || fail('Anexo não encontrado.'); }
  removeAttachment(id) { this.getAttachment(id); this.run('DELETE FROM attachments WHERE id=?', id);
  }
  saveWeapon(w) { // a identificação fica bloqueada; corrige-se anulando a entrada
    this.getWeapon(w.id);
    this.update('weapons', w.id, { livrete: orNull(w.livrete), notes: orNull(w.notes), price: money(w.price), barrels: barrels(w.barrels, 'Arma'), ...this.weaponChars(w, { type: orNull(w.type) }, 'Arma', true) });
  }
  weaponFrom(x, act) {
    const w = {};
    for (const k of ['class', 'type', 'make', 'model', 'calibre', 'serial', 'capacity', 'livrete', 'notes']) w[k] = orNull(x[k]);
    // O preço de venda define-se na venda; só a importação e a ficha da arma o indicam antes
    if (x.sale_price !== undefined && x.sale_price !== null && x.sale_price !== '') w.price = money(x.sale_price);
    if (!R.CLASSES.includes(w.class)) fail('Indique a classe da arma.');
    if (!w.make) fail('Indique o fabricante/marca da arma.');
    // Só se grava se foi indicado: uma nova entrada sem o n.º de canos não apaga o que já se sabia
    const b = barrels(x.barrels, w.make); if (b !== null) w.barrels = b;
    this.weaponChars(x, w, w.make);
    if (R.FIREARM.includes(w.class) && (!w.serial || !w.calibre || !w.model)) fail(`${w.make}: as armas das classes B, B1, C e D precisam de modelo, calibre e n.º de série.`);
    return w;
  }
  // Características da ficha (pedido 5). Sem «clear», só grava o indicado: uma nova entrada não apaga o que já se sabia.
  weaponChars(x, w, label, clear = false) {
    const set = (k, v) => { if (v !== null || clear) w[k] = v; };
    const given = t(x.category), cat = given ? R.categoryOf(given) || fail(`${label}: o Tipo tem de ser «Armas» ou «Armas de fogo».`) : R.categoryOf(null, x.type);
    if (t(x.type) && cat) {
      const p = R.pick(R.WEAPON.category[cat], x.type);
      if (p) w.type = p; else if (given) fail(`${label}: o subtipo «${t(x.type)}» não existe em «${cat}». Escolha: ${R.WEAPON.category[cat].join(', ')}.`);
    }
    set('category', cat);
    if (!clear && w.type === null) delete w.type;
    for (const [k, l] of Object.entries(R.WEAPON_LISTS))
      set(k, t(x[k]) ? R.pick(R.WEAPON[k], x[k]) ?? fail(`${label}: «${l}» tem de ser ${R.WEAPON[k].join(', ')}.`) : null);
    for (const k of Object.keys(R.WEAPON_TEXT)) set(k, orNull(x[k]));
    const rows = (v, keys) => (Array.isArray(v) ? v : typeof v === 'string' && v ? JSON.parse(v) : [])
      .map(r => Object.fromEntries(keys.map(k => [k, t(r?.[k])]))).filter(r => keys.some(k => r[k]));
    const ids = rows(x.idnums, ['type', 'number']);
    for (const r of ids) if (!r.number) fail(`${label}: falta o número em «${r.type}» (Número de arma).`);
    const kits = rows(x.kits, ['type', 'class', 'number', 'calibre', 'bore', 'length']).map(r => ({ ...r,
      class: !r.class || R.CLASSES.includes(r.class) ? r.class : fail(`${label}: classe «${r.class}» desconhecida em Canos e kits.`),
      bore: !r.bore ? '' : R.pick(R.WEAPON.bore, r.bore) ?? fail(`${label}: o interior do cano tem de ser Liso ou Estriado.`) }));
    set('idnums', ids.length ? JSON.stringify(ids) : null); set('kits', kits.length ? JSON.stringify(kits) : null);
    return w;
  }
  // Marcas sugeridas: as mais comuns e as que a loja já usou neste alvará, sem repetir (maiúsculas e acentos não contam)
  listMakes() {
    const seen = new Map();
    for (const m of [...R.BRANDS, ...this.all('SELECT DISTINCT make FROM weapons WHERE profile_id=?', this.p).map(r => t(r.make))])
      if (m && !seen.has(R.fold(m))) seen.set(R.fold(m), m);
    return [...seen.values()].sort((a, b) => a.localeCompare(b, 'pt', { sensitivity: 'base' }));
  }
  findWeapon(w) {
    return w.serial ? this.all('SELECT * FROM weapons WHERE profile_id=?', this.p).find(x => norm(x.serial) === norm(w.serial) && norm(x.make) === norm(w.make)) || null : null;
  }
  listAmmo({ search = '', all = false } = {}) {
    const q = t(search).toLocaleLowerCase('pt');
    return this.all(`SELECT a.*, COALESCE((SELECT SUM(delta) FROM movements m WHERE m.ammo_id=a.id AND void_at IS NULL),0) stock
      FROM ammo a WHERE profile_id=? ORDER BY make COLLATE NOCASE, calibre`, this.p)
      .filter(a => (all || a.active || a.stock) && (!q || [a.make, a.model, a.calibre].some(x => t(x).toLocaleLowerCase('pt').includes(q))));
  }
  saveAmmo(a) {
    const o = { class: t(a.class), make: t(a.make), model: orNull(a.model), calibre: t(a.calibre), min_stock: Number(a.min_stock || 0), price: money(a.price) };
    if (!R.CLASSES.includes(o.class)) fail('Indique a classe da munição.');
    if (!o.make || !o.calibre) fail('Indique o fabricante e o calibre.');
    if (!Number.isSafeInteger(o.min_stock) || o.min_stock < 0) fail('Stock mínimo inválido.');
    const same = x => ['class', 'make', 'model', 'calibre'].every(k => norm(x[k]) === norm(o[k]));
    if (this.all('SELECT * FROM ammo WHERE profile_id=?', this.p).some(x => x.id !== Number(a.id) && same(x))) fail('Esta munição já existe na lista.');
    if (!a.id) return this.insert('ammo', { ...o, profile_id: this.p });
    const cur = this.one('SELECT * FROM ammo WHERE id=? AND profile_id=?', a.id, this.p) || fail('Munição não encontrada.');
    if (!same(cur) && this.one('SELECT 1 x FROM movements WHERE ammo_id=?', a.id)) fail('Esta munição já tem registos: só pode alterar o preço e o stock mínimo. Crie uma munição nova.');
    this.update('ammo', a.id, { ...o, active: a.active === false || a.active === 0 ? 0 : 1 });
    return Number(a.id);
  }
  // Menor saldo da munição em qualquer momento a partir de `date`
  minBalance(id, date, without = 0) {
    const rows = this.all('SELECT date, SUM(delta) d FROM movements WHERE ammo_id=? AND void_at IS NULL AND id<>? GROUP BY date ORDER BY date', id, without);
    let bal = 0, min = null;
    for (const r of rows) { if (r.date > date && min === null) min = bal; bal += r.d; if (r.date >= date) min = min === null ? bal : Math.min(min, bal); }
    return min === null ? bal : min;
  }

  // ---- Registo
  check(p) {
    const errors = [], warnings = [], used = new Map();
    const { act } = p, date = t(p.date), lines = p.lines || [];
    if (!R.ACTS[act]) fail('Operação desconhecida.');
    if (!R.validDate(date)) errors.push('Indique uma data válida.');
    else if (date > R.today()) errors.push('A data não pode ser no futuro.');
    if (!lines.length) errors.push('Adicione pelo menos uma arma ou munição.');
    const noParty = ['STOCK_INICIAL', 'ACERTO_MAIS', 'ACERTO_MENOS', 'DESATIVACAO'].includes(act);
    const party = p.party_id ? this.one('SELECT * FROM parties WHERE id=?', p.party_id) : null;
    if (!noParty && !party) errors.push('Escolha o cliente ou fornecedor.');
    if (['ACERTO_MAIS', 'ACERTO_MENOS', 'DESATIVACAO', 'GUARDA_ENT'].includes(act) && !t(p.notes)) errors.push('Escreva o motivo nas observações.');

    const items = [], seen = new Set(), seenSerial = new Set(), ammoOut = new Map();
    for (const l of lines) {
      try {
        money(l.price);
        if (l.kind === 'municao') {
          if (!R.IN_ACTS.includes(act) && !R.OUT_ACTS.includes(act)) fail('Esta operação só se aplica a armas.');
          const a = this.one('SELECT * FROM ammo WHERE id=? AND profile_id=?', Number(l.ammo_id), this.p) || fail('Escolha a munição.');
          if (!posInt(l.qty)) fail(`${a.make} ${a.calibre}: a quantidade tem de ser um número inteiro maior que zero.`);
          if (R.OUT_ACTS.includes(act)) ammoOut.set(a.id, (ammoOut.get(a.id) || 0) + Number(l.qty));
          items.push({ l, class: a.class, ammo: a, qty: Number(l.qty), label: `${a.make} ${t(a.model)} ${a.calibre}`.replace(/\s+/g, ' ') });
        } else if (l.weapon_id) {
          const w = this.one('SELECT * FROM weapons WHERE id=? AND profile_id=?', Number(l.weapon_id), this.p) || fail('Arma não encontrada.');
          const label = `${w.make} ${t(w.model)} (n.º ${w.serial || '—'})`;
          if (seen.has(w.id)) fail(`${label} está repetida.`);
          seen.add(w.id);
          const need = act === 'REP_SAI' ? 'oficina' : act === 'GUARDA_SAI' ? 'guarda' : 'stock';
          if (R.IN_ACTS.includes(act) || act.endsWith('_ENT')) fail('Nas entradas, preencha os dados da arma.');
          if (w.status !== need) fail(`${label} não está ${need === 'stock' ? 'em stock' : 'em ' + need}.`);
          this.dateAfter(w, date, label);
          if (party && need !== 'stock') {
            const e = this.one("SELECT d.party_id FROM movements m JOIN docs d ON d.id=m.doc_id WHERE m.weapon_id=? AND m.void_at IS NULL AND m.act LIKE '%_ENT' ORDER BY m.id DESC LIMIT 1", w.id);
            if (e && e.party_id !== party.id) warnings.push(`${label} foi entregue por outra pessoa.`);
          }
          items.push({ l, class: w.class, weapon: w, qty: 1, label });
        } else {
          if (!(R.IN_ACTS.includes(act) || act.endsWith('_ENT'))) fail('Escolha uma arma da lista.');
          const w = this.weaponFrom(l.weapon || {}, act), label = `${w.make} ${t(w.model)} (n.º ${w.serial || '—'})`;
          const key = norm(w.make) + '|' + norm(w.serial);
          if (w.serial && seenSerial.has(key)) fail(`${label} está repetida.`);
          seenSerial.add(key);
          const old = this.findWeapon(w);
          if (old && !['novo', 'saiu', 'devolvida'].includes(old.status)) fail(`${label} já está registada na loja.`);
          if (old) {
            this.dateAfter(old, date, label);
            if (old.status !== 'novo' && ['class', 'calibre', 'model'].some(k => norm(old[k]) !== norm(w[k])))
              warnings.push(`${label}: os dados não coincidem com um registo anterior da mesma arma (${old.class}, ${t(old.model)}, ${t(old.calibre)}).`);
          }
          const client = party && party.kind === 'particular';
          const owned = ['REP_ENT', 'GUARDA_ENT'].includes(act) || (act === 'COMPRA' && client);
          if (owned && R.FIREARM.includes(w.class) && !w.livrete) errors.push(`${label}: é obrigatório o n.º do livrete de manifesto.`);
          items.push({ l, class: w.class, nw: w, old, qty: 1, label });
        }
      } catch (e) { if (!e.user) throw e; errors.push(e.message); }
    }
    if (R.validDate(date)) for (const [id, q] of ammoOut) {
      const have = this.minBalance(id, date), a = items.find(i => i.ammo?.id === id);
      if (have < q) errors.push(`${a.label}: stock insuficiente (disponível: ${have}).`);
    }

    if (party && ['COMPRA', 'VENDA', 'CEDENCIA', 'REP_ENT', 'GUARDA_ENT'].includes(act) && party.kind === 'particular') {
      if (!party.doc_no) errors.push('Falta o n.º do documento de identificação na ficha da pessoa.');
      else if (party.doc_valid && party.doc_valid < date) warnings.push(`O documento de identificação caducou em ${dmy(party.doc_valid)}.`);
      if (!party.address) errors.push('Falta a morada na ficha da pessoa.');
    }
    if (party && ['VENDA', 'CEDENCIA', 'TRANSF_SAI'].includes(act)) this.checkBuyer(p, party, date, items, errors, warnings, used);
    if (party && party.kind === 'armeiro' && ['COMPRA', 'TRANSF_ENT'].includes(act)) {
      if (!party.alvara) errors.push('Falta o n.º de alvará na ficha do armeiro.');
      else if (party.alvara_valid && party.alvara_valid < date) warnings.push(`O alvará do fornecedor caducou em ${dmy(party.alvara_valid)}.`);
    }
    const shop = this.getShop();
    if (shop.alvara_valid && shop.alvara_valid < date) warnings.push(`O alvará da loja caducou em ${dmy(shop.alvara_valid)}.`);
    return { errors: [...new Set(errors)], warnings: [...new Set(warnings)], items, party, used };
  }
  dateAfter(w, date, label) {
    const last = this.one('SELECT MAX(date) d FROM movements WHERE weapon_id=? AND void_at IS NULL', w.id)?.d;
    if (last && date < last) fail(`${label}: a data é anterior ao último registo desta arma (${dmy(last)}).`);
  }
  checkBuyer(p, party, date, items, errors, warnings, used) {
    const shop = this.getShop();
    if (party.kind === 'armeiro') {
      if (!party.alvara) errors.push('Falta o n.º de alvará na ficha do armeiro.');
      if (!party.alvara_valid) errors.push('Falta a validade do alvará na ficha do armeiro.');
      else if (party.alvara_valid < date) errors.push(`O alvará do comprador caducou em ${dmy(party.alvara_valid)}.`);
      if (!party.alvara_type) errors.push('Falta o tipo de alvará na ficha do armeiro.');
      else if (party.alvara_type === '3' && items.some(i => R.FIREARM.includes(i.class))) errors.push('O alvará de tipo 3 só abrange as classes E, F e G.');
      else if (!['2', '3'].includes(party.alvara_type)) warnings.push(`Confirme que o alvará de tipo ${party.alvara_type} permite esta aquisição.`);
    } else if (party.kind === 'empresa') {
      warnings.push('O comprador é uma empresa/entidade sem alvará: confirme que tem autorização da PSP.');
    } else {
      if (!party.birth) errors.push('Falta a data de nascimento na ficha do cliente.');
      else if (!R.adult(party.birth, date)) errors.push('O cliente é menor de 18 anos.');
      const lic = this.all('SELECT * FROM licences WHERE party_id=?', party.id);
      for (const c of new Set(items.map(i => i.class))) {
        if (c === 'G') continue;
        const valid = lic.filter(l => l.valid_until >= date);
        const ok = valid.find(l => R.LICENCES[l.type]?.includes(c));
        const other = valid.find(l => R.OTHER_LICENCES.includes(l.type));
        if (ok) used.set(ok.id, ok);
        else if (other) { used.set(other.id, other); warnings.push(`Confirme que a licença "${other.type}" n.º ${other.number} permite adquirir artigos da classe ${c}.`); }
        else {
          const exp = lic.filter(l => R.LICENCES[l.type]?.includes(c)).sort((a, b) => b.valid_until.localeCompare(a.valid_until))[0];
          errors.push(exp ? `A licença ${exp.type} do cliente caducou em ${dmy(exp.valid_until)} (classe ${c}).` : `O cliente não tem licença válida para a classe ${c}.`);
        }
      }
    }
    if (party.kind === 'armeiro') return;
    for (const i of items) if (i.weapon && (shop.auth_classes || []).includes(i.class) && !t(i.l.auth)) errors.push(`${i.label}: indique o n.º da autorização de compra.`);
    for (const i of items) if (i.ammo && R.FIREARM.includes(i.class) && !t(i.l.weapon_livrete)) errors.push(`${i.label}: indique o n.º do livrete da arma do cliente.`);
    if (party.kind !== 'particular') return;

    // Limite de armas (art. 32.º)
    const declared = Number(p.declared_weapons || 0);
    if (!Number.isSafeInteger(declared) || declared < 0) errors.push('Número de armas que o cliente já possui: valor inválido.');
    const lTypes = [...used.values()].map(l => l.type);
    const nBB1 = items.filter(i => i.weapon && ['B', 'B1'].includes(i.class)).length, nCD = items.filter(i => i.weapon && ['C', 'D'].includes(i.class)).length;
    const bLimit = lTypes.includes('B') ? 4 : 2, declB = Number(p.declared_weapons_b || 0);
    if (!Number.isSafeInteger(declB) || declB < 0) errors.push('Número de armas B/B1 que o cliente já possui: valor inválido.');
    if (nBB1 && declB + nBB1 > bLimit) warnings.push(`Ficaria com ${declB + nBB1} armas das classes B/B1; o limite geral da licença é ${bLimit} (art. 32.º).`);
    if (nCD && declared + nCD > 25) warnings.push(`Ficaria com ${declared + nCD} armas das classes C/D; o limite geral é 25 (art. 32.º).`);

    // Limites de munições (art. 34.º e 35.º): B/B1 500 por classe; C 1000 por calibre; D 5000
    const groups = new Map();
    for (const i of items) if (i.ammo && R.FIREARM.includes(i.class)) {
      const key = i.class === 'C' ? 'C|' + norm(i.ammo.calibre) : i.class;
      const d = Number(i.l.declared || 0);
      if (!Number.isSafeInteger(d) || d < 0) errors.push(`${i.label}: quantidade que o cliente já possui inválida.`);
      const g = groups.get(key) || { qty: 0, declared: 0, i };
      g.qty += i.qty; g.declared = Math.max(g.declared, d || 0); groups.set(key, g);
    }
    for (const [key, g] of groups) {
      const limit = g.i.class === 'C' ? 1000 : g.i.class === 'D' ? 5000 : 500;
      const name = g.i.class === 'C' ? `classe C, calibre ${g.i.ammo.calibre}` : `classe ${g.i.class}`;
      if (g.qty + g.declared > limit) {
        const m = `Munições ${name}: o cliente ficaria com ${g.qty + g.declared}; o limite é ${limit}.`;
        if (t(p.special_auth)) warnings.push(m + ` Autorização especial da PSP: ${t(p.special_auth)}.`);
        else errors.push(m + ' Só é possível com autorização especial da PSP (indique o n.º).');
      } else {
        const recent = this.all(`SELECT a.calibre, a.class, m.qty FROM movements m JOIN docs d ON d.id=m.doc_id JOIN ammo a ON a.id=m.ammo_id
          WHERE d.party_id=? AND m.act IN('VENDA','CEDENCIA') AND m.void_at IS NULL AND m.date>=? AND m.date<=?`, party.id, R.addDays(date, -30), date)
          .filter(x => x.class === g.i.class && (key[1] !== '|' || 'C|' + norm(x.calibre) === key)).reduce((s, x) => s + x.qty, 0);
        if (recent + g.qty > limit) warnings.push(`Munições ${name}: com as compras dos últimos 30 dias (em todos os alvarás), o cliente soma ${recent + g.qty} (limite de detenção: ${limit}).`);
      }
    }
  }
  validate(p) { const { errors, warnings } = this.check(p); return { errors, warnings }; }
  record(p) {
    return this.tx(() => {
      const c = this.check(p);
      if (c.errors.length) throw new UserError('Há dados a corrigir antes de gravar.', c.errors);
      if (c.warnings.length && !t(p.override)) throw new UserError('Há avisos: escreva a justificação para continuar.', c.warnings);
      if (['VENDA', 'CEDENCIA'].includes(p.act) && c.party.kind === 'particular' && !p.confirmed)
        fail('Confirme a identidade, as licenças e as condições da venda (art. 52.º).');
      const x = c.party, lic = [...c.used.values()].map(l => `${l.type} n.º ${l.number} (val. ${dmy(l.valid_until)})`);
      if (x && x.kind === 'armeiro' && x.alvara) lic.push(`Alvará n.º ${x.alvara}`);
      if (t(p.special_auth)) lic.push(`Aut. especial PSP ${t(p.special_auth)}`);
      const notes = [t(p.notes), c.warnings.length ? `Avisos: ${c.warnings.join(' ')} Justificação: ${t(p.override)}` : ''].filter(Boolean).join(' | ');
      const declaration = ['VENDA', 'CEDENCIA'].includes(p.act) && c.items.some(i => i.weapon && R.FIREARM.includes(i.class));
      const doc = this.insert('docs', { profile_id: this.p, act: p.act, date: p.date, party_id: x ? x.id : null, party: x ? JSON.stringify(x) : null, invoice: orNull(p.invoice),
        licence: lic.join('; ') || null, psp_due: declaration ? R.addDays(p.date, R.DECLARATION_DAYS) : null, notes: notes || null, created: now() });
      for (const i of c.items) this.line(doc, p, i);
      const numbers = this.all('SELECT book, sclass, seq, ref_seq, item FROM movements WHERE doc_id=? AND seq IS NOT NULL ORDER BY id', doc)
        .map(m => ({ book: m.book, label: R.BOOKS[m.book], class: m.sclass, seq: m.seq, ref_seq: m.ref_seq, item: JSON.parse(m.item) }));
      // Documento H (pedido 7): só nas compras a particulares, um por arma
      const docH = p.act === 'COMPRA' && x?.kind === 'particular' ? this.all('SELECT id, item FROM movements WHERE doc_id=? AND weapon_id IS NOT NULL ORDER BY id', doc).map(m => ({ id: m.id, label: (i => `${i.make} ${i.model || ''} n.º ${i.serial || '—'}`)(JSON.parse(m.item)) })) : [];
      return { doc_id: doc, declaration: this.hasDeclaration(p.act, c.items), docH, numbers };
    });
  }
  hasDeclaration(act, items) { return ['VENDA', 'CEDENCIA'].includes(act) && items.some(i => !i.ammo && R.FIREARM.includes(i.class)); }
  line(doc, p, i) {
    const { act } = p; let w = i.weapon, prev = null, id = null;
    if (!i.ammo) {
      if (!w) {
        if (i.old) { // a mesma arma voltou: mantém o histórico
          prev = i.old.status; id = i.old.id;
          this.update('weapons', id, i.nw);
          w = { ...i.old, ...i.nw };
        } else { prev = 'novo'; id = this.insert('weapons', { ...i.nw, profile_id: this.p }); w = i.nw; }
      } else { prev = w.status; id = w.id; }
      const st = act === 'REP_ENT' ? 'oficina' : act === 'GUARDA_ENT' ? 'guarda' : ['REP_SAI', 'GUARDA_SAI'].includes(act) ? 'devolvida'
        : R.OUT_ACTS.includes(act) ? 'saiu' : 'stock';
      this.update('weapons', id, act === 'DESATIVACAO' ? { class: 'G', status: 'stock' } : { status: st });
    }
    const s = i.ammo || w, item = {};
    for (const k of ['class', 'type', 'make', 'model', 'calibre', 'serial', 'capacity', 'livrete', 'barrels']) item[k] = s[k] ?? null;
    if (!i.ammo) for (const k of ['category', ...Object.keys(R.WEAPON_LISTS), ...Object.keys(R.WEAPON_TEXT), 'idnums', 'kits']) item[k] = s[k] ?? null;
    if (i.old) item.before = { class: i.old.class, type: i.old.type, make: i.old.make, model: i.old.model, calibre: i.old.calibre, serial: i.old.serial, capacity: i.old.capacity, livrete: i.old.livrete, barrels: i.old.barrels };
    this.insert('movements', { profile_id: this.p, doc_id: doc, date: p.date, act, weapon_id: id, ammo_id: i.ammo ? i.ammo.id : null, item: JSON.stringify(item), qty: i.qty,
      delta: R.IN_ACTS.includes(act) ? i.qty : R.OUT_ACTS.includes(act) ? -i.qty : 0, price: money(i.l.price), auth: orNull(i.l.auth),
      weapon_livrete: orNull(i.l.weapon_livrete), prev_status: prev, created: now(), ...(i.ammo ? {} : this.number(act, id, item.class)) });
  }
  // Próximo n.º da série (livro + classe) deste alvará. Os anulados contam: um número nunca se repete.
  nextSeq(book, cls) {
    const used = this.one('SELECT MAX(seq) n FROM movements WHERE profile_id=? AND book=? AND sclass=?', this.p, book, cls).n || 0;
    const set = this.one('SELECT next FROM series WHERE profile_id=? AND book=? AND class=?', this.p, book, cls)?.next || 1;
    return Math.max(used + 1, set);
  }
  number(act, weaponId, cls) {
    const book = R.bookOf(act);
    if (!book) return {};
    const eb = R.ENTRY_BOOK[book];
    const ref = eb ? this.one('SELECT seq FROM movements WHERE profile_id=? AND weapon_id=? AND book=? AND void_at IS NULL AND seq IS NOT NULL ORDER BY id DESC LIMIT 1', this.p, weaponId, eb)?.seq ?? null : null;
    return { book, sclass: cls, seq: this.nextSeq(book, cls), ref_seq: ref };
  }
  listSeries() {
    return Object.keys(R.BOOKS).map(book => ({ book, label: R.BOOKS[book], classes: R.CLASSES.map(c => ({
      class: c, next: this.nextSeq(book, c), last: this.one('SELECT MAX(seq) n FROM movements WHERE profile_id=? AND book=? AND sclass=?', this.p, book, c).n || 0 })) }));
  }
  // Define o próximo número de uma ou mais séries (ex.: continuar a partir do livro em papel)
  saveSeries(list) {
    this.tx(() => {
      for (const x of list || []) {
        const n = Number(x.next);
        if (!R.BOOKS[x.book] || !R.CLASSES.includes(x.class)) fail('Série inválida.');
        if (!Number.isSafeInteger(n) || n < 1) fail(`${R.BOOKS[x.book]}, classe ${x.class}: o número tem de ser um inteiro maior que zero.`);
        const last = this.one('SELECT MAX(seq) n FROM movements WHERE profile_id=? AND book=? AND sclass=?', this.p, x.book, x.class).n || 0;
        if (n <= last) fail(`${R.BOOKS[x.book]}, classe ${x.class}: o próximo número tem de ser maior que ${last}, o último já usado.`);
        this.run('INSERT INTO series VALUES(?,?,?,?) ON CONFLICT(profile_id, book, class) DO UPDATE SET next=excluded.next', this.p, x.book, x.class, n);
      }
    });
  }
  voidMovement({ id, reason }) {
    if (!t(reason)) fail('Escreva o motivo da anulação.');
    this.tx(() => {
      const m = this.one('SELECT * FROM movements WHERE id=? AND profile_id=?', id, this.p) || fail('Registo não encontrado.');
      if (m.void_at) fail('Este registo já está anulado.');
      if (m.weapon_id) {
        if (this.one('SELECT 1 x FROM movements WHERE weapon_id=? AND id>? AND void_at IS NULL', m.weapon_id, id)) fail('Esta arma tem registos posteriores. Anule primeiro o mais recente.');
        const it = JSON.parse(m.item);
        this.update('weapons', m.weapon_id, { status: m.prev_status, ...(m.act === 'DESATIVACAO' ? { class: it.class } : {}), ...(it.before || {}) });
      } else if (m.delta > 0 && this.minBalance(m.ammo_id, m.date, m.id) < 0) fail('Não é possível anular: parte destas munições já saiu do stock.');
      this.run('UPDATE movements SET void_at=?, void_reason=? WHERE id=?', now(), t(reason), id);
    });
  }

  // ---- Consultas
  register({ from, to, act, kind, cls, search, party_id, weapon_id, doc_id, voided, all_profiles } = {}) {
    const c = ['1=1'], a = [];
    if (!all_profiles) { c.push('m.profile_id=?'); a.push(this.p); }
    const add = (s, v) => { c.push(s); a.push(v); };
    if (from) add('m.date>=?', from); if (to) add('m.date<=?', to); if (act) add('m.act=?', act);
    if (party_id) add('d.party_id=?', party_id); if (weapon_id) add('m.weapon_id=?', weapon_id); if (doc_id) add('m.doc_id=?', doc_id);
    if (kind === 'arma') c.push('m.weapon_id IS NOT NULL'); if (kind === 'municao') c.push('m.ammo_id IS NOT NULL');
    if (!voided) c.push('m.void_at IS NULL');
    const q = t(search).toLocaleLowerCase('pt');
    return this.all(`SELECT m.*, d.party, d.invoice, d.licence, d.notes, d.psp_due, d.psp_done, d.psp_ref, pr.name profile FROM movements m JOIN docs d ON d.id=m.doc_id
      LEFT JOIN profiles pr ON pr.id=m.profile_id
      WHERE ${c.join(' AND ')} ORDER BY m.date, m.id`, ...a)
      .map(m => ({ ...m, item: JSON.parse(m.item), party: m.party ? JSON.parse(m.party) : null, act_label: R.ACTS[m.act], n: m.seq ? `${R.BOOKS[m.book]} ${m.seq}` : '', book_label: m.book ? R.BOOKS[m.book] : '' }))
      .filter(m => (!cls || m.item.class === cls) && (!q || [m.party?.name, m.party?.nif, m.item.make, m.item.model, m.item.serial, m.item.calibre, m.invoice].some(v => t(v).toLocaleLowerCase('pt').includes(q))))
  }
  // Saldo de cada munição depois de cada movimento, contado desde o primeiro registo (não só no período pedido).
  // Mesma ordem do stock: data e, no mesmo dia, ordem de gravação. Os anulados não contam nem têm saldo.
  withBalance(rows) {
    const ids = [...new Set(rows.filter(m => m.ammo_id).map(m => m.ammo_id))];
    if (!ids.length) return rows;
    const after = new Map(), sum = new Map();
    for (const m of this.all(`SELECT id, ammo_id, delta FROM movements WHERE ammo_id IN (${ids.map(() => '?').join(',')}) AND void_at IS NULL ORDER BY date, id`, ...ids))
      after.set(m.id, sum.set(m.ammo_id, (sum.get(m.ammo_id) || 0) + m.delta).get(m.ammo_id));
    return rows.map(m => (m.ammo_id ? { ...m, balance: after.get(m.id) ?? null } : m));
  }
  // Documento H: dados para preencher (compra de arma a particular, não anulada)
  docHData(id) {
    const m = this.register({ voided: true }).find(x => x.id === id) || fail('Registo não encontrado.');
    if (m.act !== 'COMPRA' || !m.weapon_id || m.party?.kind !== 'particular') fail('O Documento H só se preenche nas compras de armas a particulares.');
    if (m.void_at) fail('Este registo foi anulado.');
    return { shop: this.getShop(), d: this.getDoc(m.doc_id), m };
  }
  // Guarda o Documento H preenchido no processo da arma, no lugar do anterior do mesmo registo
  keepDocH(m, name, data) {
    const kind = 'Documento H (preenchido pela app)';
    return this.tx(() => {
      this.run('DELETE FROM attachments WHERE weapon_id=? AND movement_id=? AND kind=? AND profile_id=?', m.weapon_id, m.id, kind, this.p);
      return this.addAttachment({ weapon_id: m.weapon_id, movement_id: m.id, kind, name, data });
    });
  }
  getDoc(id) {
    const d = this.one('SELECT * FROM docs WHERE id=? AND profile_id=?', id, this.p) || fail('Documento não encontrado.');
    return { ...d, party: d.party ? JSON.parse(d.party) : null, lines: this.register({ doc_id: id, voided: true }) };
  }
  stockAt(date) {
    const rows = this.all('SELECT * FROM movements WHERE profile_id=? AND void_at IS NULL AND date<=? ORDER BY date, id', this.p, date);
    const w = new Map(), a = new Map();
    for (const m of rows) {
      const it = JSON.parse(m.item);
      if (m.weapon_id) {
        if (m.act === 'DESATIVACAO') it.class = 'G';
        if (m.delta > 0 || m.act === 'DESATIVACAO') w.set(m.weapon_id, { ...it, where: 'Stock' });
        else if (m.act === 'REP_ENT') w.set(m.weapon_id, { ...it, where: 'Oficina (de cliente)' });
        else if (m.act === 'GUARDA_ENT') w.set(m.weapon_id, { ...it, where: 'Guarda (de cliente)' });
        else w.delete(m.weapon_id);
      } else { const x = a.get(m.ammo_id) || { ...it, qty: 0 }; x.qty += m.delta; a.set(m.ammo_id, x); }
    }
    const by = (x, y) => R.CLASSES.indexOf(x.class) - R.CLASSES.indexOf(y.class) || x.make.localeCompare(y.make);
    return { date, weapons: [...w.values()].sort(by), ammo: [...a.values()].filter(x => x.qty).sort(by) };
  }
  pspList({ done = false } = {}) {
    return this.all(`SELECT * FROM docs d WHERE profile_id=? AND psp_due IS NOT NULL AND psp_done IS ${done ? 'NOT' : ''} NULL
      AND EXISTS(SELECT 1 FROM movements m WHERE m.doc_id=d.id AND m.weapon_id IS NOT NULL AND m.void_at IS NULL) ORDER BY psp_due`, this.p)
      .map(d => ({ ...d, party: JSON.parse(d.party), lines: this.register({ doc_id: d.id }).filter(m => m.weapon_id) }));
  }
  pspDone({ id, date, ref }) {
    if (!R.validDate(date) || date > R.today()) fail('Indique uma data de entrega válida.');
    this.run('UPDATE docs SET psp_done=?, psp_ref=? WHERE id=? AND profile_id=?', date, orNull(ref), id, this.p);
  }
  pspUndo({ id }) { this.run('UPDATE docs SET psp_done=NULL, psp_ref=NULL WHERE id=? AND profile_id=?', id, this.p); }
  dashboard() {
    const d = R.today(), shop = this.getShop(), soon = R.addDays(d, 60);
    const ammo = this.listAmmo();
    return {
      shop, today: d, weapons: this.one("SELECT COUNT(*) n FROM weapons WHERE profile_id=? AND status='stock'", this.p).n,
      rounds: ammo.reduce((s, a) => s + a.stock, 0),
      held: this.one("SELECT COUNT(*) n FROM weapons WHERE profile_id=? AND status IN('oficina','guarda')", this.p).n,
      psp: this.pspList(), low: ammo.filter(a => a.min_stock && a.stock <= a.min_stock),
      // Documentos de clientes a caducar (até 2 meses) ou caducados há menos de 30 dias
      licences: this.listParties({ alerts: true }).filter(p => p.kind === 'particular').flatMap(p => [
        ...p.licences.map(l => ({ party_id: p.id, name: p.name, phone: p.phone, doc: `Licença ${l.type} n.º ${l.number}`, valid_until: l.valid_until, alert: l.alert })),
        ...(p.hunter_no ? [{ party_id: p.id, name: p.name, phone: p.phone, doc: `Carta de caçador n.º ${p.hunter_no}`, valid_until: p.hunter_valid, alert: p.hunter_alert }] : [])])
        .filter(x => x.alert?.level && x.alert.days >= -30).sort((a, b) => a.valid_until.localeCompare(b.valid_until)),
      alvara: shop.alvara_valid && shop.alvara_valid <= R.addDays(d, 180) ? shop.alvara_valid : null,
      recent: this.register({ voided: true }).slice(-8).reverse(),
    };
  }
}
module.exports = { Service, UserError };
