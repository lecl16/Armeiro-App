'use strict';
let S = {}, page = 'inicio', dirty = false;
const $ = (q, r = document) => r.querySelector(q);
// Criação de elementos só com texto (nunca innerHTML com dados)
function h(tag, a = {}, ...kids) {
  const [t, ...c] = tag.split('.'), e = document.createElement(t || 'div'); if (c.length) e.className = c.join(' ');
  for (const [k, v] of Object.entries(a || {})) if (v !== undefined && v !== null && v !== false) k.startsWith('on') ? e.addEventListener(k.slice(2), v) : ['value', 'checked', 'disabled', 'textContent'].includes(k) ? (e[k] = v) : e.setAttribute(k, v === true ? '' : v);
  e.append(...kids.flat(9).filter(x => x !== null && x !== undefined && x !== false)); return e;
}
class ApiError extends Error { constructor(r) { super(r.error); this.issues = r.issues; } }
async function call(n, a) { const r = await window.armeiro.call(n, a); if (!r.ok) throw new ApiError(r); return r.data; }
const dmy = s => (s ? s.slice(0, 10).split('-').reverse().join('/') : '');
const eur = c => (c === null || c === undefined ? '' : (c / 100).toLocaleString('pt-PT', { style: 'currency', currency: 'EUR' }));
const eurIn = c => (c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ','));
function cents(s) {
  s = String(s || '').replace(/[€\s\u00a0]/g, ''); if (!s) return null;
  if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ''); else if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error('Preço inválido: escreva, por exemplo, 1250,00'); return Math.round(Number(s) * 100);
}
const today = () => { const d = new Date(), p = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(tt); tt = setTimeout(() => (t.style.display = 'none'), 4000); }
const btn = (t, f, c = '') => h('button.b' + (c && '.' + c), { type: 'button', onclick: async e => { const b = e.currentTarget; b.disabled = true; try { await f(); } catch (x) { err(x); } finally { b.disabled = false; } } }, t);
const opts = (o, v) => o.map(x => { const [k, l] = Array.isArray(x) ? x : [x, x]; return h('option', { value: k, selected: String(k) === String(v ?? '') }, l); });
const inp = (label, o, k, a = {}) => h('label' + (a.wide ? '.w2' : ''), {}, label, a.opts ? h('select', { 'data-k': k, onchange: e => { o[k] = e.target.value; a.on?.(); } }, opts(a.opts, o[k]))
  : h(a.area ? 'textarea' : 'input', { 'data-k': k, type: a.area ? null : a.type || 'text', value: o[k] ?? '', disabled: a.dis, min: a.min, max: a.type === 'date' ? a.max || '2100-12-31' : null, placeholder: a.ph, list: a.list, oninput: e => { o[k] = e.target.value; a.on?.(); } }));
const alertBox = (l, c = '') => l.length ? h('div.al' + (c && '.' + c), { role: 'alert' }, l.length === 1 ? l[0] : h('ul', {}, l.map(x => h('li', {}, x)))) : null;
const tbl = (heads, rows, empty = 'Nada para mostrar.') => rows.length ? h('div.scroll', {}, h('table', {}, h('thead', {}, h('tr', {}, heads.map(x => h('th', {}, x)))), h('tbody', {}, rows))) : h('p.mut', {}, empty);
function dialog(title, body, foot, guard) {
  const d = $('#dlg'); d.replaceChildren(h('h1', {}, title), h('div', {}, body), h('div#df', {}));
  d.lastChild.className = 'foot'; d.lastChild.append(...foot.filter(Boolean)); d.oncancel = guard ? e => e.preventDefault() : null; if (!d.open) d.showModal(); d.scrollTop = 0;
}
const close = () => $('#dlg').close();
function err(x) { const l = x.issues || [x.message]; const d = $('#dlg'); if (d.open) { d.querySelector(':scope > .al')?.remove(); d.insertBefore(alertBox(l, 'e'), d.children[1]); d.scrollTop = 0; } else dialog(x.issues ? x.message : 'Atenção', alertBox(l, 'e'), [btn('Fechar', close, 'p')]); }
const ask = (title, text, yes) => new Promise(r => dialog(title, h('p', {}, text), [btn('Cancelar', () => { close(); r(false); }), btn(yes, () => { close(); r(true); }, 'p')], true));
const view = (title, ...b) => { const m = $('main'); m.replaceChildren(h('h1', {}, title), ...b.flat().filter(Boolean)); m.scrollTop = 0; };
let deb; const later = f => { clearTimeout(deb); deb = setTimeout(() => f().catch(err), 200); };

// ---- Navegação
const PAGES = [['inicio', 'Início'], ['venda', 'Nova venda'], ['compra', 'Nova compra'], ['armas', 'Armas'], ['municoes', 'Munições'], ['clientes', 'Clientes e fornecedores'], ['oficina', 'Oficina e guarda'], ['psp', 'Declarações PSP'], ['registo', 'Registo diário'], ['outros', 'Outras operações'], ['def', 'Definições']];
async function go(p) {
  if (dirty && !(await ask('Sair sem gravar?', 'Os dados que escreveu neste ecrã vão perder-se.', 'Sair sem gravar'))) return;
  dirty = false; page = p; shell();
  try { await { inicio, venda: () => operation('VENDA'), compra: () => operation('COMPRA'), armas, municoes, clientes, oficina, psp, registo, outros, def }[p](); } catch (e) { err(e); }
}
function shell() { $('#app').replaceChildren(h('nav', {}, h('b', {}, 'Armeiro'), PAGES.map(([k, l]) => h('button' + (k === page ? '.on' : ''), { 'data-p': k, onclick: () => go(k) }, l)), h('span.sp'), h('button', { onclick: async () => { await call('lock'); lock(); } }, 'Bloquear')), h('main')); }

