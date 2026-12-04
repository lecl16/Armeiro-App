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
  await nav('compra'); await b('+ Nova ficha'); await f('name', 'Fornecedor', dlg); await f('alvara', '55', dlg); await b('Gravar', dlg); await b('+ Arma');
  await p.locator('main [data-k=class]').selectOption('D'); for (const [k, v] of [['make', 'Beretta'], ['model', 'A400'], ['calibre', '12'], ['serial', 'BX77'], ['sale_price', '1.250']]) await f(k, v, p.locator('main'));
  await shot('3-compra'); await b('Gravar compra'); await b('Gravar', dlg); await dlg.getByText('Registo gravado').waitFor(); await b('Abrir declaração (PDF)', dlg); await p.waitForTimeout(2500); await b('Concluir', dlg);
  await nav('venda'); await b('+ Nova ficha'); for (const [k, v] of [['name', 'João Silva'], ['doc_no', '999'], ['birth', '1975-05-05'], ['address', 'Rua A']]) await f(k, v, dlg);
  await b('+ Juntar licença', dlg); await dlg.locator('[data-k=type]').selectOption('D'); await f('number', 'L5', dlg); await f('valid_until', D(30), dlg); await shot('4-ficha'); await b('Gravar', dlg);
  await p.getByLabel('Juntar arma').first().click(); await p.locator('.sug button', { hasText: 'BX77' }).click(); await p.getByLabel('Juntar munições').first().click(); await p.locator('.sug button', { hasText: 'Melior' }).click();
  await f('qty', '250'); await p.getByText('indique o n.º do livrete').first().waitFor(); await shot('5-venda-erro'); await f('weapon_livrete', 'LV1'); await p.getByText('Tudo verificado').waitFor(); await shot('6-venda'); await b('Gravar venda');
  await b('Confirmar e gravar', dlg); await dlg.getByText('Marque as três').waitFor(); for (const c of await dlg.locator('input[type=checkbox]').all()) await c.check(); await shot('7-confirmar'); await b('Confirmar e gravar', dlg); await dlg.getByText('Registo gravado').waitFor(); await b('Concluir', dlg); await shot('8-inicio');
  await nav('psp'); await p.getByText('João Silva').waitFor(); await b('Já entreguei'); await b('Gravar', dlg); await p.getByText('Não há declarações').waitFor();
  await nav('oficina'); await b('Receber para reparação'); await p.getByLabel('Procurar por nome, NIF ou documento').first().click(); await p.locator('.sug button', { hasText: 'João' }).click(); await b('+ Arma'); await p.locator('main [data-k=class]').selectOption('D'); for (const [k, v] of [['make', 'Browning'], ['model', 'B25'], ['calibre', '12'], ['serial', 'Q1'], ['livrete', 'L2']]) await f(k, v, p.locator('main')); await b('Gravar reparação (entrada)'); await b('Gravar', dlg); await b('Concluir', dlg);
  await nav('oficina'); await b('Entregar ao dono'); await b('Gravar reparação (saída)'); await b('Gravar', dlg); await b('Concluir', dlg);
  for (const k of ['armas', 'municoes', 'clientes', 'outros', 'def']) { await nav(k); await p.waitForTimeout(250); }
  await nav('def'); await b('Exportar tudo para Excel'); await p.locator('#toast', { hasText: 'Exportado' }).waitFor(); await shot('10-exportar');
  await nav('armas'); await b('Stock em PDF'); await b('Stock em Excel');
  await nav('registo'); await shot('9-registo'); await b('Guardar em PDF'); await b('Guardar em Excel'); await p.waitForTimeout(2500);
  await b('Anular', p.locator('tbody tr', { hasText: 'Browning' }).first()); await f('reason', 'teste', dlg); await b('Anular registo', dlg); await p.getByText('Anulado: teste').waitFor();
  const files = fs.readdirSync(dir).filter(x => /\.(pdf|xlsx)$/.test(x)); assert.equal(files.length, 6, files.join()); assert.ok(files.every(x => fs.statSync(path.join(dir, x)).size > 3000));
  for (const x of files) fs.copyFileSync(path.join(dir, x), path.join(shots, x)) ;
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
