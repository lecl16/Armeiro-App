// Regras da Lei n.º 5/2006 (redação da Lei n.º 50/2019). Limites e prazos num só ficheiro.
const CLASSES = ['B', 'B1', 'C', 'D', 'E', 'F', 'G'];
const FIREARM = ['B', 'B1', 'C', 'D'];
// art. 12.º: classes abrangidas por cada licença
const LICENCES = {
  B: ['B', 'B1', 'C', 'D', 'E', 'F'], B1: ['B1', 'E'], C: ['C', 'D', 'E'], D: ['D', 'E'],
  E: ['E'], F: ['F'], Especial: ['B', 'B1', 'C', 'D', 'E', 'F'],
};
// Licenças cujo âmbito a app não consegue decidir: exigem justificação do armeiro
const OTHER_LICENCES = ['Tiro desportivo', 'Colecionador', 'Detenção no domicílio', 'Isenção/dispensa', 'Outra'];
const DECLARATION_DAYS = 15; // art. 31.º n.º 3
const RETENTION_YEARS = 20; // art. 51.º n.º 7
// Ficha da arma (pedido 5): listas fechadas; o «Subtipo» depende do «Tipo»
const WEAPON = {
  category: { 'Armas': ['Armas brancas', 'Arma veterinária', 'Arma lança-cabos', 'Arma starter', 'Aerossol de defesa', 'Arma elétrica', 'Arma de ar comprimido'],
    'Armas de fogo': ['Pistola', 'Revólver', 'Espingarda', 'Carabina', 'Réplica de arma de fogo'] },
  action: ['Tiro a tiro', 'Repetição', 'Semiautomática', 'Automática'], ignition: ['Central', 'Anelar'], loading: ['Posterior', 'Anterior'],
  hammers: ['Com', 'Sem'], bore: ['Liso', 'Estriado'],
};
// Características livres da ficha (pedido 5.8), além das listas acima
const WEAPON_TEXT = { length: 'Comprimento total (cm)', barrel_sets: 'N.º de conjuntos de canos', shots: 'N.º de tiros', punches: 'Punções', active: 'Componente ativo (%)', voltage: 'Voltagem (volts)' };
const WEAPON_LISTS = { action: 'Funcionamento', ignition: 'Percussão', loading: 'Municiamento', hammers: 'Cães' };
const fold = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
// Procura o valor numa lista sem ligar a maiúsculas e acentos; devolve o valor da lista ou null
const pick = (list, v) => list.find(x => fold(x) === fold(v)) ?? null;
// Tipo a partir do texto (aceita singular) ou, se faltar, a partir do subtipo
function categoryOf(category, type) {
  const c = fold(category).replace(/^armas?/, 'armas');
  if (c) return Object.keys(WEAPON.category).find(k => fold(k) === c) ?? null;
  return Object.keys(WEAPON.category).find(k => pick(WEAPON.category[k], type)) ?? null;
}
// Marcas de armas mais comuns: sugestões no campo «Fabricante / marca» (continua a aceitar qualquer texto)
const BRANDS = ['Anschütz', 'Antonio Zoli', 'Armsan', 'Arrieta', 'Astra', 'AYA', 'Baikal', 'Benelli', 'Beretta', 'Bergara', 'Bettinsoli', 'Blaser', 'Browning', 'Caesar Guerini',
  'Colt', 'CZ', 'Diana', 'Fabarm', 'Fair', 'Franchi', 'Gamo', 'Glock', 'Grulla', 'Haenel', 'Hatsan', 'Heckler & Koch', 'Henry', 'Heym', 'Howa', 'Kral', 'Krieghoff', 'Lanber',
  'Llama', 'Marlin', 'Marocchi', 'Mauser', 'Merkel', 'Mossberg', 'Norica', 'Perazzi', 'Rizzini', 'Remington', 'Ruger', 'Sabatti', 'Sako', 'Sauer', 'Savage', 'SIG Sauer',
  'Smith & Wesson', 'Star', 'Steyr', 'Stoeger', 'Taurus', 'Tikka', 'Ugartechea', 'Verney-Carron', 'Walther', 'Weatherby', 'Webley', 'Weihrauch', 'Winchester'];
// Anexos ao processo da arma (pedido 12)
const ATTACH_KINDS = ['Documento H assinado', 'Documento H (preenchido pela app)', 'Cartão de Cidadão do cliente', 'LUPA', 'Carta de caçador / licença de tiro desportivo', 'Autorização de compra',
  'Comprovativo de cofre', 'Comprovativo da transmissão', 'Outro'];
