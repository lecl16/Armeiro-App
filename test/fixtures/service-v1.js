const R = require('../../src/core/rules');
const now = () => new Date().toISOString();
const t = v => (v === undefined || v === null ? '' : String(v)).trim();
const orNull = v => t(v) || null;
const norm = s => t(s).toUpperCase().replace(/\s+/g, '');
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
  constructor(db) { this.db = db; }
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
  getShop() { return JSON.parse(this.setting('shop') || '{"auth_classes":["B","B1"]}'); }
  saveShop(s) {
    if (!t(s.name)) fail('Indique o nome da loja.');
    if (t(s.nif) && !R.validNif(t(s.nif))) fail('O NIF da loja não é válido.');
    if (t(s.alvara_valid) && !R.validDate(s.alvara_valid)) fail('Validade do alvará inválida.');
    const o = {};
    for (const k of ['name', 'nif', 'address', 'phone', 'alvara', 'alvara_type', 'alvara_valid']) o[k] = t(s[k]);
    o.auth_classes = (s.auth_classes || []).filter(c => R.CLASSES.includes(c));
    this.setSetting('shop', JSON.stringify(o));
  }

  // ---- Clientes e fornecedores
  listParties({ search = '', all = false } = {}) {
    const q = t(search).toLocaleLowerCase('pt');
    return this.all('SELECT * FROM parties ORDER BY name COLLATE NOCASE')
      .filter(p => (all || p.active) && (!q || [p.name, p.nif, p.doc_no, p.phone, p.alvara].some(x => t(x).toLocaleLowerCase('pt').includes(q))))
      .map(p => ({ ...p, licences: this.all('SELECT * FROM licences WHERE party_id=? ORDER BY valid_until', p.id) }));
  }
  getParty(id) {
    const p = this.one('SELECT * FROM parties WHERE id=?', id) || fail('Cliente não encontrado.');
    p.licences = this.all('SELECT * FROM licences WHERE party_id=? ORDER BY valid_until', id);
    p.history = this.register({ party_id: id, voided: true });
    return p;
  }
  saveParty(p) {
    if (!t(p.name)) fail('Indique o nome.');
    if (!['particular', 'armeiro', 'empresa'].includes(p.kind)) fail('Indique o tipo de cliente/fornecedor.');
    if (t(p.nif) && p.kind === 'particular' && !R.validNif(t(p.nif))) fail('O NIF não é válido. Confirme os 9 algarismos.');
    for (const [k, l] of [['doc_valid', 'Validade do documento'], ['birth', 'Data de nascimento'], ['alvara_valid', 'Validade do alvará']])
      if (t(p[k]) && !R.validDate(t(p[k]))) fail(`${l}: data inválida.`);
    const o = { kind: p.kind, name: t(p.name) };
    for (const k of ['nif', 'doc_type', 'doc_no', 'doc_valid', 'birth', 'address', 'phone', 'email', 'alvara', 'alvara_type', 'alvara_valid', 'notes']) o[k] = orNull(p[k]);
    for (const k of ['nif', 'doc_no'])
      if (o[k] && this.all(`SELECT id,${k} v FROM parties WHERE ${k} IS NOT NULL`).some(x => x.id !== Number(p.id) && norm(x.v) === norm(o[k])))
        fail(`Já existe uma ficha com o mesmo ${k === 'nif' ? 'NIF' : 'n.º de documento'}.`);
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
    return this.all('SELECT * FROM weapons ORDER BY make COLLATE NOCASE, model COLLATE NOCASE, id')
      .filter(w => w.status !== 'novo' && (!status || w.status === status) &&
        (!q || [w.make, w.model, w.serial, w.calibre, w.type, w.livrete].some(x => t(x).toLocaleLowerCase('pt').includes(q))));
  }
  getWeapon(id) {
    const w = this.one('SELECT * FROM weapons WHERE id=?', id) || fail('Arma não encontrada.');
    w.history = this.register({ weapon_id: id, voided: true });
    return w;
  }
  saveWeapon(w) { // a identificação fica bloqueada; corrige-se anulando a entrada
    this.getWeapon(w.id);
    this.update('weapons', w.id, { livrete: orNull(w.livrete), notes: orNull(w.notes), price: money(w.price) });
  }
  weaponFrom(x, act) {
    const w = {};
    for (const k of ['class', 'type', 'make', 'model', 'calibre', 'serial', 'capacity', 'livrete', 'notes']) w[k] = orNull(x[k]);
    w.price = money(x.sale_price);
    if (!R.CLASSES.includes(w.class)) fail('Indique a classe da arma.');
    if (!w.make) fail('Indique o fabricante/marca da arma.');
    if (R.FIREARM.includes(w.class) && (!w.serial || !w.calibre || !w.model)) fail(`${w.make}: as armas das classes B, B1, C e D precisam de modelo, calibre e n.º de série.`);
    return w;
  }
  findWeapon(w) {
    return w.serial ? this.all('SELECT * FROM weapons').find(x => norm(x.serial) === norm(w.serial) && norm(x.make) === norm(w.make)) || null : null;
  }
  listAmmo({ search = '', all = false } = {}) {
    const q = t(search).toLocaleLowerCase('pt');
    return this.all(`SELECT a.*, COALESCE((SELECT SUM(delta) FROM movements m WHERE m.ammo_id=a.id AND void_at IS NULL),0) stock
      FROM ammo a ORDER BY make COLLATE NOCASE, calibre`)
      .filter(a => (all || a.active || a.stock) && (!q || [a.make, a.model, a.calibre].some(x => t(x).toLocaleLowerCase('pt').includes(q))));
  }
  saveAmmo(a) {
    const o = { class: t(a.class), make: t(a.make), model: orNull(a.model), calibre: t(a.calibre), min_stock: Number(a.min_stock || 0), price: money(a.price) };
    if (!R.CLASSES.includes(o.class)) fail('Indique a classe da munição.');
    if (!o.make || !o.calibre) fail('Indique o fabricante e o calibre.');
    if (!Number.isSafeInteger(o.min_stock) || o.min_stock < 0) fail('Stock mínimo inválido.');
    const same = x => ['class', 'make', 'model', 'calibre'].every(k => norm(x[k]) === norm(o[k]));
    if (this.all('SELECT * FROM ammo').some(x => x.id !== Number(a.id) && same(x))) fail('Esta munição já existe na lista.');
    if (!a.id) return this.insert('ammo', o);
    const cur = this.one('SELECT * FROM ammo WHERE id=?', a.id) || fail('Munição não encontrada.');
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
          const a = this.one('SELECT * FROM ammo WHERE id=?', Number(l.ammo_id)) || fail('Escolha a munição.');
          if (!posInt(l.qty)) fail(`${a.make} ${a.calibre}: a quantidade tem de ser um número inteiro maior que zero.`);
          if (R.OUT_ACTS.includes(act)) ammoOut.set(a.id, (ammoOut.get(a.id) || 0) + Number(l.qty));
          items.push({ l, class: a.class, ammo: a, qty: Number(l.qty), label: `${a.make} ${t(a.model)} ${a.calibre}`.replace(/\s+/g, ' ') });
        } else if (l.weapon_id) {
          const w = this.one('SELECT * FROM weapons WHERE id=?', Number(l.weapon_id)) || fail('Arma não encontrada.');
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
        if (recent + g.qty > limit) warnings.push(`Munições ${name}: com as compras dos últimos 30 dias, o cliente soma ${recent + g.qty} (limite de detenção: ${limit}).`);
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
      const doc = this.insert('docs', { act: p.act, date: p.date, party_id: x ? x.id : null, party: x ? JSON.stringify(x) : null, invoice: orNull(p.invoice),
        licence: lic.join('; ') || null, psp_due: declaration ? R.addDays(p.date, R.DECLARATION_DAYS) : null, notes: notes || null, created: now() });
      for (const i of c.items) this.line(doc, p, i);
      return { doc_id: doc, declaration: this.hasDeclaration(p.act, c.items) };
    });
  }
  hasDeclaration(act, items) { return ['VENDA', 'CEDENCIA', 'COMPRA'].includes(act) && items.some(i => !i.ammo && R.FIREARM.includes(i.class)); }
  line(doc, p, i) {
    const { act } = p; let w = i.weapon, prev = null, id = null;
    if (!i.ammo) {
      if (!w) {
        if (i.old) { // a mesma arma voltou: mantém o histórico
          prev = i.old.status; id = i.old.id;
          this.update('weapons', id, i.nw);
          w = { ...i.old, ...i.nw };
        } else { prev = 'novo'; id = this.insert('weapons', i.nw); w = i.nw; }
      } else { prev = w.status; id = w.id; }
      const st = act === 'REP_ENT' ? 'oficina' : act === 'GUARDA_ENT' ? 'guarda' : ['REP_SAI', 'GUARDA_SAI'].includes(act) ? 'devolvida'
        : R.OUT_ACTS.includes(act) ? 'saiu' : 'stock';
      this.update('weapons', id, act === 'DESATIVACAO' ? { class: 'G', status: 'stock' } : { status: st });
    }
    const s = i.ammo || w, item = {};
    for (const k of ['class', 'type', 'make', 'model', 'calibre', 'serial', 'capacity', 'livrete']) item[k] = s[k] ?? null;
    if (i.old) item.before = { class: i.old.class, type: i.old.type, make: i.old.make, model: i.old.model, calibre: i.old.calibre, serial: i.old.serial, capacity: i.old.capacity, livrete: i.old.livrete };
    this.insert('movements', { doc_id: doc, date: p.date, act, weapon_id: id, ammo_id: i.ammo ? i.ammo.id : null, item: JSON.stringify(item), qty: i.qty,
      delta: R.IN_ACTS.includes(act) ? i.qty : R.OUT_ACTS.includes(act) ? -i.qty : 0, price: money(i.l.price), auth: orNull(i.l.auth),
      weapon_livrete: orNull(i.l.weapon_livrete), prev_status: prev, created: now() });
  }
  voidMovement({ id, reason }) {
    if (!t(reason)) fail('Escreva o motivo da anulação.');
    this.tx(() => {
      const m = this.one('SELECT * FROM movements WHERE id=?', id) || fail('Registo não encontrado.');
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
  register({ from, to, act, kind, cls, search, party_id, weapon_id, doc_id, voided } = {}) {
    const c = ['1=1'], a = [];
    const add = (s, v) => { c.push(s); a.push(v); };
    if (from) add('m.date>=?', from); if (to) add('m.date<=?', to); if (act) add('m.act=?', act);
    if (party_id) add('d.party_id=?', party_id); if (weapon_id) add('m.weapon_id=?', weapon_id); if (doc_id) add('m.doc_id=?', doc_id);
    if (kind === 'arma') c.push('m.weapon_id IS NOT NULL'); if (kind === 'municao') c.push('m.ammo_id IS NOT NULL');
    if (!voided) c.push('m.void_at IS NULL');
    const q = t(search).toLocaleLowerCase('pt');
    return this.all(`SELECT m.*, d.party, d.invoice, d.licence, d.notes, d.psp_due, d.psp_done, d.psp_ref FROM movements m JOIN docs d ON d.id=m.doc_id
      WHERE ${c.join(' AND ')} ORDER BY m.date, m.id`, ...a)
      .map(m => ({ ...m, item: JSON.parse(m.item), party: m.party ? JSON.parse(m.party) : null, act_label: R.ACTS[m.act], n: m.id }))
      .filter(m => (!cls || m.item.class === cls) && (!q || [m.party?.name, m.party?.nif, m.item.make, m.item.model, m.item.serial, m.item.calibre, m.invoice].some(v => t(v).toLocaleLowerCase('pt').includes(q))));
  }
  getDoc(id) {
    const d = this.one('SELECT * FROM docs WHERE id=?', id) || fail('Documento não encontrado.');
    return { ...d, party: d.party ? JSON.parse(d.party) : null, lines: this.register({ doc_id: id, voided: true }) };
  }
  stockAt(date) {
    const rows = this.all('SELECT * FROM movements WHERE void_at IS NULL AND date<=? ORDER BY date, id', date);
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
    return this.all(`SELECT * FROM docs d WHERE psp_due IS NOT NULL AND psp_done IS ${done ? 'NOT' : ''} NULL
      AND EXISTS(SELECT 1 FROM movements m WHERE m.doc_id=d.id AND m.weapon_id IS NOT NULL AND m.void_at IS NULL) ORDER BY psp_due`)
      .map(d => ({ ...d, party: JSON.parse(d.party), lines: this.register({ doc_id: d.id }).filter(m => m.weapon_id) }));
  }
  pspDone({ id, date, ref }) {
    if (!R.validDate(date) || date > R.today()) fail('Indique uma data de entrega válida.');
    this.run('UPDATE docs SET psp_done=?, psp_ref=? WHERE id=?', date, orNull(ref), id);
  }
  pspUndo({ id }) { this.run('UPDATE docs SET psp_done=NULL, psp_ref=NULL WHERE id=?', id); }
  dashboard() {
    const d = R.today(), shop = this.getShop(), soon = R.addDays(d, 60);
    const ammo = this.listAmmo();
    return {
      shop, today: d, weapons: this.one("SELECT COUNT(*) n FROM weapons WHERE status='stock'").n,
      rounds: ammo.reduce((s, a) => s + a.stock, 0),
      held: this.one("SELECT COUNT(*) n FROM weapons WHERE status IN('oficina','guarda')").n,
      psp: this.pspList(), low: ammo.filter(a => a.min_stock && a.stock <= a.min_stock),
      licences: this.all('SELECT l.*, p.name, p.phone FROM licences l JOIN parties p ON p.id=l.party_id WHERE p.active=1 AND l.valid_until<=? ORDER BY l.valid_until', soon).filter(l => l.valid_until >= R.addDays(d, -30)),
      alvara: shop.alvara_valid && shop.alvara_valid <= R.addDays(d, 180) ? shop.alvara_valid : null,
      recent: this.register({ voided: true }).slice(-8).reverse(),
    };
  }
}
module.exports = { Service, UserError };