async function inicio() {
  const d = await call('dashboard'), a = [], act = (t, l, f, c) => a.push(h('div.al' + (c || ''), {}, t, btn(l, f)));
  const late = d.psp.filter(x => x.psp_due < d.today);
  if (late.length) act(`${late.length} declaração(ões) à PSP fora do prazo de 15 dias.`, 'Ver', () => go('psp'), '.e');
  if (d.psp.length - late.length) act(`${d.psp.length - late.length} declaração(ões) por entregar à PSP. A próxima termina em ${dmy(d.psp.find(x => x.psp_due >= d.today).psp_due)}.`, 'Ver', () => go('psp'));
  if (d.alvara) act(`O alvará da loja ${d.alvara < d.today ? 'caducou' : 'caduca'} em ${dmy(d.alvara)}.`, 'Ver', () => go('def'), d.alvara < d.today ? '.e' : '');
  if (!d.shop.alvara) act('Falta o n.º de alvará da loja.', 'Preencher', () => go('def'));
  if (!d.backup.dir) act('As cópias de segurança só estão neste computador. Escolha uma pen ou um disco externo.', 'Escolher', () => go('def'));
  else if (d.backup.err) act('Não foi possível gravar a última cópia de segurança. A pen ou o disco está ligado?', 'Ver', () => go('def'), '.e');
  for (const x of d.low) act(`Stock baixo: ${x.make} ${x.model || ''} ${x.calibre} (${x.stock}).`, 'Ver', () => go('municoes'));
  view('Início', h('div.big', {}, btn('Nova venda', () => go('venda'), 'p'), btn('Nova compra', () => go('compra'), 'p'), btn('Clientes', () => go('clientes')), btn('Registo diário', () => go('registo'))),
    h('div.stat', {}, [[d.weapons, 'armas em stock'], [d.rounds.toLocaleString('pt-PT'), 'munições em stock'], [d.held, 'armas de clientes na loja']].map(([n, l]) => h('div', {}, h('b', {}, String(n)), l))),
    a.length ? [h('h2', {}, 'A precisar de atenção'), ...a] : [h('div.al.o', {}, 'Está tudo em dia.')],
    d.licences.length ? [h('h2', {}, 'Licenças de clientes a caducar'), tbl(['Cliente', 'Licença', 'Validade', 'Telefone'], d.licences.map(l => h('tr.c', { onclick: () => partyForm(l.party_id) }, h('td', {}, l.name), h('td', {}, `${l.type} n.º ${l.number}`), h('td' + (l.valid_until < d.today ? '.red' : ''), {}, dmy(l.valid_until)), h('td', {}, l.phone || ''))))] : null,
    h('h2', {}, 'Últimos registos'), regTable(d.recent));
}

