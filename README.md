# Armeiro

Aplicação de destinada ao registo de compra e venda de armas e munições, de acordo com o regime jurídico das armas e munições (Lei n.º 5/2006).

Pensada para lojas de caça portuguesas e sem a necessidade de uma ligação à internet.

> **Estado:** versão 1.14.0.

## O que faz

- **Compras e vendas** de armas e munições, a particulares, armeiros e empresas.
- **Verificações na venda:** identificação, idade, licença válida para a classe, livrete, autorização de compra e limites de detenção de armas e munições. Os erros bloqueiam a gravação; os avisos exigem uma justificação escrita.
- **Registo diário** de armas e munições, separadas por classe (art. 51.º), em PDF e Excel. Os registos não se alteram nem se apagam: anulam-se, com motivo, e o histórico fica visível.
- **Declaração de compra e venda** em duplicado (art. 31.º) e lista de entregas à PSP, com alerta do prazo de 15 dias.
- **Stock** de armas e munições, atual ou numa data passada, com aviso de stock baixo.
- **Oficina e guarda** de armas de clientes, transferências, importação e exportação, desativação e acertos de stock.
- **Vários alvarás** na mesma app, cada um com os seus registos e stock, e clientes partilhados.
- **Clientes e fornecedores** com licenças, alvarás, alertas de caducidade e histórico.
- **Importação** de stock e clientes a partir de Excel ou CSV, com teste prévio e indicação da linha de cada erro.
- **Exportação** de todos os dados para Excel.
- **Proteção dos dados:** palavra-passe, código de recuperação, bloqueio automático e cópias de segurança automáticas, também para pen ou disco externo.

A app não emite faturas (guarda apenas o n.º da fatura emitida noutro programa) e não comunica diretamente com a PSP.

## Requisitos

- Windows 10 ou 11, 64 bits.
- Para desenvolvimento: Node.js 22 ou superior.

## Instalação

Execute `Armeiro-Instalador-<versão>.exe`. Como o instalador não tem assinatura digital, o Windows pode mostrar um aviso: escolha **Mais informações** e depois **Executar mesmo assim**. Há também uma versão sem instalação (`.zip`).

Instruções de utilização: [MANUAL.md](MANUAL.md).

Os dados ficam em `%APPDATA%\Armeiro`, com cópias automáticas em `copias\`.

## Desenvolvimento

```bash
npm install
npm start          # abre a app (em Linux pode ser preciso: npx electron --no-sandbox .)
npm test           # regras, importação e exportação
npm run e2e        # percurso completo na interface (em Linux sem ecrã: xvfb-run -a npm run e2e)
npm run dist       # instalador para Windows (em Linux requer Wine ou a imagem Docker electronuserland/builder:wine)
```

Os ficheiros Excel de exemplo, com dados fictícios, estão em `exemplos/` e são gerados por `node test/make-examples.js`.

### Tecnologia

[Electron](https://www.electronjs.org/) com SQLite (`node:sqlite`, sem módulos nativos) e [ExcelJS](https://github.com/exceljs/exceljs). A interface usa JavaScript simples, sem frameworks.

### Estrutura

```
src/
  core/        regras e dados, sem dependências do Electron
    rules.js     classes, licenças, operações e prazos legais
    db.js        esquema da base de dados e proteção do registo
    service.js   validação, gravação, anulação e consultas
    importer.js  importação de Excel/CSV
    export.js    exportação completa para Excel
    reports.js   registo diário, stock e declaração (PDF/Excel)
  main.js      janela, palavra-passe, cópias de segurança e ficheiros
  preload.js   ponte segura entre a interface e a app
  ui/          interface
test/          testes automáticos e geração dos exemplos
```

## Aviso legal

Esta aplicação é uma ferramenta de apoio. Não substitui o conhecimento da lei, nem garante, por si só, o cumprimento das obrigações do armeiro. Confirme as regras com a PSP antes de a usar em atividade real.
