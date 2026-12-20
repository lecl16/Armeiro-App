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
let tt; // Com uma janela aberta, a notificação vai para dentro dela (senão fica atrás do fundo escuro). Recriada se a janela a tiver apagado.
function toast(m) { const t = $('#toast') || h('div', { id: 'toast', role: 'status', 'aria-live': 'polite' }), d = $('#dlg'), host = d.open ? d : document.body; if (t.parentNode !== host) host.append(t); t.textContent = m; t.style.display = 'block'; clearTimeout(tt); tt = setTimeout(() => (t.style.display = 'none'), 4000); }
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
const PAGES = [['inicio', 'Início'], ['venda', 'Nova venda'], ['compra', 'Nova compra'], ['armas', 'Armas'], ['municoes', 'Munições'], ['clientes', 'Clientes e fornecedores'], ['oficina', 'Oficina e guarda'], ['psp', 'Declarações PSP'], ['registo', 'Registos de Movimentos'], ['outros', 'Outras operações'], ['def', 'Definições']];
async function go(p) {
  if (dirty && !(await ask('Sair sem gravar?', 'Os dados que escreveu neste ecrã vão perder-se.', 'Sair sem gravar'))) return;
  dirty = false; page = p; shell();
  try { await { inicio, venda: () => operation('VENDA'), compra: () => operation('COMPRA'), armas, municoes, clientes, oficina, psp, registo, outros, def }[p](); } catch (e) { err(e); }
}
const profileName = () => S.shop?.profile || '';
function shell() { $('#app').replaceChildren(h('nav', {}, h('b', {}, 'Armeiro'), h('div.prof', {}, h('small', {}, 'Alvará ativo'), h('strong', { id: 'perfil' }, profileName()), S.profiles?.length > 1 ? h('button', { onclick: pickProfile }, 'Trocar de alvará') : null), PAGES.map(([k, l]) => h('button' + (k === page ? '.on' : ''), { 'data-p': k, onclick: () => go(k) }, l)), h('span.sp'), h('button', { onclick: async () => { await call('lock'); lock(); } }, 'Bloquear')), h('main')); }