// ---- Compra, venda e restantes operações
const isIn = a => ['STOCK_INICIAL', 'COMPRA', 'IMPORTACAO', 'TRANSF_ENT', 'ACERTO_MAIS', 'REP_ENT', 'GUARDA_ENT'].includes(a);
const noParty = a => ['STOCK_INICIAL', 'ACERTO_MAIS', 'ACERTO_MENOS', 'DESATIVACAO'].includes(a);
const armsOnly = a => /^(REP|GUARDA)_|DESATIVACAO/.test(a);
const toClient = a => ['VENDA', 'CEDENCIA'].includes(a);
function search(label, list, text, done, ph) {
  const box = h('div'), i = h('input', { placeholder: ph, autocomplete: 'off', 'aria-label': label });
  const show = () => { const q = i.value.toLocaleLowerCase('pt'); const r = list.filter(x => text(x).toLocaleLowerCase('pt').includes(q)).slice(0, 30); box.replaceChildren(...(r.length ? r.map(x => h('button', { type: 'button', onclick: () => done(x) }, text(x))) : [h('button', { type: 'button', disabled: true }, 'Nenhum resultado')])); };
  i.addEventListener('input', show); i.addEventListener('focus', show); const s = h('div.sug', {}, i, box);
  s.addEventListener('focusout', e => { if (!s.contains(e.relatedTarget)) setTimeout(() => box.replaceChildren(), 180); }); return h('label', {}, label, s);
}
const wText = w => `${w.make} ${w.model || ''} · ${w.calibre || ''} · n.º ${w.serial || '—'} · classe ${w.class}`;
const aText = a => `${a.make} ${a.model || ''} · ${a.calibre} · classe ${a.class} · stock ${a.stock}`;
const pText = p => `${p.name}${p.nif ? ' · NIF ' + p.nif : ''}${p.doc_no ? ' · ' + p.doc_no : ''}${p.alvara ? ' · alvará ' + p.alvara : ''}`;
async function operation(act, preset) {
  const o = { act, date: today(), lines: [], ...preset }, root = h('div'), msg = h('div', {}); let parties, weapons, ammo, party = null;
  const load = async () => { [parties, weapons, ammo] = [await call('listParties'), await call('listWeapons', { status: act === 'REP_SAI' ? 'oficina' : act === 'GUARDA_SAI' ? 'guarda' : 'stock' }), await call('listAmmo')]; if (o.party_id) party = parties.find(p => p.id === o.party_id); };
  const touch = () => { dirty = true; later(check); };
  const setParty = async id => { o.party_id = id; await load(); touch(); draw(); };
  let warn = [];
  async function check() {
    if (!msg.isConnected || !o.lines.length || !(o.party_id || noParty(act))) { msg.replaceChildren(); return; }
    const v = await call('validate', payload()); warn = v.warnings;
    msg.replaceChildren(...[alertBox(v.errors, 'e'), alertBox(v.warnings), warn.length && !v.errors.length ? inp('Justificação para continuar apesar dos avisos', o, 'override', { area: true }) : null, !v.errors.length && !warn.length ? h('div.al.o', {}, 'Tudo verificado. Pode gravar.') : null].filter(Boolean));
  }
  const payload = () => ({ ...o, lines: o.lines.map(l => ({ ...l, price: cents(l.price), weapon: l.weapon && { ...l.weapon, sale_price: cents(l.weapon.sale_price) } })) });
  const addLine = l => { o.lines.push(l); touch(); draw(); };
  function lineBox(l, i) {
    const top = t => h('div.lh', {}, t, btn('Retirar', () => { o.lines.splice(i, 1); touch(); draw(); }, 'r')), g = [];
    if (l.kind === 'municao') {
      const a = ammo.find(x => x.id === l.ammo_id);
      g.push(inp('Quantidade (munições, não caixas)', l, 'qty', { type: 'number', min: 1, on: touch }));
      if (!noParty(act)) g.push(inp('Preço total (€)', l, 'price', { ph: '0,00', on: touch }));
      if (toClient(act) && S.rules.firearm.includes(a.class) && party?.kind !== 'armeiro') g.push(inp('N.º do livrete da arma do cliente', l, 'weapon_livrete', { on: touch }), inp('Munições destas que o cliente já tem', l, 'declared', { type: 'number', min: 0, on: touch }));
      return h('div.line', {}, top(aText(a)), h('div.grid', {}, g));
    }
    if (l.weapon_id) {
      if (toClient(act) || /EXPORT|TRANSF/.test(act)) g.push(inp('Preço (€)', l, 'price', { ph: '0,00', on: touch }), inp('N.º autorização de compra', l, 'auth', { on: touch }));
      return h('div.line', {}, top(wText(weapons.find(x => x.id === l.weapon_id) || {})), h('div.grid', {}, g));
    }
    const w = l.weapon;
    return h('div.line', {}, top('Arma'), h('div.grid', {}, inp('Classe *', w, 'class', { opts: [['', 'Escolha…'], ...S.rules.classes], on: touch }), inp('Tipo (ex.: caçadeira)', w, 'type', { on: touch }), inp('Fabricante / marca *', w, 'make', { on: touch }), inp('Modelo', w, 'model', { on: touch }), inp('Calibre', w, 'calibre', { on: touch }), inp('N.º de série', w, 'serial', { on: touch }), inp('Capacidade', w, 'capacity', { on: touch }), inp('N.º do livrete', w, 'livrete', { on: touch }),
      act.endsWith('_ENT') && !act.startsWith('TRANSF') ? null : [noParty(act) ? null : inp('Preço de compra (€)', l, 'price', { on: touch }), inp('Preço de venda (€)', w, 'sale_price', { on: touch })], inp('N.º autorização / guia', l, 'auth', { on: touch })));
  }
  async function save() {
    clearTimeout(deb); let v; v = await call('validate', payload());
    if (!o.party_id && !noParty(act)) throw new Error('Escolha primeiro a pessoa ou empresa.');
    if (v.errors.length) { await check(); throw new ApiError({ error: 'Há dados a corrigir', issues: v.errors }); }
    if (v.warnings.length && !(o.override || '').trim()) { await check(); throw new ApiError({ error: 'Escreva a justificação', issues: v.warnings }); }
    if (toClient(act) && party.kind === 'particular') {
      const c = [{}, {}, {}], list = ['Vi o documento de identificação e confirmei que é o próprio.', 'Vi a licença, o livrete ou a autorização, e estão válidos.', 'Expliquei as regras de segurança, e o cliente não mostra sinais que obriguem a recusar a venda.'];
      const ok = await new Promise(r => dialog('Confirmar antes de gravar', [h('p', {}, `${S.rules.acts[act]} a ${party.name}. Depois de gravado, o registo não pode ser alterado, só anulado.`), list.map((t, i) => h('label.ck', {}, h('input', { type: 'checkbox', onchange: e => (c[i].v = e.target.checked) }), t))],
        [btn('Voltar', () => { close(); r(false); }), btn('Confirmar e gravar', () => { if (!c.every(x => x.v)) throw new Error('Marque as três confirmações.'); close(); r(true); }, 'p')], true));
      if (!ok) return; o.confirmed = true;
    } else if (!(await ask('Gravar no registo?', 'Depois de gravado, o registo não pode ser alterado, só anulado.', 'Gravar'))) return;
    const r = await call('record', payload()); dirty = false;
    dialog('Registo gravado', r.declaration ? h('p', {}, 'Imprima a declaração de compra e venda, em duplicado, para assinar.', toClient(act) ? ' A entrega à PSP fica na lista “Declarações PSP”, com prazo de 15 dias.' : '') : h('p', {}, 'O registo foi gravado com sucesso.'), [r.declaration ? btn('Abrir declaração (PDF)', () => call('declaration', { id: r.doc_id })) : null, btn('Concluir', () => { close(); go('inicio'); }, 'p')], true);
  }
  function draw() {
    const inn = isIn(act), kids = [];
    if (!noParty(act)) kids.push(h('h2', {}, inn && act !== 'REP_ENT' && act !== 'GUARDA_ENT' ? '1. A quem compra ou recebe?' : '1. Quem é o cliente?'),
      party ? h('div.line', {}, h('div.lh', {}, pText(party), h('span', {}, btn('Ver / editar ficha', () => partyForm(party.id, setParty)), ' ', btn('Trocar', () => { o.party_id = null; party = null; draw(); }))), party.licences.map(l => h('div' + (l.valid_until < o.date ? '.red' : '.mut'), {}, `Licença ${l.type} n.º ${l.number}: ${l.valid_until < o.date ? 'caducou' : 'válida até'} ${l.valid_until < o.date ? 'em ' : ''}${dmy(l.valid_until)}`)))
        : h('div.row', {}, h('div', { class: 'grow' }, search('Procurar por nome, NIF ou documento', parties, pText, p => setParty(p.id), 'Escreva para procurar…')), btn('+ Nova ficha', () => partyForm(null, setParty, { kind: inn && act !== 'REP_ENT' && act !== 'GUARDA_ENT' ? 'armeiro' : 'particular' }))));
    kids.push(h('h2', {}, (noParty(act) ? '1' : '2') + '. Armas e munições'), o.lines.map(lineBox), h('div.row', {}, inn ? btn('+ Arma', () => addLine({ kind: 'arma', weapon: {} })) : search('Juntar arma', weapons.filter(w => !o.lines.some(l => l.weapon_id === w.id)), wText, w => addLine({ kind: 'arma', weapon_id: w.id, price: eurIn(w.price) }), 'Marca, modelo ou n.º de série…'),
      armsOnly(act) ? null : search('Juntar munições', ammo, aText, a => addLine({ kind: 'municao', ammo_id: a.id, qty: '' }), 'Marca ou calibre…'), armsOnly(act) || !inn ? null : btn('+ Munição nova na lista', () => ammoForm({}, async id => { await load(); addLine({ kind: 'municao', ammo_id: id, qty: '' }); }))));
    const anyW = k => o.lines.some(l => l.weapon_id && k.includes(weapons.find(w => w.id === l.weapon_id)?.class));
    kids.push(h('h2', {}, (noParty(act) ? '2' : '3') + '. Dados do registo'), h('div.grid', {}, inp('Data', o, 'date', { type: 'date', max: today(), on: touch }), noParty(act) || armsOnly(act) ? null : inp('N.º da fatura', o, 'invoice', { on: touch }),
      toClient(act) && anyW(['C', 'D']) ? inp('Armas C/D que o cliente já tem', o, 'declared_weapons', { type: 'number', min: 0, on: touch }) : null, toClient(act) && anyW(['B', 'B1']) ? inp('Armas B/B1 que o cliente já tem', o, 'declared_weapons_b', { type: 'number', min: 0, on: touch }) : null,
      toClient(act) && o.lines.some(l => l.kind === 'municao') ? inp('Aut. especial PSP (se exceder limite)', o, 'special_auth', { on: touch }) : null,
      inp(/ACERTO|DESATIV|GUARDA_ENT/.test(act) ? 'Motivo (obrigatório)' : 'Observações', o, 'notes', { wide: true, on: touch })), h('p', {}), msg, h('div.row', {}, btn('Gravar ' + S.rules.acts[act].toLowerCase(), save, 'p')));
    root.replaceChildren(...kids.flat(3).filter(Boolean)); later(check);
  }
  await load(); view(act === 'VENDA' ? 'Nova venda' : act === 'COMPRA' ? 'Nova compra' : S.rules.acts[act], root); draw();
}
function outros() { view('Outras operações', h('p.mut', {}, 'Para compras e vendas normais, use “Nova venda” e “Nova compra”.'), tbl(['Operação', 'Para que serve', ''], [['STOCK_INICIAL', 'Registar armas e munições que já tinha na loja ao começar a usar a app.'], ['ACERTO_MAIS', 'Acrescentar ao stock depois de uma contagem.'], ['ACERTO_MENOS', 'Retirar do stock (perda, dano, contagem).'], ['CEDENCIA', 'Ceder uma arma a um cliente sem ser venda.'], ['TRANSF_ENT', 'Receber por transferência de outro Estado-Membro ou armeiro.'], ['TRANSF_SAI', 'Enviar por transferência.'], ['IMPORTACAO', 'Entrada vinda de fora da União Europeia.'], ['EXPORTACAO', 'Saída para fora da União Europeia.'], ['DESATIVACAO', 'Registar a desativação de uma arma em stock (passa à classe G).']].map(([a, t]) => h('tr', {}, h('td', {}, S.rules.acts[a]), h('td', {}, t), h('td', {}, btn('Abrir', () => operation(a))))))); }

