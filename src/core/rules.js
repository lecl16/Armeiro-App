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
const ACTS = {
  STOCK_INICIAL: 'Stock inicial', COMPRA: 'Compra', VENDA: 'Venda', CEDENCIA: 'Cedência',
  IMPORTACAO: 'Importação', EXPORTACAO: 'Exportação', TRANSF_ENT: 'Transferência (entrada)',
  TRANSF_SAI: 'Transferência (saída)', REP_ENT: 'Reparação (entrada)', REP_SAI: 'Reparação (saída)',
  GUARDA_ENT: 'Guarda (entrada)', GUARDA_SAI: 'Guarda (saída)', DESATIVACAO: 'Desativação',
  ACERTO_MAIS: 'Acerto de stock (+)', ACERTO_MENOS: 'Acerto de stock (−)',
};
const IN_ACTS = ['STOCK_INICIAL', 'COMPRA', 'IMPORTACAO', 'TRANSF_ENT', 'ACERTO_MAIS'];
const OUT_ACTS = ['VENDA', 'CEDENCIA', 'EXPORTACAO', 'TRANSF_SAI', 'ACERTO_MENOS'];

const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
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
module.exports = { CLASSES, FIREARM, LICENCES, OTHER_LICENCES, DECLARATION_DAYS, RETENTION_YEARS, ACTS, IN_ACTS, OUT_ACTS, today, addDays, validDate, adult, validNif };