async function pickProfile() {
  const l = await call('listProfiles');
  dialog('Trocar de alvará', [h('p', {}, 'As armas, munições e registos são de cada alvará. Os clientes e fornecedores são os mesmos em todos.'),
    tbl(['Alvará', 'N.º', ''], l.map(x => h('tr', {}, h('td', {}, x.profile), h('td', {}, x.alvara || ''), h('td', {}, x.current ? 'Em uso' : btn('Usar este', () => switchProfile(x.id), 'p')))))],
    [btn('Fechar', close)]);
}
async function switchProfile(id) {
  if (dirty && !(await ask('Sair sem gravar?', 'Os dados que escreveu neste ecrã vão perder-se.', 'Sair sem gravar'))) return;
  dirty = false; if ($('#dlg').open) close();
  await call('useProfile', { id }); S = await call('state'); page = 'inicio'; shell(); await go('inicio'); toast('Está agora a trabalhar no ' + profileName() + '.');
}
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
  view('Início', h('p.mut', {}, 'A trabalhar no ' + profileName() + (d.shop.name ? ' · ' + d.shop.name : '')), h('div.big', {}, btn('Nova venda', () => go('venda'), 'p'), btn('Nova compra', () => go('compra'), 'p'), btn('Clientes', () => go('clientes')), btn('Registos de Movimentos', () => go('registo'))),
    h('div.stat', {}, [[d.weapons, 'armas em stock'], [d.rounds.toLocaleString('pt-PT'), 'munições em stock'], [d.held, 'armas de clientes na loja']].map(([n, l]) => h('div', {}, h('b', {}, String(n)), l))),
    a.length ? [h('h2', {}, 'A precisar de atenção'), ...a] : [h('div.al.o', {}, 'Está tudo em dia.')],
    d.licences.length ? [h('h2', {}, 'Documentos de clientes a caducar'), LEGEND(), tbl(['Cliente', 'Documento', 'Validade', 'Telefone'], d.licences.map(l => h('tr.c', { onclick: () => partyForm(l.party_id) }, h('td', {}, l.name), h('td', {}, l.doc), h('td', {}, validity(l.valid_until, l.alert)), h('td', {}, l.phone || ''))))] : null,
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
// ---- Ficha da arma (pedido 5): campos comuns à compra e à ficha
const ctl = (o, k, label, a = {}) => a.opts ? h('select', { 'data-k': k, 'aria-label': label, onchange: e => { o[k] = e.target.value; a.on?.(); } }, opts(a.opts, o[k]))
  : h('input', { 'data-k': k, 'aria-label': label, type: 'text', value: o[k] ?? '', placeholder: a.ph, oninput: e => { o[k] = e.target.value; a.on?.(); } });
// Tipo e Subtipo: as opções do subtipo mudam com o tipo; um texto antigo que não está na lista continua visível
function kindFields(w, on) {
  const W = S.rules.weapon, sub = h('select', { 'data-k': 'type', onchange: e => { w.type = e.target.value; on?.(); } });
  const fill = () => {
    const l = W.category[w.category] || [], old = w.type && !l.includes(w.type) ? [[w.type, `${w.type} (texto antigo)`]] : [];
    sub.replaceChildren(...opts([['', w.category ? 'Escolha…' : 'Escolha primeiro o tipo'], ...old, ...l], w.type));
  };
  fill();
  return [inp('Tipo', w, 'category', { opts: [['', 'Escolha…'], ...Object.keys(W.category)], on: () => { if (!(W.category[w.category] || []).includes(w.type)) w.type = ''; fill(); on?.(); } }), h('label', {}, 'Subtipo', sub)];
}
const charField = (w, k, on) => (S.rules.weaponLists[k] ? inp(S.rules.weaponLists[k], w, k, { opts: [['', '—'], ...S.rules.weapon[k]], on }) : inp(S.rules.weaponText[k], w, k, { on }));
const charFields = (w, on) => ['length', 'action', 'ignition', 'loading', 'hammers', 'barrel_sets', 'shots', 'punches', 'active', 'voltage'].map(k => charField(w, k, on));
// Quadro editável (Número de arma, Canos e kits)
function rowsEditor(rows, cols, blank, add, on, fixed = []) {
  const box = h('div.rows');
  const draw = () => box.replaceChildren(h('div.scroll', {}, h('table', {}, h('thead', {}, h('tr', {}, cols.map(c => h('th', {}, c[0])), h('th'))),
    h('tbody', {}, fixed, rows.map((r, i) => h('tr', {}, cols.map(([l, k, a]) => h('td', {}, ctl(r, k, l, { ...a, on }))), h('td', {}, btn('Retirar', () => { rows.splice(i, 1); on?.(); draw(); }, 'r'))))))),
  btn(add, () => { rows.push({ ...blank }); on?.(); draw(); }));
  draw(); return box;
}
function tablesFields(w, on, serial) {
  w.idnums ||= []; w.kits ||= [];
  return [h('h3', {}, 'Número de arma'), serial === undefined ? h('p.mut', {}, 'O n.º de série é o número da arma. Acrescente aqui outros números marcados na arma, se houver.') : null,
    rowsEditor(w.idnums, [['Tipo', 'type', { ph: 'ex.: Corrediça' }], ['Número', 'number']], { type: '', number: '' }, '+ Acrescentar número', on,
      serial === undefined ? [] : [h('tr', {}, h('td', {}, 'Arma'), h('td', {}, serial || '—'), h('td'))]),
    h('h3', {}, 'Canos e kits'),
    rowsEditor(w.kits, [['Tipo', 'type', { ph: 'Cano' }], ['Classe', 'class', { opts: [['', '—'], ...S.rules.classes] }], ['N.º do cano', 'number'], ['Calibre', 'calibre'],
      ['Interior', 'bore', { opts: [['', '—'], ...S.rules.weapon.bore] }], ['Comprimento (cm)', 'length']], { type: 'Cano', class: '', number: '', calibre: '', bore: '', length: '' }, '+ Acrescentar cano ou kit', on)];
}
// Lista de sugestões do campo «Fabricante / marca» (o campo aceita qualquer texto)
function makesList(l) { const d = $('#marcas') || document.body.appendChild(h('datalist', { id: 'marcas' })); d.replaceChildren(...l.map(m => h('option', { value: m }))); }
const wText = w => `${w.make} ${w.model || ''} · ${w.calibre || ''} · n.º ${w.serial || '—'} · classe ${w.class}`;
const aText = a => `${a.make} ${a.model || ''} · ${a.calibre} · classe ${a.class} · stock ${a.stock}`;
const pText = p => `${p.name}${p.ext_id ? ' · ID ' + p.ext_id : ''}${p.nif ? ' · NIF ' + p.nif : ''}${p.doc_no ? ' · ' + p.doc_no : ''}${p.alvara ? ' · alvará ' + p.alvara : ''}`;
async function operation(act, preset) {
  const o = { act, date: today(), lines: [], ...preset }, root = h('div'), msg = h('div', {}); let parties, weapons, ammo, party = null;
  const load = async () => { makesList(await call('listMakes')); [parties, weapons, ammo] = [await call('listParties'), await call('listWeapons', { status: act === 'REP_SAI' ? 'oficina' : act === 'GUARDA_SAI' ? 'guarda' : 'stock' }), await call('listAmmo')]; if (o.party_id) party = parties.find(p => p.id === o.party_id); };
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
      const sell = toClient(act), auto = () => sell && a.price && !l.priceSet;
      let priceBox;
      g.push(inp('Quantidade (munições, não caixas)', l, 'qty', { type: 'number', min: 1, on: () => {
        if (auto()) { const q = Number(l.qty); l.price = Number.isSafeInteger(q) && q > 0 ? eurIn(Math.round(a.price * q)) : ''; priceBox.querySelector('input').value = l.price; }
        touch(); } }));
      if (!noParty(act)) g.push(priceBox = inp(sell ? 'Preço de venda total (€)' : act === 'COMPRA' ? 'Preço de compra total (€)' : 'Preço total (€)', l, 'price', { ph: sell && a.price ? `${eur(a.price)} por munição` : '0,00', on: () => { l.priceSet = true; touch(); } }));
      if (toClient(act) && S.rules.firearm.includes(a.class) && party?.kind !== 'armeiro') g.push(inp('N.º do livrete da arma do cliente', l, 'weapon_livrete', { on: touch }), inp('Munições destas que o cliente já tem', l, 'declared', { type: 'number', min: 0, on: touch }));
      return h('div.line', {}, top(aText(a)), h('div.grid', {}, g));
    }
    if (l.weapon_id) {
      if (toClient(act) || /EXPORT|TRANSF/.test(act)) g.push(inp(toClient(act) ? 'Preço de venda (€)' : 'Preço (€)', l, 'price', { ph: '0,00', on: touch }), inp('N.º autorização de compra', l, 'auth', { on: touch }));
      return h('div.line', {}, top(wText(weapons.find(x => x.id === l.weapon_id) || {})), h('div.grid', {}, g));
    }
    const w = l.weapon;
    return h('div.line', {}, top('Arma'), h('div.grid', {}, kindFields(w, touch), inp('Classe *', w, 'class', { opts: [['', 'Escolha…'], ...S.rules.classes], on: touch }), inp('Fabricante / marca *', w, 'make', { on: touch, list: 'marcas', ph: 'Escreva ou escolha da lista' }), inp('Modelo', w, 'model', { on: touch }), inp('Calibre', w, 'calibre', { on: touch }), inp('N.º de série', w, 'serial', { on: touch }), inp('N.º de canos', w, 'barrels', { type: 'number', min: 1, max: 20, on: touch }), inp('Capacidade', w, 'capacity', { on: touch }), inp('N.º do livrete', w, 'livrete', { on: touch }),
      act.endsWith('_ENT') && !act.startsWith('TRANSF') ? null : noParty(act) ? null : inp('Preço de compra (€)', l, 'price', { on: touch }), inp('N.º autorização / guia', l, 'auth', { on: touch })),
      h('details.more', { open: w.more_open, ontoggle: e => { w.more_open = e.target.open; } }, h('summary', {}, 'Mais características (opcional): funcionamento, percussão, canos e kits…'), h('div.grid', {}, charFields(w, touch)), tablesFields(w, touch)));
  }
  async function save() {
    clearTimeout(deb); let v; v = await call('validate', payload());
    if (!o.party_id && !noParty(act)) throw new Error('Escolha primeiro a pessoa ou empresa.');
    if (v.errors.length) { await check(); throw new ApiError({ error: 'Há dados a corrigir', issues: v.errors }); }
    if (v.warnings.length && !(o.override || '').trim()) { await check(); throw new ApiError({ error: 'Escreva a justificação', issues: v.warnings }); }
    if (toClient(act) && party.kind === 'particular') {
      const c = [{}, {}, {}], list = ['Vi o documento de identificação e confirmei que é o próprio.', 'Vi a licença, o livrete ou a autorização, e estão válidos.', 'Expliquei as regras de segurança, e o cliente não mostra sinais que obriguem a recusar a venda.'];
      const ok = await new Promise(r => dialog('Confirmar antes de gravar', [h('p', {}, `${S.rules.acts[act]} a ${party.name}, no ${profileName()}. Depois de gravado, o registo não pode ser alterado, só anulado.`), list.map((t, i) => h('label.ck', {}, h('input', { type: 'checkbox', onchange: e => (c[i].v = e.target.checked) }), t))],
        [btn('Voltar', () => { close(); r(false); }), btn('Confirmar e gravar', () => { if (!c.every(x => x.v)) throw new Error('Marque as três confirmações.'); close(); r(true); }, 'p')], true));
      if (!ok) return; o.confirmed = true;
    } else if (!(await ask('Gravar no registo?', `Vai ficar no registo do ${profileName()}. Depois de gravado, o registo não pode ser alterado, só anulado.`, 'Gravar'))) return;
    const r = await call('record', payload()); dirty = false;
    const nums = r.numbers.length ? [h('p', {}, 'Números atribuídos:'), tbl(['Número', 'Classe', 'Arma'], r.numbers.map(x => h('tr', {}, h('td', {}, h('strong', {}, `${x.label} ${x.seq}`), x.ref_seq ? ` (entrada ${x.ref_seq})` : ''), h('td', {}, x.class), h('td', {}, `${x.item.make} ${x.item.model || ''} n.º ${x.item.serial || '—'}`))))] : [];
    dialog('Registo gravado', [...nums, r.docH?.length ? h('p', {}, 'Compra a particular: preencha o Documento H. A app abre o modelo oficial da PSP já com os dados do vendedor, da loja e da arma. Complete no Word o que falta (profissão, naturalidade…), imprima e assine. Fica também guardado nos documentos da arma.') : r.declaration ? h('p', {}, 'Imprima a declaração de compra e venda, em duplicado, para assinar.', toClient(act) ? ' A entrega à PSP fica na lista “Declarações PSP”, com prazo de 15 dias.' : '') : h('p', {}, 'O registo foi gravado com sucesso.')], [r.declaration ? btn('Abrir declaração (PDF)', () => call('declaration', { id: r.doc_id })) : null, ...(r.docH || []).map(x => btn(r.docH.length > 1 ? `Documento H – ${x.label}` : 'Preencher Documento H', () => call('documentH', { id: x.id }))), btn('Concluir', () => { close(); go('inicio'); }, 'p')], true);
  }
  function draw() {
    const inn = isIn(act), kids = [];
    if (!noParty(act)) kids.push(h('h2', {}, inn && act !== 'REP_ENT' && act !== 'GUARDA_ENT' ? '1. A quem compra ou recebe?' : '1. Quem é o cliente?'),
      party ? h('div.line', {}, h('div.lh', {}, pText(party), h('span', {}, btn('Ver / editar ficha', () => partyForm(party.id, setParty)), ' ', btn('Trocar', () => { o.party_id = null; party = null; draw(); }))), party.licences.map(l => h('div' + (l.valid_until < o.date ? '.red' : '.mut'), {}, `Licença ${l.type} n.º ${l.number}: ${l.valid_until < o.date ? 'caducou' : 'válida até'} ${l.valid_until < o.date ? 'em ' : ''}${dmy(l.valid_until)}`)))
        : h('div.row', {}, h('div', { class: 'grow' }, search('Procurar por nome, NIF, documento ou ID', parties, pText, p => setParty(p.id), 'Escreva para procurar…')), btn('+ Nova ficha', () => partyForm(null, setParty, { kind: inn && act !== 'REP_ENT' && act !== 'GUARDA_ENT' ? 'armeiro' : 'particular' }))));
    kids.push(h('h2', {}, (noParty(act) ? '1' : '2') + '. Armas e munições'), o.lines.map(lineBox), h('div.row', {}, inn ? btn('+ Arma', () => addLine({ kind: 'arma', weapon: {} })) : search('Juntar arma', weapons.filter(w => !o.lines.some(l => l.weapon_id === w.id)), wText, w => addLine({ kind: 'arma', weapon_id: w.id, price: eurIn(w.price) }), 'Marca, modelo ou n.º de série…'),
      armsOnly(act) ? null : search('Juntar munições', ammo, aText, a => addLine({ kind: 'municao', ammo_id: a.id, qty: '' }), 'Marca ou calibre…'), armsOnly(act) || !inn ? null : btn('+ Munição nova na lista', () => ammoForm({ fromPurchase: true }, async id => { await load(); addLine({ kind: 'municao', ammo_id: id, qty: '' }); }))));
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
  const load = async () => { const l = await call('listWeapons', f); out.replaceChildren(h('p.mut', {}, `${l.length} arma(s)`), tbl(['N.º', 'Classe', 'Subtipo', 'Marca e modelo', 'Calibre', 'N.º série', 'Livrete', 'Preço', 'Estado', 'Anexos'], l.map(w => h('tr.c', { onclick: () => weaponForm(w.id, load).catch(err) }, [w.num, w.class, w.type, `${w.make} ${w.model || ''}`, w.calibre, w.serial, w.livrete, eur(w.price), ST[w.status], w.docs || ''].map(x => h('td', {}, x || ''))))));};
  view('Armas', h('div.row', {}, inp('Procurar', f, 'search', { on: () => later(load), ph: 'Marca, modelo, n.º de série…' }), inp('Estado', f, 'status', { opts: [['', 'Todas'], ...Object.entries(ST)], on: () => later(load) }), btn('Stock em PDF', () => call('stockPdf', { date: today() })), btn('Stock em Excel', () => call('stockXlsx', { date: today() })), btn('Stock numa data…', stockDate)), out); await load();
}
function stockDate() { const o = { date: today() }; dialog('Stock numa data', inp('Data', o, 'date', { type: 'date', max: today() }), [btn('Fechar', close), btn('Excel', () => call('stockXlsx', o)), btn('PDF', () => call('stockPdf', o), 'p')]); }
// Documentos anexados ao processo da arma (pedido 12)
const size = b => (b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1).replace('.', ',')} MB`);
function attachments(w) {
  const moves = w.history.filter(m => !m.void_at), o = { kind: '', movement_id: moves.at(-1)?.id ?? '' }, box = h('div');
  const draw = list => box.replaceChildren(tbl(['Tipo', 'Ficheiro', 'Movimento', 'Anexado em', ''], list.map(a => {
    const cell = h('div.acts');
    const normal = () => cell.replaceChildren(btn('Abrir', () => call('openAttachment', { id: a.id })), btn('Guardar cópia', () => call('saveAttachment', { id: a.id })),
      btn('Retirar', () => cell.replaceChildren(h('span', {}, 'Retirar este anexo? '), btn('Sim, retirar', async () => { await call('removeAttachment', { id: a.id }); toast('Anexo retirado.'); await reload(); }, 'r'), btn('Não', normal)), 'r'));
    normal();
    return h('tr', {}, h('td', {}, a.kind), h('td', {}, `${a.name} (${size(a.size)})`), h('td', {}, a.movement || 'Arma em geral'), h('td', {}, dmy(a.created.slice(0, 10))), h('td.acts-c', {}, cell));
  }), 'Ainda não há documentos anexados.'));
  const reload = async () => { $('#dlg > .al')?.remove(); draw((await call('getWeapon', w.id)).attachments); };
  draw(w.attachments);
  return [h('h2', {}, 'Documentos anexados'), h('p.mut', {}, 'Documento H assinado, cópias do Cartão de Cidadão, da LUPA, da carta de caçador, da autorização de compra, comprovativo de cofre ou de transmissão… PDF, imagens, Word ou Excel, até 25 MB cada. Pode escolher vários ficheiros de uma vez.'),
    h('div.grid', {}, inp('Tipo de documento *', o, 'kind', { opts: [['', 'Escolha…'], ...S.rules.attachKinds] }),
      inp('Movimento a que diz respeito', o, 'movement_id', { opts: [['', 'Arma em geral'], ...moves.map(m => [m.id, `${m.act_label} ${dmy(m.date)}${m.party ? ' – ' + m.party.name : ''}`])] }),
      h('div.end', {}, btn('Anexar ficheiros…', async () => {
        if (!o.kind) throw new Error('Escolha primeiro o tipo de documento.');
        const n = await call('attachFiles', { weapon_id: w.id, kind: o.kind, movement_id: o.movement_id ? Number(o.movement_id) : null });
        if (n) { toast(n === 1 ? 'Documento anexado.' : `${n} documentos anexados.`); await reload(); }
      }, 'p'))), box];
}
async function weaponForm(id, done) {
  const w = await call('getWeapon', id), o = { id, livrete: w.livrete, notes: w.notes, price: eurIn(w.price), barrels: w.barrels ?? '', category: w.category || '', type: w.type || '',
    idnums: w.idnums, kits: w.kits };
  for (const k of [...Object.keys(S.rules.weaponLists), ...Object.keys(S.rules.weaponText)]) o[k] = w[k] ?? '';
  const ro = (l, v) => h('label', {}, l, h('input', { value: v ?? '', disabled: true })), f = k => charField(o, k);
  dialog(`${w.make} ${w.model || ''}`, [h('p', {}, [`Classe ${w.class}`, w.type, w.calibre, `n.º ${w.serial || '—'}`, ST[w.status]].filter(Boolean).join(' · ')),
    h('h2', {}, 'Dados da arma'),
    h('div.grid', {}, inp('N.º do livrete', o, 'livrete'), kindFields(o), ro('Classe', w.class), ro('Marca', w.make), ro('Modelo', w.model), ro('Calibre', w.calibre),
      f('length'), f('action'), f('ignition'), f('loading'), f('hammers'), inp('N.º de canos', o, 'barrels', { type: 'number', min: 1, max: 20 }), f('barrel_sets'), f('shots'),
      f('punches'), f('active'), f('voltage'), ro('Capacidade', w.capacity)),
    h('p.mut', {}, 'A classe, a marca, o modelo, o calibre e o n.º de série não podem ser alterados: estão no registo. Se tiver um erro, anule a entrada em «Registos de Movimentos» e registe de novo.'),
    tablesFields(o, null, w.serial),
    h('h2', {}, 'Preço e notas'), h('div.grid', {}, inp('Preço de venda previsto (€)', o, 'price', { ph: 'Sugerido na venda' }), inp('Notas', o, 'notes', { wide: true })),
    attachments(w), h('h2', {}, 'Histórico'), regTable(w.history)],
  [btn('Fechar', close), btn('Gravar', async () => { await call('saveWeapon', { ...o, price: cents(o.price) }); close(); toast('Gravado.'); await done?.(); }, 'p')]);
}
async function municoes() {
  const f = { search: '', all: false }, out = h('div');
  const load = async () => { const l = await call('listAmmo', f); out.replaceChildren(tbl(['Classe', 'Fabricante', 'Modelo', 'Calibre', 'Stock', 'Mínimo', 'Preço por munição', ''], l.map(a => h('tr.c', { onclick: () => ammoForm({ ...a, price: eurIn(a.price) }, load) }, [a.class, a.make, a.model, a.calibre].map(x => h('td', {}, x || '')), h('td.n' + (a.min_stock && a.stock <= a.min_stock ? '.red' : ''), {}, String(a.stock)), h('td.n', {}, String(a.min_stock || '')), h('td', {}, eur(a.price)), h('td', {}, a.active ? '' : 'Inativa'))))); };
  view('Munições', h('div.row', {}, inp('Procurar', f, 'search', { on: () => later(load), ph: 'Marca ou calibre…' }), btn('+ Nova munição', () => ammoForm({}, load), 'p'), btn('Mostrar / esconder inativas', () => { f.all = !f.all; return load(); })), h('p.mut', {}, 'As quantidades são em munições (unidades). O stock altera-se com compras, vendas e acertos.'), out); await load();
}
function ammoForm(a, done) {
  const o = { ...a }; dialog(a.id ? 'Munição' : 'Nova munição', h('div.grid', {}, inp('Classe *', o, 'class', { opts: [['', 'Escolha…'], ...S.rules.classes] }), inp('Fabricante *', o, 'make'), inp('Modelo / carga', o, 'model'), inp('Calibre *', o, 'calibre'), inp('Avisar se o stock baixar de', o, 'min_stock', { type: 'number', min: 0 }), a.fromPurchase ? null : inp('Preço de venda por munição (€)', o, 'price', { ph: 'Sugerido na venda' }), a.id ? inp('Estado', o, 'active', { opts: [[1, 'Ativa'], [0, 'Inativa']] }) : null), [btn('Cancelar', close), btn('Gravar', async () => { const { fromPurchase, ...data } = o; const id = await call('saveAmmo', { ...data, active: Number(o.active ?? 1), price: cents(data.price) }); close(); toast('Gravado.'); await done?.(id); }, 'p')]);
}
// Data de validade com cor e texto (pedido 9): o texto diz o mesmo que a cor
function validity(date, a, prefix = '') {
  if (!date) return prefix ? h('div.mut', {}, prefix + ' sem validade') : '';
  const note = !a?.level ? '' : a.expired ? ' · caducou' : a.days === 0 ? ' · caduca hoje' : ` · caduca em ${a.days} dia${a.days === 1 ? '' : 's'}`;
  return h('div', {}, h('span.val' + (a?.level ? '.' + a.level : ''), { title: a?.level === 'red' ? 'Falta 1 mês ou menos' : a?.level === 'yellow' ? 'Faltam 2 meses ou menos' : '' }, (prefix ? prefix + ': ' : '') + dmy(date) + note));
}
const LEGEND = () => h('p.mut.legend', {}, h('span.val.yellow', {}, 'Amarelo'), ' faltam 2 meses ou menos · ', h('span.val.red', {}, 'Vermelho'), ' falta 1 mês ou menos, ou já caducou');
async function clientes() {
  const f = { search: '', all: false, alerts: false }, out = h('div'), K = { particular: 'Particular', armeiro: 'Armeiro / fornecedor', empresa: 'Empresa / entidade' };
  const load = async () => { const l = await call('listParties', f); out.replaceChildren(LEGEND(), tbl(['ID', 'Nome', 'Tipo', 'NIF', 'Telefone', 'Validade da LUPA / alvará', 'Validade da carta de caçador'], l.map(p => h('tr.c', { onclick: () => partyForm(p.id, load).catch(err) }, h('td', {}, p.ext_id || ''), h('td', {}, p.name + (p.active ? '' : ' (inativo)')), h('td', {}, K[p.kind]), h('td', {}, p.nif || ''), h('td', {}, p.phone || ''), h('td', {}, p.licences.map(x => validity(x.valid_until, x.alert, x.type)), p.alvara ? validity(p.alvara_valid, p.alvara_alert, 'Alvará ' + p.alvara) : ''), h('td', {}, p.hunter_no ? validity(p.hunter_valid, p.hunter_alert, 'N.º ' + p.hunter_no) : ''))), f.alerts ? 'Nenhum cliente com documentos a caducar.' : 'Nada para mostrar.')); };
  view('Clientes e fornecedores', h('div.row', {}, inp('Procurar', f, 'search', { on: () => later(load), ph: 'Nome, NIF, documento, ID…' }), btn('+ Nova ficha', () => partyForm(null, load), 'p'), btn('Mostrar / esconder inativos', () => { f.all = !f.all; return load(); }), h('label.ck', {}, h('input', { type: 'checkbox', 'data-k': 'alerts', onchange: e => { f.alerts = e.target.checked; load().catch(err); } }), 'Só com documentos a caducar')), out); await load();
}
async function partyForm(id, done, init) {
  const p = id ? await call('getParty', id) : { kind: 'particular', doc_type: 'Cartão de Cidadão', licences: [], ...init }; const body = h('div');
  const draw = () => { const part = p.kind === 'particular'; body.replaceChildren(...[h('div.grid', {}, inp('Tipo', p, 'kind', { opts: [['particular', 'Particular'], ['armeiro', 'Armeiro / fornecedor'], ['empresa', 'Empresa / entidade']], on: draw }), inp('Nome *', p, 'name', { wide: true }), inp('ID (programa de faturação)', p, 'ext_id', { ph: 'Para cruzar com a faturação' }), inp('NIF', p, 'nif'), part ? [inp('Documento', p, 'doc_type', { opts: ['Cartão de Cidadão', 'Bilhete de Identidade', 'Título de residência', 'Passaporte', 'Outro'] }), inp('N.º do documento', p, 'doc_no'), inp('Validade do documento', p, 'doc_valid', { type: 'date' }), inp('Data de nascimento', p, 'birth', { type: 'date', max: today() })] : [inp('N.º de alvará', p, 'alvara'), inp('Tipo de alvará', p, 'alvara_type', { opts: [['', '—'], '1', '2', '3', '4', '5'] }), inp('Validade do alvará', p, 'alvara_valid', { type: 'date' })], inp('Morada', p, 'address', { wide: true }), inp('Telefone', p, 'phone'), inp('E-mail', p, 'email'), inp('Notas', p, 'notes', { wide: true }), id ? inp('Estado', p, 'active', { opts: [[1, 'Ativo'], [0, 'Inativo']] }) : null),
    part ? [h('h2', {}, 'Carta de caçador'), h('div.grid', {}, inp('N.º da carta de caçador', p, 'hunter_no'), inp('Validade da carta de caçador', p, 'hunter_valid', { type: 'date' }))] : null,
    part ? [h('h2', {}, 'Licenças'), p.licences.map((l, i) => h('div.row', {}, inp('Tipo', l, 'type', { opts: S.rules.licences }), inp('Número', l, 'number'), inp('Válida até', l, 'valid_until', { type: 'date' }), btn('Retirar', () => { p.licences.splice(i, 1); draw(); }, 'r'))), btn('+ Juntar licença', () => { p.licences.push({ type: 'C', number: '', valid_until: '' }); draw(); })] : null, p.history?.length ? [h('h2', {}, 'Histórico (todos os alvarás)'), regTable(p.history, null, true)] : null].flat(3).filter(Boolean)); };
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
function regTable(rows, onVoid, showProfile) { return tbl([...(showProfile ? ['Alvará'] : []), 'N.º', 'Data', 'Ato', 'Artigo', 'Qtd.', 'Pessoa', 'Fatura', ...(onVoid ? [''] : [])], rows.map(m => h('tr' + (m.void_at ? '.v' : ''), {}, [...(showProfile ? [m.profile] : []), m.n + (m.ref_seq ? ` (entrada ${m.ref_seq})` : ''), dmy(m.date), m.act_label, `[${m.item.class}] ${m.item.make} ${m.item.model || ''} ${m.item.calibre || ''} ${m.item.serial ? 'n.º ' + m.item.serial : ''}`, m.qty, m.party?.name, m.invoice].map(x => h('td', {}, String(x ?? ''))), onVoid ? h('td.acts-c', {}, m.void_at ? `Anulado: ${m.void_reason}` : h('div.acts', {}, btn('Anular', () => onVoid(m), 'r'), m.weapon_id && /VENDA|CEDENCIA/.test(m.act) && S.rules.firearm.includes(m.item.class) ? btn('Declaração', () => call('declaration', { id: m.doc_id })) : null, m.weapon_id && m.act === 'COMPRA' && m.party?.kind === 'particular' ? btn('Documento H', () => call('documentH', { id: m.id })) : null, m.weapon_id ? btn('Documentos', () => weaponForm(m.weapon_id)) : null)) : null)), 'Ainda não há registos.'); }
async function registo() {
  const d = today(), f = { from: d.slice(0, 8) + '01', to: d, act: '', kind: '', cls: '', search: '' }, out = h('div');
  const load = async () => { const l = await call('register', { ...f, voided: true }); out.replaceChildren(h('p.mut', {}, `${l.length} registo(s)`), regTable(l.slice().reverse().slice(0, 500), m => { const o = {}; dialog('Anular registo' + (m.n ? ' – ' + m.n : ''), [h('p', {}, 'O registo continua visível, marcado como anulado, e o stock é reposto.'), inp('Motivo *', o, 'reason')], [btn('Cancelar', close), btn('Anular registo', async () => { await call('voidMovement', { id: m.id, reason: o.reason }); close(); toast('Registo anulado.'); await load(); }, 'p')]); }), l.length > 500 ? h('p.mut', {}, 'São mostrados os 500 mais recentes. O PDF e o Excel incluem todos.') : ''); };
  const on = () => later(load);
  view('Registos de Movimentos', h('div.row', {}, inp('De', f, 'from', { type: 'date', on }), inp('Até', f, 'to', { type: 'date', on }), inp('Ato', f, 'act', { opts: [['', 'Todos'], ...Object.entries(S.rules.acts)], on }), inp('Artigo', f, 'kind', { opts: [['', 'Todos'], ['arma', 'Armas'], ['municao', 'Munições']], on }), inp('Classe', f, 'cls', { opts: [['', 'Todas'], ...S.rules.classes], on }), inp('Procurar', f, 'search', { on, ph: 'Nome, n.º de série, fatura…' })), h('div.row', {}, btn('Guardar em PDF', () => call('registerPdf', f), 'p'), btn('Guardar em Excel', () => call('registerXlsx', f))), out); await load();
}
async function def() {
  const st = await call('state'), s = st.shop, b = await call('backupInfo'), pw = {};
  const ac = new Set(s.auth_classes || []);
  view('Definições', h('h2', {}, 'Alvarás'), h('p', {}, 'Cada alvará tem as suas armas, munições, registos e declarações. Os clientes e fornecedores são partilhados.'), tbl(['Alvará', 'N.º', 'Tipo', 'Validade', ''], st.profiles.map(x => h('tr', {}, h('td', {}, x.profile), h('td', {}, x.alvara || ''), h('td', {}, x.alvara_type || ''), h('td', {}, dmy(x.alvara_valid)), h('td', {}, x.current ? 'Em uso' : btn('Usar este', () => switchProfile(x.id)))))), h('div.row', {}, h('span'), btn('+ Novo alvará', () => newProfile(s))),
    h('h2', {}, 'Dados do alvará em uso'), h('div.grid', {}, inp('Nome do alvará na app', s, 'profile', { wide: true, ph: 'Ex.: Alvará 123 – Trofa' }), inp('Nome da loja / empresa', s, 'name', { wide: true }), inp('NIF', s, 'nif'), inp('Telefone', s, 'phone'), inp('Morada', s, 'address', { wide: true }), inp('N.º de alvará', s, 'alvara'), inp('Tipo de alvará', s, 'alvara_type', { opts: [['', '—'], '1', '2', '3', '4', '5'] }), inp('Validade do alvará', s, 'alvara_valid', { type: 'date' })),
    h('p', {}, 'Exigir o n.º da autorização de compra para as classes:'), h('div.row', {}, S.rules.classes.map(c => h('label.ck', {}, h('input', { type: 'checkbox', checked: ac.has(c), onchange: e => e.target.checked ? ac.add(c) : ac.delete(c) }), c))), btn('Gravar dados do alvará', async () => { await call('saveShop', { ...s, auth_classes: [...ac] }); S = await call('state'); $('#perfil').textContent = profileName(); toast('Gravado.'); }, 'p'),
    h('h2', {}, 'Numeração de entradas e saídas de armas'), h('p', {}, `Cada classe tem a sua numeração no ${profileName()}. Para continuar a partir dos livros em papel, escreva o próximo número de cada série antes de registar.`), h('p.mut', {}, 'Os números são atribuídos ao gravar e não se repetem, mesmo que o registo seja anulado.'), await seriesTable(),
    h('h2', {}, 'Cópias de segurança'), h('p', {}, 'A app faz uma cópia ao abrir e ao fechar. Guarde-as também numa pen ou num disco externo, para não perder os dados se o computador avariar.'), h('p.mut', {}, b.dir ? `Pasta externa: ${b.dir}. Última cópia: ${dmy(b.ok) || 'ainda nenhuma'}.` : 'Ainda não escolheu uma pasta externa.'), h('div.row', {}, btn('Escolher pasta externa', async () => { if (await call('backupDir')) await def(); }, 'p'), btn('Fazer cópia agora', async () => { if (await call('backup')) toast('Cópia gravada.'); }), btn('Ver cópias neste PC', () => call('openAuto')), btn('Repor uma cópia…', async () => { if (await ask('Repor uma cópia?', 'Os dados atuais serão substituídos pelos da cópia. A app guarda antes uma cópia dos dados atuais.', 'Continuar')) if (await call('restore')) location.reload(); }, 'r')),
    h('h2', {}, 'Exportar para Excel'), h('p', {}, 'Guarda num só ficheiro Excel todos os clientes, armas, munições, registos e declarações, para consultar ou arquivar.'), h('p.mut', {}, 'O ficheiro contém dados pessoais e não tem palavra-passe. Para recuperar tudo tal como estava, continue a usar as cópias de segurança acima.'), h('div.row', {}, btn('Exportar tudo para Excel', async () => { toast('A preparar o ficheiro…'); await new Promise(r => setTimeout(r, 100)); const f = await call('exportAll'); if (f) toast('Exportado para ' + f); }, 'p')),
    h('h2', {}, 'Importar de Excel ou CSV'), h('p.mut', {}, 'Importe primeiro para ver um teste: nada é gravado sem a sua confirmação.'), h('div.row', {}, btn('Armas em stock', () => importar('armas')), btn('Munições em stock', () => importar('municoes')), btn('Clientes', () => importar('clientes'))),
    h('h2', {}, 'Palavra-passe'), h('div.row', {}, inp('Atual', pw, 'old', { type: 'password' }), inp('Nova', pw, 'password', { type: 'password' }), btn('Alterar', async () => { await call('changePassword', pw); toast('Palavra-passe alterada.'); await def(); }), btn('Novo código de recuperação', async () => showCode(await call('newCode')))), h('p.mut', {}, 'Versão ' + S.version));
}
async function seriesTable() {
  const l = await call('listSeries'), edit = {}, box = h('div');
  const cell = (b, c) => h('td', {}, h('input', { type: 'number', min: c.last + 1, value: c.next, 'aria-label': `${b.label}, classe ${c.class}`, 'data-serie': `${b.book}-${c.class}`, oninput: e => { edit[b.book + '|' + c.class] = { book: b.book, class: c.class, next: e.target.value }; } }), c.last ? h('div.mut', {}, `último: ${c.last}`) : null);
  box.append(h('div.scroll', {}, h('table.series', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Classe'), l.map(b => h('th', {}, b.label)))),
    h('tbody', {}, S.rules.classes.map((c, i) => h('tr', {}, h('td', {}, h('strong', {}, c)), l.map(b => cell(b, b.classes[i]))))))),
    h('div.row', {}, h('span'), btn('Gravar numeração', async () => {
      const ch = Object.values(edit); if (!ch.length) return toast('Não alterou nenhum número.');
      if (!(await ask('Alterar a numeração?', `Vai mudar ${ch.length} série(s) do ${profileName()}. Os próximos registos usam estes números.`, 'Gravar'))) return;
      await call('saveSeries', ch); toast('Numeração gravada.'); await go('def');
    }, 'p')));
  return box;
}
function newProfile(cur) {
  // A empresa costuma ser a mesma: os dados gerais vêm do alvará atual
  const o = { name: cur.name, nif: cur.nif, address: cur.address, phone: cur.phone, auth_classes: cur.auth_classes };
  dialog('Novo alvará', [h('p', {}, 'O novo alvará começa sem armas, munições nem registos. Os clientes e fornecedores ficam disponíveis.'),
    h('div.grid', {}, inp('Nome do alvará na app *', o, 'profile', { wide: true, ph: 'Ex.: Alvará 456 – Armazém' }), inp('N.º de alvará', o, 'alvara'), inp('Tipo de alvará', o, 'alvara_type', { opts: [['', '—'], '1', '2', '3', '4', '5'] }), inp('Validade do alvará', o, 'alvara_valid', { type: 'date' }), inp('Nome da loja / empresa *', o, 'name', { wide: true }), inp('NIF', o, 'nif'), inp('Telefone', o, 'phone'), inp('Morada', o, 'address', { wide: true }))],
    [btn('Cancelar', close), btn('Criar alvará', async () => { const id = await call('saveProfile', o); close(); S = await call('state'); if (await ask('Alvará criado', 'Quer passar já a trabalhar neste alvará?', 'Usar este alvará')) await switchProfile(id); else await go('def'); }, 'p')]);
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
