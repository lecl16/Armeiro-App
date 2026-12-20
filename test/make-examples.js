// Gera exemplos/*.xlsx (dados fictícios). Uso: node test/make-examples.js
const X = require('exceljs'), path = require('node:path'), out = path.join(__dirname, '../exemplos');
const d = (y, m, n) => new Date(Date.UTC(y, m - 1, n));
const nif = n => { const b = String(n); let s = 0; for (let i = 0; i < 8; i++) s += +b[i] * (9 - i); const r = 11 - s % 11; return b + (r >= 10 ? 0 : r); };
const CH = ['ID', 'Nome', 'NIF', 'N.º documento', 'Validade documento', 'Data de nascimento', 'Morada', 'Telefone', 'E-mail', 'Tipo de licença', 'N.º de licença', 'Validade da licença', 'Notas', 'N.º da carta de caçador', 'Validade da carta de caçador'];
const AH = ['Classe', 'Tipo', 'Marca', 'Modelo', 'Calibre', 'N.º de série', 'Capacidade', 'Livrete', 'Preço de venda', 'Notas'];
const MH = ['Classe', 'Marca', 'Modelo', 'Calibre', 'Quantidade', 'Stock mínimo', 'Preço'];
const C = [
  ['C0001', 'Cliente Exemplo Um', +nif(10000001), '00000001', d(2029, 5, 10), d(1968, 3, 14), 'Rua Fictícia 1, Évora', 910000001, 'um@example.com', 'D', 'L-0001', d(2028, 6, 30), '', 'CC-0001', d(2027, 9, 30)],
  ['C0001', 'Cliente Exemplo Um', +nif(10000001), '00000001', '', '', '', '', '', 'C', 'L-0002', d(2028, 6, 30), 'segunda licença'],
  [1002, 'Cliente Exemplo Dois', nif(10000002), '00000002', '15/09/2030', '02/11/1975', 'Rua Fictícia 2, Beja', '910 000 002', '', 'Licença C', 'L-0003', '31/12/2027', ''],
  ['', 'Cliente Exemplo Três', nif(10000003), '00000003', d(2031, 1, 5), d(1990, 12, 31), 'Rua Fictícia 3, Portalegre', '', '', 'Tiro desportivo', 'L-0004', d(2027, 3, 1), ''],
];
const A = [
  ['D', 'Caçadeira', 'Marca A', 'Semi 12', 12, 'A000123', '2+1', '', 1250.5, ''], ['D', 'Caçadeira', 'Marca A', 'Sobreposta', '12', 700123, 2, '', '1.890,00 €', ''],
  ['C', 'Carabina', 'Marca B', 'Ferrolho', '.308 Win', 'B-55-01', 5, '', 1399, ''], ['C', 'Carabina', 'Marca B', 'Ferrolho', 6.5, '00077', 5, '', '', 'calibre numérico'],
  ['B1', 'Pistola', 'Marca C', 'P635', 6.35, 'C9001', 6, '', 420, ''], ['G', 'Ar comprimido', 'Marca D', 'Ar 45', 4.5, '', 1, '', 149.9, 'sem n.º de série'],
];
const M = [['D', 'Marca M', 'Chumbo 7', 12, 5000, 500, 0.425], ['D', 'Marca M', 'Bala', '12', '1.250', 100, '1,15'], ['C', 'Marca N', 'SP 150gr', '.308 Win', 800, 100, 1.8], ['B1', 'Marca O', 'FMJ', 6.35, 300, '', { formula: '0.5+0.125', result: 0.625 }]];
async function book(file, sheets) {
  const wb = new X.Workbook();
  for (const [name, head, rows, title] of sheets) {
    const ws = wb.addWorksheet(name); if (title) { ws.addRow([title]); ws.addRow([]); }
    if (head) { const r = ws.addRow(head); r.font = { bold: true }; head.forEach((h, i) => { ws.getColumn(i + 1).width = Math.max(14, h.length + 4); }); }
    for (const r of rows) ws.addRow(r).eachCell(c => { if (c.value instanceof Date) c.numFmt = 'dd/mm/yyyy'; });
  }
  await wb.xlsx.writeFile(path.join(out, file));
}
if (require.main === module) (async () => {
  await book('Exemplo-Loja.xlsx', [['Clientes', CH, C], ['Armas', AH, A], ['Munições', MH, M]]);
  await book('Exemplo-Com-Erros.xlsx', [
    ['Notas', null, [['Folha de apontamentos', 'não importar'], ['x', 'y']]],
    ['Clientes', CH, [['', 'NIF errado', '123456780', '9001'], ['', '', nif(10000009), '9002'], ['', 'Data errada', '', '9003', '31/02/2030'], ['', 'Licença sem data', '', '9004', '', '', '', '', '', 'C', 'L9'], C[2], C[2], ['1002', 'ID repetido', '', '9005']]],
    ['Armas', AH, [A[0], A[0], [], ['D', 'Caçadeira', 'Sem Série', 'M', '12', ''], ['Z', '', 'Classe Má', 'M', '12', 'Z1'], ['', '', 'Sem Classe', 'M', '12', 'Z2'], ['C', '', 'Preço Mau', 'M', '.308', 'Z3', '', '', 'a combinar'], ['classe c', '', 'Boa', 'M', '.308', 'Z4']], 'INVENTÁRIO DE ARMAS 2026'],
    ['Munições', MH, [['D', 'Marca M', '', '12', '20 cx'], ['D', 'Marca M', '', '12', -5], ['D', 'Marca M', '', '12', 10.5], ['D', 'Marca M', '', '', 100], ['D', 'Marca M', 'Boa', '12', 100], ['D', 'Marca M', 'Boa', '12', 100]]],
  ]);
})();
module.exports = {};