// ---- Listas
const ST = { stock: 'Em stock', saiu: 'Vendida / saiu', oficina: 'Na oficina', guarda: 'À guarda', devolvida: 'Devolvida' };
async function armas() {
  const f = { search: '', status: 'stock' }, out = h('div');
  const load = async () => { const l = await call('listWeapons', f); out.replaceChildren(h('p.mut', {}, `${l.length} arma(s)`), tbl(['Classe', 'Tipo', 'Marca e modelo', 'Calibre', 'N.º série', 'Livrete', 'Preço', 'Estado'], l.map(w => h('tr.c', { onclick: () => weaponForm(w.id, load).catch(err) }, [w.class, w.type, `${w.make} ${w.model || ''}`, w.calibre, w.serial, w.livrete, eur(w.price), ST[w.status]].map(x => h('td', {}, x || ''))))));};
  view('Armas', h('div.row', {}, inp('Procurar', f, 'search', { on: () => later(load), ph: 'Marca, modelo, n.º de série…' }), inp('Estado', f, 'status', { opts: [['', 'Todas'], ...Object.entries(ST)], on: () => later(load) }), btn('Stock em PDF', () => call('stockPdf', { date: today() })), btn('Stock em Excel', () => call('stockXlsx', { date: today() })), btn('Stock numa data…', stockDate)), out); await load();
}
function stockDate() { const o = { date: today() }; dialog('Stock numa data', inp('Data', o, 'date', { type: 'date', max: today() }), [btn('Fechar', close), btn('Excel', () => call('stockXlsx', o)), btn('PDF', () => call('stockPdf', o), 'p')]); }
async function weaponForm(id, done) {
  const w = await call('getWeapon', id), o = { id, livrete: w.livrete, notes: w.notes, price: eurIn(w.price) };
  dialog(`${w.make} ${w.model || ''}`, [h('p', {}, `Classe ${w.class} · ${w.type || ''} · ${w.calibre || ''} · n.º ${w.serial || '—'} · ${ST[w.status] || ''}`), h('p.mut', {}, 'A identificação da arma não pode ser alterada. Se tiver um erro, anule a entrada no registo diário e registe de novo.'), h('div.grid', {}, inp('N.º do livrete', o, 'livrete'), inp('Preço de venda (€)', o, 'price'), inp('Notas', o, 'notes', { wide: true })), h('h2', {}, 'Histórico'), regTable(w.history)], [btn('Fechar', close), btn('Gravar', async () => { await call('saveWeapon', { ...o, price: cents(o.price) }); close(); toast('Gravado.'); await done?.(); }, 'p')]);
}
async function municoes() {
  const f = { search: '', all: false }, out = h('div');
  const load = async () => { const l = await call('listAmmo', f); out.replaceChildren(tbl(['Classe', 'Fabricante', 'Modelo', 'Calibre', 'Stock', 'Mínimo', 'Preço', ''], l.map(a => h('tr.c', { onclick: () => ammoForm({ ...a, price: eurIn(a.price) }, load) }, [a.class, a.make, a.model, a.calibre].map(x => h('td', {}, x || '')), h('td.n' + (a.min_stock && a.stock <= a.min_stock ? '.red' : ''), {}, String(a.stock)), h('td.n', {}, String(a.min_stock || '')), h('td', {}, eur(a.price)), h('td', {}, a.active ? '' : 'Inativa'))))); };
  view('Munições', h('div.row', {}, inp('Procurar', f, 'search', { on: () => later(load), ph: 'Marca ou calibre…' }), btn('+ Nova munição', () => ammoForm({}, load), 'p'), btn('Mostrar / esconder inativas', () => { f.all = !f.all; return load(); })), h('p.mut', {}, 'As quantidades são em munições (unidades). O stock altera-se com compras, vendas e acertos.'), out); await load();
}
function ammoForm(a, done) {
  const o = { ...a }; dialog(a.id ? 'Munição' : 'Nova munição', h('div.grid', {}, inp('Classe *', o, 'class', { opts: [['', 'Escolha…'], ...S.rules.classes] }), inp('Fabricante *', o, 'make'), inp('Modelo / carga', o, 'model'), inp('Calibre *', o, 'calibre'), inp('Avisar se o stock baixar de', o, 'min_stock', { type: 'number', min: 0 }), inp('Preço de venda (€)', o, 'price'), a.id ? inp('Estado', o, 'active', { opts: [[1, 'Ativa'], [0, 'Inativa']] }) : null), [btn('Cancelar', close), btn('Gravar', async () => { const id = await call('saveAmmo', { ...o, active: Number(o.active ?? 1), price: cents(o.price) }); close(); toast('Gravado.'); await done?.(id); }, 'p')]);
}
async function clientes() {
  const f = { search: '', all: false }, out = h('div'), K = { particular: 'Particular', armeiro: 'Armeiro / fornecedor', empresa: 'Empresa / entidade' };
  const load = async () => { const l = await call('listParties', f), d = today(); out.replaceChildren(tbl(['Nome', 'Tipo', 'NIF', 'Telefone', 'Licenças / alvará'], l.map(p => h('tr.c', { onclick: () => partyForm(p.id, load).catch(err) }, h('td', {}, p.name + (p.active ? '' : ' (inativo)')), h('td', {}, K[p.kind]), h('td', {}, p.nif || ''), h('td', {}, p.phone || ''), h('td', {}, p.licences.map(x => h('div' + (x.valid_until < d ? '.red' : ''), {}, `${x.type} até ${dmy(x.valid_until)}`)), p.alvara ? `Alvará ${p.alvara}` : ''))))); };
  view('Clientes e fornecedores', h('div.row', {}, inp('Procurar', f, 'search', { on: () => later(load), ph: 'Nome, NIF, documento…' }), btn('+ Nova ficha', () => partyForm(null, load), 'p'), btn('Mostrar / esconder inativos', () => { f.all = !f.all; return load(); })), out); await load();
}
async function partyForm(id, done, init) {
  const p = id ? await call('getParty', id) : { kind: 'particular', doc_type: 'Cartão de Cidadão', licences: [], ...init }; const body = h('div');
  const draw = () => { const part = p.kind === 'particular'; body.replaceChildren(...[h('div.grid', {}, inp('Tipo', p, 'kind', { opts: [['particular', 'Particular'], ['armeiro', 'Armeiro / fornecedor'], ['empresa', 'Empresa / entidade']], on: draw }), inp('Nome *', p, 'name', { wide: true }), inp('NIF', p, 'nif'), part ? [inp('Documento', p, 'doc_type', { opts: ['Cartão de Cidadão', 'Bilhete de Identidade', 'Título de residência', 'Passaporte', 'Outro'] }), inp('N.º do documento', p, 'doc_no'), inp('Validade do documento', p, 'doc_valid', { type: 'date' }), inp('Data de nascimento', p, 'birth', { type: 'date', max: today() })] : [inp('N.º de alvará', p, 'alvara'), inp('Tipo de alvará', p, 'alvara_type', { opts: [['', '—'], '1', '2', '3', '4', '5'] }), inp('Validade do alvará', p, 'alvara_valid', { type: 'date' })], inp('Morada', p, 'address', { wide: true }), inp('Telefone', p, 'phone'), inp('E-mail', p, 'email'), inp('Notas', p, 'notes', { wide: true }), id ? inp('Estado', p, 'active', { opts: [[1, 'Ativo'], [0, 'Inativo']] }) : null),
    part ? [h('h2', {}, 'Licenças'), p.licences.map((l, i) => h('div.row', {}, inp('Tipo', l, 'type', { opts: S.rules.licences }), inp('Número', l, 'number'), inp('Válida até', l, 'valid_until', { type: 'date' }), btn('Retirar', () => { p.licences.splice(i, 1); draw(); }, 'r'))), btn('+ Juntar licença', () => { p.licences.push({ type: 'C', number: '', valid_until: '' }); draw(); })] : null, p.history?.length ? [h('h2', {}, 'Histórico'), regTable(p.history)] : null].flat(3).filter(Boolean)); };
  draw(); dialog(id ? 'Ficha' : 'Nova ficha', body, [btn('Cancelar', close), btn('Gravar', async () => { const n = await call('saveParty', { ...p, active: Number(p.active ?? 1), history: undefined }); close(); toast('Ficha gravada.'); await done?.(n); }, 'p')], true);
}
async function oficina() {
  const l = [...await call('listWeapons', { status: 'oficina' }), ...await call('listWeapons', { status: 'guarda' })];
  const rows = []; for (const w of l) { const e = (await call('getWeapon', w.id)).history.filter(m => /^(REP|GUARDA)_ENT$/.test(m.act) && !m.void_at).at(-1); rows.push(h('tr', {}, [ST[w.status], `${w.make} ${w.model || ''}`, w.calibre, w.serial, e?.party?.name, dmy(e?.date)].map(x => h('td', {}, x || '')), h('td', {}, btn('Entregar ao dono', () => operation(w.status === 'oficina' ? 'REP_SAI' : 'GUARDA_SAI', { party_id: e?.party?.id, lines: [{ kind: 'arma', weapon_id: w.id }] }))))); }
  view('Oficina e guarda', h('div.row', {}, btn('Receber para reparação', () => operation('REP_ENT'), 'p'), btn('Receber para guarda', () => operation('GUARDA_ENT'), 'p')), tbl(['Motivo', 'Arma', 'Calibre', 'N.º série', 'Dono', 'Entrada', ''], rows, 'Não há armas de clientes na loja.'));
}
async function psp() {
  const draw = async done => { const l = await call('pspList', { done }), d = today();
    view('Declarações PSP', h('p.mut', {}, 'O vendedor entrega a declaração de compra e venda na plataforma da PSP no prazo de 15 dias (art. 31.º). A app não envia nada: entregue-a na plataforma e marque aqui.'), h('div.row', {}, btn('Por entregar', () => draw(false), done ? '' : 'p'), btn('Entregues', () => draw(true), done ? 'p' : '')), tbl(['Venda', 'Cliente', 'Arma', done ? 'Entregue' : 'Prazo', ''], l.map(x => h('tr', {}, h('td', {}, dmy(x.date)), h('td', {}, x.party.name), h('td', {}, x.lines.map(m => h('div', {}, `${m.item.make} ${m.item.model || ''} n.º ${m.item.serial || '—'}`))), h('td' + (!done && x.psp_due < d ? '.red' : ''), {}, done ? `${dmy(x.psp_done)} ${x.psp_ref || ''}` : dmy(x.psp_due)), h('td', {}, btn('Declaração', () => call('declaration', { id: x.id })), ' ', done ? btn('Desmarcar', async () => { await call('pspUndo', { id: x.id }); await draw(done); }) : btn('Já entreguei', () => { const o = { id: x.id, date: d, ref: '' }; dialog('Declaração entregue', h('div.grid', {}, inp('Data de entrega', o, 'date', { type: 'date', max: d }), inp('N.º / referência (se houver)', o, 'ref')), [btn('Cancelar', close), btn('Gravar', async () => { await call('pspDone', o); close(); await draw(done); }, 'p')]); }, 'p')))), 'Não há declarações nesta lista.')); };
  await draw(false);
}
function regTable(rows, onVoid) { return tbl(['N.º', 'Data', 'Ato', 'Artigo', 'Qtd.', 'Pessoa', 'Fatura', ...(onVoid ? [''] : [])], rows.map(m => h('tr' + (m.void_at ? '.v' : ''), {}, [m.n, dmy(m.date), m.act_label, `[${m.item.class}] ${m.item.make} ${m.item.model || ''} ${m.item.calibre || ''} ${m.item.serial ? 'n.º ' + m.item.serial : ''}`, m.qty, m.party?.name, m.invoice].map(x => h('td', {}, String(x ?? ''))), onVoid ? h('td', {}, m.void_at ? `Anulado: ${m.void_reason}` : [btn('Anular', () => onVoid(m), 'r'), m.weapon_id && /VENDA|COMPRA|CEDENCIA/.test(m.act) && S.rules.firearm.includes(m.item.class) ? [' ', btn('Declaração', () => call('declaration', { id: m.doc_id }))] : null]) : null)), 'Ainda não há registos.'); }
async function registo() {
  const d = today(), f = { from: d.slice(0, 8) + '01', to: d, act: '', kind: '', cls: '', search: '' }, out = h('div');
  const load = async () => { const l = await call('register', { ...f, voided: true }); out.replaceChildren(h('p.mut', {}, `${l.length} registo(s)`), regTable(l.slice().reverse().slice(0, 500), m => { const o = {}; dialog('Anular registo n.º ' + m.n, [h('p', {}, 'O registo continua visível, marcado como anulado, e o stock é reposto.'), inp('Motivo *', o, 'reason')], [btn('Cancelar', close), btn('Anular registo', async () => { await call('voidMovement', { id: m.id, reason: o.reason }); close(); toast('Registo anulado.'); await load(); }, 'p')]); }), l.length > 500 ? h('p.mut', {}, 'São mostrados os 500 mais recentes. O PDF e o Excel incluem todos.') : ''); };
  const on = () => later(load);
  view('Registo diário', h('div.row', {}, inp('De', f, 'from', { type: 'date', on }), inp('Até', f, 'to', { type: 'date', on }), inp('Ato', f, 'act', { opts: [['', 'Todos'], ...Object.entries(S.rules.acts)], on }), inp('Artigo', f, 'kind', { opts: [['', 'Todos'], ['arma', 'Armas'], ['municao', 'Munições']], on }), inp('Classe', f, 'cls', { opts: [['', 'Todas'], ...S.rules.classes], on }), inp('Procurar', f, 'search', { on, ph: 'Nome, n.º de série, fatura…' })), h('div.row', {}, btn('Guardar em PDF', () => call('registerPdf', f), 'p'), btn('Guardar em Excel', () => call('registerXlsx', f))), out); await load();
}
async function def() {
  const s = (await call('state')).shop, b = await call('backupInfo'), pw = {};
  const ac = new Set(s.auth_classes || []);
  view('Definições', h('h2', {}, 'Dados da loja'), h('div.grid', {}, inp('Nome', s, 'name', { wide: true }), inp('NIF', s, 'nif'), inp('Telefone', s, 'phone'), inp('Morada', s, 'address', { wide: true }), inp('N.º de alvará', s, 'alvara'), inp('Tipo de alvará', s, 'alvara_type', { opts: [['', '—'], '1', '2', '3', '4', '5'] }), inp('Validade do alvará', s, 'alvara_valid', { type: 'date' })),
    h('p', {}, 'Exigir o n.º da autorização de compra para as classes:'), h('div.row', {}, S.rules.classes.map(c => h('label.ck', {}, h('input', { type: 'checkbox', checked: ac.has(c), onchange: e => e.target.checked ? ac.add(c) : ac.delete(c) }), c))), btn('Gravar dados da loja', async () => { await call('saveShop', { ...s, auth_classes: [...ac] }); toast('Gravado.'); }, 'p'),
    h('h2', {}, 'Cópias de segurança'), h('p', {}, 'A app faz uma cópia ao abrir e ao fechar. Guarde-as também numa pen ou num disco externo, para não perder os dados se o computador avariar.'), h('p.mut', {}, b.dir ? `Pasta externa: ${b.dir}. Última cópia: ${dmy(b.ok) || 'ainda nenhuma'}.` : 'Ainda não escolheu uma pasta externa.'), h('div.row', {}, btn('Escolher pasta externa', async () => { if (await call('backupDir')) await def(); }, 'p'), btn('Fazer cópia agora', async () => { if (await call('backup')) toast('Cópia gravada.'); }), btn('Ver cópias neste PC', () => call('openAuto')), btn('Repor uma cópia…', async () => { if (await ask('Repor uma cópia?', 'Os dados atuais serão substituídos pelos da cópia. A app guarda antes uma cópia dos dados atuais.', 'Continuar')) if (await call('restore')) location.reload(); }, 'r')),
    h('h2', {}, 'Exportar para Excel'), h('p', {}, 'Guarda num só ficheiro Excel todos os clientes, armas, munições, registos e declarações, para consultar ou arquivar.'), h('p.mut', {}, 'O ficheiro contém dados pessoais e não tem palavra-passe. Para recuperar tudo tal como estava, continue a usar as cópias de segurança acima.'), h('div.row', {}, btn('Exportar tudo para Excel', async () => { toast('A preparar o ficheiro…'); await new Promise(r => setTimeout(r, 100)); const f = await call('exportAll'); if (f) toast('Exportado para ' + f); }, 'p')),
    h('h2', {}, 'Importar de Excel ou CSV'), h('p.mut', {}, 'Importe primeiro para ver um teste: nada é gravado sem a sua confirmação.'), h('div.row', {}, btn('Armas em stock', () => importar('armas')), btn('Munições em stock', () => importar('municoes')), btn('Clientes', () => importar('clientes'))),
    h('h2', {}, 'Palavra-passe'), h('div.row', {}, inp('Atual', pw, 'old', { type: 'password' }), inp('Nova', pw, 'password', { type: 'password' }), btn('Alterar', async () => { await call('changePassword', pw); toast('Palavra-passe alterada.'); await def(); }), btn('Novo código de recuperação', async () => showCode(await call('newCode')))), h('p.mut', {}, 'Versão ' + S.version));
}
function showCode(c) { dialog('Código de recuperação', [h('p', {}, 'Escreva este código num papel e guarde-o fora do computador. Serve para entrar se esquecer a palavra-passe. Não volta a ser mostrado.'), h('div.code', {}, c)], [btn('Já guardei', close, 'p')], true); }
async function importar(kind) {
  const t = await call('importPick', { kind }); if (!t) return; const m = { ...t.map }, res = h('div');
  const p = commit => ({ kind, rows: t.rows, lines: t.lines, map: m, commit });
  const test = async () => { const r = await call('importRun', p(false)); res.replaceChildren(...[h('div.al.o', {}, `${r.ok} de ${t.rows.length} linha(s) prontas a importar.`), r.errors.length ? alertBox(r.errors.slice(0, 50).map(e => `Linha ${e.line} do ficheiro: ${e.message}`), 'e') : null, r.errors.length ? h('p.mut', {}, 'As linhas com erro não são importadas. Pode corrigi-las no ficheiro e importar depois.') : null, r.ok ? btn(`Importar ${r.ok} linha(s)`, async () => { const x = await call('importRun', p(true)); dialog('Importação concluída', h('p', {}, `${x.ok} linha(s) importadas. ${x.errors.length} ignoradas.`), [btn('Fechar', () => { close(); go('inicio'); }, 'p')]); }, 'p') : null].filter(Boolean)); };
  dialog('Importar ' + { armas: 'armas', municoes: 'munições', clientes: 'clientes' }[kind], [h('p', {}, `${t.sheet ? `Folha “${t.sheet}”: ` : ''}${t.rows.length} linha(s). Confirme a que coluna do ficheiro corresponde cada dado:`), h('div.grid', {}, t.fields.map(f => h('label', {}, f.label + (f.req ? ' *' : ''), h('select', { onchange: e => { e.target.value === '' ? delete m[f.key] : (m[f.key] = Number(e.target.value)); res.replaceChildren(); } }, opts([['', '— não existe —'], ...t.headers.map((x, i) => [i, x])], m[f.key]))))), h('p', {}), res], [btn('Cancelar', close), btn('Testar ficheiro', test, 'p')]);
}

