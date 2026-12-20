// Percorre a app verdadeira como um utilizador. Uso: xvfb-run -a npm run e2e
const { _electron } = require('playwright-core'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert');
const dlgOf = p => p.locator('#dlg');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arm-e2e-')), shots = process.env.SHOTS || dir, csv = path.join(dir, 'm.csv');
  fs.writeFileSync(csv, 'Classe;Fabricante;Calibre;Quantidade\nD;Melior;12;500\nD;Saga;12;abc\n');
  const launch = pick => _electron.launch({ args: ['--no-sandbox', path.join(__dirname, '..')], executablePath: require('electron'), env: { ...process.env, ARMEIRO_TEST_DIR: dir, ARMEIRO_TEST_PICK: pick } });
  let app = await launch(csv), p = await app.firstWindow(); const bad = [];
  const hook = () => { p.on('pageerror', e => bad.push(e.message)); p.on('console', m => m.type() === 'error' && bad.push(m.text())); p.setDefaultTimeout(8000); }; hook();
  const f = (k, v, r = p) => r.locator(`[data-k="${k}"]`).last().fill(v), b = (t, r = p) => r.getByRole('button', { name: t, exact: true }).last().click(), nav = k => p.click(`nav [data-p="${k}"]`), dlg = p.locator('#dlg');
  const shot = n => p.waitForTimeout(350).then(() => p.screenshot({ path: path.join(shots, n + '.png') }));
  const D = n => { const d = new Date(Date.now() + n * 864e5), z = x => String(x).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
  await f('name', 'Loja Teste'); await f('alvara', '123'); await f('password', 'segredo1'); await f('p2', 'segredo1'); await b('Continuar');
  const code = await p.locator('.code').textContent(); await b('Já guardei', dlg); await shot('1-inicio');
  await nav('def'); await b('Munições em stock'); await b('Testar ficheiro', dlg); await dlg.getByText('1 de 2 linha(s)').waitFor(); await shot('2-importar'); await b('Importar 1 linha(s)', dlg); await b('Fechar', dlg);
  await nav('def'); await p.locator('[data-serie="ENT-D"]').fill('8651'); await p.locator('[data-serie="SAI-D"]').fill('11953'); await b('Gravar numeração'); await b('Gravar', dlg);
  await p.locator('[data-serie="ENT-D"]').waitFor(); assert.equal(await p.locator('[data-serie="ENT-D"]').inputValue(), '8651'); await p.locator('table.series').screenshot({ path: path.join(shots, '13-numeracao.png') });
  await nav('compra'); await b('+ Nova ficha'); await f('name', 'Fornecedor', dlg); await f('alvara', '55', dlg); await b('Gravar', dlg); await b('+ Arma');
  await p.locator('main [data-k=class]').selectOption('D'); for (const [k, v] of [['make', 'Beretta'], ['model', 'A400'], ['calibre', '12'], ['serial', 'BX77'], ['barrels', '2']]) await f(k, v, p.locator('main'));
  assert.deepEqual(await p.locator('main [data-k=type] option').allTextContents(), ['Escolha primeiro o tipo']);
  await p.locator('main [data-k=category]').selectOption('Armas de fogo'); assert.ok((await p.locator('main [data-k=type] option').allTextContents()).includes('Réplica de arma de fogo'));
  await p.locator('main [data-k=type]').selectOption('Espingarda'); await p.getByText('Mais características').click();
  await p.locator('main [data-k=action]').selectOption('Tiro a tiro'); await b('+ Acrescentar cano ou kit');
  await p.getByLabel('N.º do cano').fill('C-1'); await p.getByLabel('Interior').selectOption('Liso'); await shot('3b-compra-mais');
  assert.equal(await p.getByText('Preço de venda').count(), 0, 'a compra não tem preço de venda');
  await shot('3-compra'); await b('Gravar compra'); await b('Gravar', dlg); await dlg.getByText('Registo gravado').waitFor(); await dlg.getByText('Entrada 8651').waitFor(); await shot('14-numero');
  assert.equal(await dlg.getByRole('button', { name: /declaração|Documento H/ }).count(), 0, 'compra a armeiro: sem declaração'); await b('Concluir', dlg);
  await nav('municoes'); await p.locator('main tr', { hasText: 'Melior' }).click(); await f('price', '0,50', dlg); await b('Gravar', dlg);
  await nav('venda'); await b('+ Nova ficha'); for (const [k, v] of [['name', 'João Silva'], ['ext_id', 'CLI-77'], ['hunter_no', 'CC-555'], ['hunter_valid', D(400)], ['doc_no', '999'], ['birth', '1975-05-05'], ['address', 'Rua A']]) await f(k, v, dlg);
  await b('+ Juntar licença', dlg); await dlg.locator('[data-k=type]').selectOption('D'); await f('number', 'L5', dlg); await f('valid_until', D(30), dlg); await shot('4-ficha'); await b('Gravar', dlg);
  await p.getByLabel('Juntar arma').first().click(); await p.locator('.sug button', { hasText: 'BX77' }).click(); await p.getByLabel('Juntar munições').first().click(); await p.locator('.sug button', { hasText: 'Melior' }).click();
  await f('qty', '250'); assert.equal(await p.getByLabel('Preço de venda total (€)').inputValue(), '125,00', 'total sugerido'); await p.getByLabel('Preço de venda (€)', { exact: true }).fill('1.250'); await p.getByText('indique o n.º do livrete').first().waitFor(); await shot('5-venda-erro'); await f('weapon_livrete', 'LV1'); await p.getByText('Tudo verificado').waitFor(); await shot('6-venda'); await b('Gravar venda');
  await b('Confirmar e gravar', dlg); await dlg.getByText('Marque as três').waitFor(); for (const c of await dlg.locator('input[type=checkbox]').all()) await c.check(); await shot('7-confirmar'); await b('Confirmar e gravar', dlg); await dlg.getByText('Registo gravado').waitFor(); await dlg.getByText('Saída 11953').waitFor(); await dlg.getByText('(entrada 8651)').waitFor(); await b('Concluir', dlg); await shot('8-inicio');
  await nav('psp'); await p.getByText('João Silva').waitFor(); await b('Já entreguei'); await b('Gravar', dlg); await p.getByText('Não há declarações').waitFor();
  // Documento H: compra a um particular
  await nav('compra'); await p.getByLabel('Procurar por nome, NIF, documento ou ID').first().click(); await p.locator('.sug button', { hasText: 'João' }).click(); await b('+ Arma');
  const mk = p.locator('main [data-k=make]'); assert.equal(await mk.getAttribute('list'), 'marcas'); const ml = await p.locator('#marcas option').evaluateAll(o => o.map(x => x.value));
  assert.ok(ml.includes('Beretta') && ml.includes('Fabarm') && ml.includes('Sako'), 'lista de marcas'); assert.equal(ml.filter(x => x === 'Beretta').length, 1);
  await p.locator('main [data-k=class]').selectOption('D'); for (const [k, v] of [['make', 'Fabarm'], ['model', 'Axis'], ['calibre', '12'], ['serial', 'FB1'], ['livrete', 'LV7']]) await f(k, v, p.locator('main'));
  await p.locator('main [data-k=category]').selectOption('Armas de fogo'); await p.locator('main select[data-k=type]').selectOption('Espingarda');
  await p.getByText('Tudo verificado').waitFor(); await b('Gravar compra'); await b('Gravar', dlg); await dlg.getByText('preencha o Documento H').waitFor(); await shot('19-docH'); await b('Preencher Documento H', dlg);
  const findH = () => fs.readdirSync(dir).find(x => /^Documento_H_FB1_.*\.docx$/.test(x)); for (let i = 0; i < 50 && !findH(); i++) await p.waitForTimeout(100);
  const docH = path.join(dir, findH() || 'falta'); await b('Concluir', dlg);
  const hx = await (await require('jszip').loadAsync(fs.readFileSync(docH))).file('word/document.xml').async('string');
  for (const t of ['João Silva', 'Loja Teste', 'Alvará de armeiro n.º 123', 'LV7', 'Fabarm', 'Axis', 'FB1', 'Espingarda']) assert.ok(hx.includes(t), t);
  await nav('armas'); await p.locator('main tr', { hasText: 'FB1' }).click(); await dlg.locator('td', { hasText: 'Documento H (preenchido pela app)' }).waitFor(); await b('Fechar', dlg);
  await nav('oficina'); await b('Receber para reparação'); await p.getByLabel('Procurar por nome, NIF, documento ou ID').first().click(); await p.locator('.sug button', { hasText: 'João' }).click(); await b('+ Arma'); await p.locator('main [data-k=class]').selectOption('D'); for (const [k, v] of [['make', 'Browning'], ['model', 'B25'], ['calibre', '12'], ['serial', 'Q1'], ['livrete', 'L2']]) await f(k, v, p.locator('main')); await b('Gravar reparação (entrada)'); await b('Gravar', dlg); await b('Concluir', dlg);
  await nav('oficina'); await b('Entregar ao dono'); await b('Gravar reparação (saída)'); await b('Gravar', dlg); await b('Concluir', dlg);
  for (const k of ['armas', 'municoes', 'clientes', 'outros', 'def']) { await nav(k); await p.waitForTimeout(250); }
  await nav('def'); await b('Exportar tudo para Excel'); await p.locator('#toast', { hasText: 'Exportado' }).waitFor(); await shot('10-exportar');
  await nav('armas'); await b('Stock em PDF'); await b('Stock em Excel');
  await nav('registo'); await p.locator('main h1', { hasText: 'Registos de Movimentos' }).waitFor(); assert.equal(await p.locator('nav [data-p=registo]').textContent(), 'Registos de Movimentos'); assert.equal(await p.getByText('Registo diário').count(), 0); await p.getByText('Saída 11953 (entrada 8651)').waitFor(); await shot('9-registo'); await b('Guardar em PDF'); await b('Guardar em Excel'); await p.waitForTimeout(2500);
  await b('Anular', p.locator('tbody tr', { hasText: 'Browning' }).first()); await f('reason', 'teste', dlg); await b('Anular registo', dlg); await p.getByText('Anulado: teste').waitFor();
  const regX = new (require('exceljs').Workbook)(); await regX.xlsx.readFile(path.join(dir, fs.readdirSync(dir).find(x => /^Registos_de_Movimentos.*xlsx$/.test(x))));
  const md = regX.getWorksheet('Munições D'), sc = md.getRow(1).values.indexOf('Saldo'); assert.ok(sc > 0, 'coluna Saldo');
  assert.deepEqual([2, 3].map(r => [md.getRow(r).getCell(2).value, md.getRow(r).getCell(sc).value]), [['Stock inicial', 500], ['Venda', 250]]);
  const sd = regX.getWorksheet('Saídas D'); assert.deepEqual([1, 2, 4, 9, 11].map(c => sd.getRow(1).getCell(c).value), ['Nº DE SAÍDA', 'Nº DE ENTRADA', 'SUBTIPO', 'Nº DE SÉRIE', 'NOME DO COMPRADOR']);
  assert.deepEqual([1, 2, 4, 5, 9, 11].map(c => sd.getRow(2).getCell(c).value), [11953, 8651, 'Espingarda', 2, 'BX77', 'João Silva']);
  // Anexos: na ficha da arma, a partir do registo
  fs.mkdirSync(path.join(dir, 'anexar')); fs.writeFileSync(path.join(dir, 'anexar', 'Documento H.pdf'), '%PDF-1.4 H'); fs.writeFileSync(path.join(dir, 'anexar', 'cc.png'), 'PNGTESTE');
  await b('Documentos', p.locator('tbody tr', { hasText: 'Saída 11953' })); await dlg.getByText('Ainda não há documentos anexados.').waitFor();
  assert.deepEqual([await dlg.locator('[data-k=category]').inputValue(), await dlg.locator('select[data-k=type]').inputValue(), await dlg.locator('[data-k=action]').inputValue(), await dlg.locator('.rows [data-k=number]').last().inputValue()], ['Armas de fogo', 'Espingarda', 'Tiro a tiro', 'C-1']);
  await shot('18a-ficha');
  await b('Anexar ficheiros…', dlg); await p.getByText('Escolha primeiro o tipo de documento.').waitFor();
  await dlg.locator('[data-k=kind]').selectOption('Documento H assinado'); await b('Anexar ficheiros…', dlg);
  await dlg.locator('td', { hasText: 'Documento H.pdf' }).waitFor(); assert.equal(await dlg.locator('tbody tr', { hasText: 'cc.png' }).locator('td').nth(2).textContent(), await dlg.locator('[data-k=movement_id] option:checked').textContent());
  await shot('18-anexos');
  const opened = await p.evaluate(async () => { const c = async (n, a) => (await window.armeiro.call(n, a)).data, w = (await c('listWeapons', { status: '' })).find(x => x.serial === 'BX77'); return c('openAttachment', { id: (await c('getWeapon', w.id)).attachments.find(x => x.name === 'Documento H.pdf').id }); }); assert.equal(fs.readFileSync(opened, 'utf8'), '%PDF-1.4 H');
  await b('Retirar', dlg.locator('tbody tr', { hasText: 'cc.png' })); await b('Sim, retirar', dlg); await p.getByText('Anexo retirado.').waitFor();
  assert.equal(await dlg.locator('td', { hasText: 'cc.png' }).count(), 0); await b('Fechar', dlg);
  await nav('armas'); await p.locator('main [data-k=status]').selectOption(''); assert.equal(await p.locator('main tr', { hasText: 'BX77' }).locator('td').last().textContent(), '1'); await nav('registo');
  fs.rmSync(path.join(dir, 'anexar'), { recursive: true });
  if (process.env.SHOTS) fs.copyFileSync(path.join(dir, fs.readdirSync(dir).find(x => /^Registos_de_Movimentos.*pdf$/.test(x))), path.join(process.env.SHOTS, 'registo.pdf'));
  const files = fs.readdirSync(dir).filter(x => /\.(pdf|xlsx)$/.test(x)); assert.equal(files.length, 5, files.join()); assert.ok(files.every(x => fs.statSync(path.join(dir, x)).size > 3000)); // a compra ao armeiro já não tem declaração (pedido 7)
  for (const x of files) fs.copyFileSync(path.join(dir, x), path.join(shots, x)) ;
  // segundo alvará: começa vazio, partilha os clientes, e a troca é visível
  await nav('def'); await b('+ Novo alvará'); await f('profile', 'Armazém', dlg); await f('alvara', '456', dlg); await b('Criar alvará', dlg); await b('Usar este alvará', dlg);
  await p.locator('#perfil', { hasText: 'Armazém' }).waitFor(); await shot('11-alvara2');
  await nav('armas'); await p.getByText('0 arma(s)').waitFor(); await nav('registo'); await p.getByText('Ainda não há registos.').waitFor(); await nav('clientes'); await p.getByText('João Silva').waitFor(); await f('search', 'cli-77'); await p.locator('main td', { hasText: 'CLI-77' }).waitFor(); await shot('15-id');
  const lic = p.locator('main td .val', { hasText: 'D: ' }); await lic.waitFor(); assert.equal(await lic.getAttribute('class'), 'val red'); assert.match(await lic.textContent(), /caduca em 30 dias/);
  assert.equal(await p.locator('main td .val', { hasText: 'N.º CC-555' }).getAttribute('class'), 'val');
  await f('search', ''); await p.locator('main [data-k=alerts]').check(); await p.locator('main td', { hasText: 'CLI-77' }).waitFor(); await shot('17-alertas');
  await p.locator('main td', { hasText: 'CLI-77' }).click(); assert.equal(await dlg.locator('[data-k=hunter_no]').inputValue(), 'CC-555'); assert.equal(await dlg.locator('[data-k=hunter_valid]').inputValue(), D(400)); await shot('16-carta'); await b('Cancelar', dlg);
  await nav('venda'); await b('+ Nova ficha'); await b('Cancelar', dlg); await nav('inicio'); 
  await p.getByRole('button', { name: 'Trocar de alvará' }).click(); await shot('12-trocar'); await dlg.getByText('Armazém').waitFor(); await b('Usar este', dlg); await p.locator('#perfil', { hasText: 'Alvará 123' }).waitFor();
  await nav('registo'); await p.locator('main tbody', { hasText: 'Beretta' }).first().waitFor();
  await b('Bloquear'); const r = await p.evaluate(() => window.armeiro.call('listParties')); assert.equal(r.ok, false);
  await f('password', 'errada'); await b('Entrar'); await p.getByText('Não está correto').waitFor(); await p.getByText('Esqueci-me').click(); await f('code', code.toLowerCase()); await f('password', 'segredo2'); await f('p2', 'segredo2'); await b('Continuar'); await b('Já guardei', dlg); await app.close();
  const bk = fs.readdirSync(path.join(dir, 'copias')).sort(); assert.ok(bk.length >= 2);
  // reposição da cópia num arranque novo
  app = await launch(path.join(dir, 'copias', bk.at(-1))); p = await app.firstWindow(); hook(); await f('password', 'segredo2'); await p.getByRole('button', { name: 'Entrar' }).click(); await p.click('nav [data-p=def]'); await p.getByRole('button', { name: 'Repor uma cópia…' }).click(); await p.getByRole('button', { name: 'Continuar' }).click(); await p.getByRole('button', { name: 'Entrar' }).waitFor(); await f('password', 'segredo2'); await p.getByRole('button', { name: 'Entrar' }).click(); await p.click('nav [data-p=clientes]'); await p.getByText('João Silva').waitFor();
  await app.close();
  // Excel com três folhas, importado pela interface
  for (const [file, want] of [['Exemplo-Com-Erros.xlsx', [1, 2, 1]], ['Exemplo-Loja.xlsx', [3, 5, 4]]]) {
    app = await launch(path.join(__dirname, '../exemplos', file)); p = await app.firstWindow(); hook(); await f('password', 'segredo2'); await b('Entrar');
    for (const [i, t] of ['Clientes', 'Armas em stock', 'Munições em stock'].entries()) { await nav('def'); await p.locator('main').getByRole('button', { name: t, exact: true }).click(); await b('Testar ficheiro', dlgOf(p)); await shot(`x-${file}-${i}`); await b(`Importar ${want[i]} linha(s)`, dlgOf(p)); await dlgOf(p).getByText(`${want[i]} linha(s) importadas`).waitFor(); await b('Fechar', dlgOf(p)); }
    await app.close();
  }
  assert.deepEqual(bad, []); console.log('E2E OK'); fs.rmSync(dir, { recursive: true });
})().catch(e => { console.error(e); process.exit(1); });