// Só documentos e imagens: nunca programas, que se abririam ao clicar em «Abrir»
const ATTACH_EXT = ['pdf', 'jpg', 'jpeg', 'png', 'gif', 'bmp', 'tif', 'tiff', 'webp', 'heic', 'doc', 'docx', 'odt', 'xls', 'xlsx', 'ods', 'txt', 'rtf'];
const ATTACH_MAX = 25 * 1024 * 1024;
const ACTS = {
  STOCK_INICIAL: 'Stock inicial', COMPRA: 'Compra', VENDA: 'Venda', CEDENCIA: 'Cedência',
  IMPORTACAO: 'Importação', EXPORTACAO: 'Exportação', TRANSF_ENT: 'Transferência (entrada)',
  TRANSF_SAI: 'Transferência (saída)', REP_ENT: 'Reparação (entrada)', REP_SAI: 'Reparação (saída)',
  GUARDA_ENT: 'Guarda (entrada)', GUARDA_SAI: 'Guarda (saída)', DESATIVACAO: 'Desativação',
  ACERTO_MAIS: 'Acerto de stock (+)', ACERTO_MENOS: 'Acerto de stock (−)',
};
const IN_ACTS = ['STOCK_INICIAL', 'COMPRA', 'IMPORTACAO', 'TRANSF_ENT', 'ACERTO_MAIS'];
const OUT_ACTS = ['VENDA', 'CEDENCIA', 'EXPORTACAO', 'TRANSF_SAI', 'ACERTO_MENOS'];
// Numeração das armas: cada livro tem uma série por classe, em cada alvará. A desativação não entra nem sai.
const BOOKS = { ENT: 'Entrada', SAI: 'Saída', REP_ENT: 'Reparação – entrada', REP_SAI: 'Reparação – saída', GUARDA_ENT: 'Guarda – entrada', GUARDA_SAI: 'Guarda – saída' };
const bookOf = act => (IN_ACTS.includes(act) ? 'ENT' : OUT_ACTS.includes(act) ? 'SAI' : BOOKS[act] ? act : null);
// A saída leva o número de entrada da mesma arma no livro correspondente
const ENTRY_BOOK = { SAI: 'ENT', REP_SAI: 'REP_ENT', GUARDA_SAI: 'GUARDA_ENT' };

const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
// Soma meses de calendário; 31/01 + 1 mês = 28 ou 29/02
function addMonths(s, n) {
  const [y, m, d] = s.split('-').map(Number), last = new Date(y, m - 1 + n + 1, 0, 12).getDate();
  return iso(new Date(y, m - 1 + n, Math.min(d, last), 12));
}
// Alerta de validade (pedido 9): vermelho se falta 1 mês ou menos (ou já caducou), amarelo se faltam 2 meses ou menos
function expiry(date, today) {
  if (!validDate(date)) return null;
  const days = Math.round((Date.parse(date) - Date.parse(today)) / 864e5);
  const level = date <= addMonths(today, 1) ? 'red' : date <= addMonths(today, 2) ? 'yellow' : null;
  return { level, days, expired: days < 0 };
}
function addDays(s, n) { const [y, m, d] = s.split('-').map(Number); return iso(new Date(y, m - 1, d + n, 12)); }
function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const [y, m, d] = s.split('-').map(Number); return iso(new Date(y, m - 1, d, 12)) === s;
}
function adult(birth, date) {
  return validDate(birth) && `${+birth.slice(0, 4) + 18}${birth.slice(4)}` <= date;
}
function validNif(n) {
  if (!/^\d{9}$/.test(n || '')) return false;
  let s = 0; for (let i = 0; i < 8; i++) s += +n[i] * (9 - i);
  const r = 11 - (s % 11); return (r >= 10 ? 0 : r) === +n[8];
}
module.exports = { BRANDS, WEAPON, WEAPON_TEXT, WEAPON_LISTS, fold, pick, categoryOf, ATTACH_KINDS, ATTACH_EXT, ATTACH_MAX, CLASSES, FIREARM, LICENCES, OTHER_LICENCES, DECLARATION_DAYS, RETENTION_YEARS, ACTS, IN_ACTS, OUT_ACTS, BOOKS, bookOf, ENTRY_BOOK, today, addDays, addMonths, expiry, validDate, adult, validNif };