// ---- Entrada
function lock() {
  if ($('#dlg').open) close(); const L = $('#lock'); L.className = 'on'; $('#app').inert = true; const o = {}, e = h('div');
  const form = (kids, f) => { const x = h('form', { onsubmit: async ev => { ev.preventDefault(); e.replaceChildren(); try { await f(); } catch (z) { e.replaceChildren(alertBox([z.message], 'e')); } } }, kids); L.replaceChildren(x); $('input', x)?.focus(); };
  const enter = async (c, first) => { L.className = ''; L.replaceChildren(); $('#app').inert = false; S = await call('state'); if (first || !$('main')) { shell(); await go('inicio'); } if (c) showCode(c); };
  const two = () => { if (o.password !== o.p2) throw new Error('As duas palavras-passe não são iguais.'); };
  const full = h('button.b.p', {}, 'Continuar');
  if (S.setup) return form([h('h1', {}, 'Bem-vindo ao Armeiro'), h('p', {}, 'Só é preciso fazer isto uma vez. Os restantes dados podem ser preenchidos depois, em Definições.'), h('div.grid', {}, inp('Nome da loja *', o, 'name', { wide: true }), inp('N.º de alvará', o, 'alvara'), inp('Validade do alvará', o, 'alvara_valid', { type: 'date' }), inp('Palavra-passe (6 ou mais) *', o, 'password', { type: 'password' }), inp('Repita a palavra-passe *', o, 'p2', { type: 'password' })), e, full, h('p', {}, h('a', { onclick: async () => { try { if (await call('restore')) location.reload(); } catch (x) { e.replaceChildren(alertBox([x.message], 'e')); } } }, 'Já tenho uma cópia de segurança'))], async () => { two(); await enter(await call('setup', { password: o.password, shop: { name: o.name, alvara: o.alvara, alvara_valid: o.alvara_valid, auth_classes: ['B', 'B1'] } }), true); });
  const login = () => form([h('h1', {}, 'Armeiro'), inp('Palavra-passe', o, 'password', { type: 'password' }), h('p', {}), e, h('button.b.p', {}, 'Entrar'), h('p', {}, h('a', { onclick: rec }, 'Esqueci-me da palavra-passe'))], async () => { await call('login', o); await enter(); });
  const rec = () => form([h('h1', {}, 'Recuperar acesso'), inp('Código de recuperação', o, 'code'), inp('Nova palavra-passe', o, 'password', { type: 'password' }), inp('Repita a palavra-passe', o, 'p2', { type: 'password' }), h('p', {}), e, full, h('p', {}, h('a', { onclick: login }, 'Voltar'))], async () => { two(); await enter(await call('recover', o)); });
  login();
}
let idle = Date.now(); for (const ev of ['mousemove', 'keydown', 'click']) addEventListener(ev, () => (idle = Date.now()));
setInterval(async () => { if (Date.now() - idle > 20 * 60000 && S.rules && !$('#lock').className && !$('#dlg').open) { await call('lock'); lock(); } }, 30000);
(async () => { S = await call('state'); if (S.unlocked) { shell(); await go('inicio'); } else lock(); })().catch(err);
