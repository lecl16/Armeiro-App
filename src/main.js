const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('node:path'), fs = require('node:fs'), crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { open, VERSION } = require('./core/db'), { Service, UserError } = require('./core/service');
const R = require('./core/rules'), I = require('./core/importer'), P = require('./core/reports'), X = require('./core/export'), DH = require('./core/docH');
const TEST = !app.isPackaged && process.env.ARMEIRO_TEST_DIR;
if (TEST) app.setPath('userData', TEST);
const dir = app.getPath('userData'), dbFile = path.join(dir, 'armeiro.sqlite'), autoDir = path.join(dir, 'copias');
app.commandLine.appendSwitch('lang', 'pt-PT'); // datas dd/mm/aaaa
if (process.platform === 'linux') process.env.LANGUAGE = 'pt_PT';
let win, db, svc, unlocked = false, fails = 0, waitUntil = 0;
if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

const hash = (s, salt = crypto.randomBytes(16).toString('hex')) => salt + ':' + crypto.scryptSync(s, salt, 32).toString('hex');
const same = (s, h) => { if (!h) return false; const a = Buffer.from(hash(s, h.split(':')[0])), b = Buffer.from(h); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function newCode() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const c = Array.from({ length: 16 }, () => abc[crypto.randomInt(abc.length)]).join('');
  svc.setSetting('recovery', hash(c)); return c.match(/.{4}/g).join('-');
}
function newPassword(p) { if (String(p || '').length < 6) throw new UserError('A palavra-passe precisa de pelo menos 6 caracteres.'); svc.setSetting('password', hash(String(p))); }
function attempt(ok) {
  if (Date.now() < waitUntil) throw new UserError('Demasiadas tentativas. Aguarde 30 segundos.');
  if (ok()) { fails = 0; return; }
  if (++fails >= 5) { fails = 0; waitUntil = Date.now() + 30000; }
  throw new UserError('Não está correto. Tente novamente.');
}

// ---- Cópias de segurança
function backupTo(folder) {
  fs.mkdirSync(folder, { recursive: true });
  const n = new Date(), p = x => String(x).padStart(2, '0');
  const f = path.join(folder, `Armeiro_${R.today()}_${p(n.getHours())}h${p(n.getMinutes())}m${p(n.getSeconds())}.sqlite`), tmp = f + '.tmp';
  fs.rmSync(tmp, { force: true }); db.prepare('VACUUM INTO ?').run(tmp); fs.renameSync(tmp, f);
  return f;
}
function autoBackup() {
  if (!db || !svc.setting('password')) return;
  try {
    backupTo(autoDir);
    const old = fs.readdirSync(autoDir).filter(f => /^Armeiro_.*\.sqlite$/.test(f)).sort();
    old.slice(0, Math.max(0, old.length - 60)).forEach(f => fs.rmSync(path.join(autoDir, f)));
  } catch (e) { console.error(e); }
  const ext = svc.setting('backup_dir');
  if (!ext) return;
  try { if (!fs.existsSync(ext)) throw new Error(); backupTo(ext); svc.setSetting('backup_ok', R.today()); svc.setSetting('backup_err', ''); }
  catch { svc.setSetting('backup_err', R.today()); }
}
function checkBackup(f) {
  let d;
  try {
    d = new DatabaseSync(f, { readOnly: true });
    if (d.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' || !((v => v >= 1 && v <= VERSION)(d.prepare('PRAGMA user_version').get().user_version))) throw new Error();
    d.prepare('SELECT COUNT(*) FROM movements').get(); d.prepare('SELECT COUNT(*) FROM docs').get();
    if (!d.prepare("SELECT value FROM settings WHERE key='password'").get()) throw new Error();
  } catch { throw new UserError('O ficheiro escolhido não é uma cópia de segurança válida.'); } finally { try { d && d.close(); } catch {} }
}

// ---- Ficheiros
async function saveAs(name, data) {
  let f;
  if (TEST) f = path.join(TEST, name);
  else {
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name) });
    if (r.canceled) return null; f = r.filePath;
  }
  try { fs.writeFileSync(f, data); } catch { throw new UserError('Não foi possível gravar. Se o ficheiro estiver aberto noutro programa, feche-o e tente de novo.'); }
  if (!TEST) shell.openPath(f);
  return f;
}
async function pdf(html, name, landscape) {
  const tmp = path.join(app.getPath('temp'), `armeiro-${crypto.randomUUID()}.html`);
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  try { fs.writeFileSync(tmp, html); await w.loadFile(tmp); return await saveAs(name, await w.webContents.printToPDF({ pageSize: 'A4', landscape, printBackground: true, margins: { top: .5, bottom: .5, left: .45, right: .45 } })); }
  finally { w.destroy(); fs.rmSync(tmp, { force: true }); }
}
async function pick(opts) {
  if (TEST) return process.env.ARMEIRO_TEST_PICK || null;
  const r = await dialog.showOpenDialog(win, opts); return r.canceled ? null : r.filePaths[0];
}

// ---- Anexos (pedido 12)
// Para abrir, o ficheiro é escrito numa pasta temporária, apagada ao arrancar e ao fechar (são dados pessoais)
const attachTmp = () => path.join(app.getPath('temp'), 'armeiro-anexos');
const cleanAttachTmp = () => { try { fs.rmSync(attachTmp(), { recursive: true, force: true }); } catch {} };
const safeName = n => String(n).replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').slice(-120);
async function pickMany() {
  if (TEST) { const d = path.join(TEST, 'anexar'); return fs.existsSync(d) ? fs.readdirSync(d).sort().map(f => path.join(d, f)) : []; }
  const r = await dialog.showOpenDialog(win, { title: 'Escolha os documentos a anexar', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Documentos e imagens', extensions: R.ATTACH_EXT }, { name: 'Todos os ficheiros', extensions: ['*'] }] });
  return r.canceled ? [] : r.filePaths;
}

// ---- Funções disponíveis para a interface
const open_ = { // antes de entrar
  state: () => ({ setup: !svc.setting('password'), unlocked, shop: unlocked ? svc.getShop() : null, profiles: unlocked ? svc.listProfiles() : [], version: app.getVersion(),
    rules: { weapon: R.WEAPON, weaponLists: R.WEAPON_LISTS, weaponText: R.WEAPON_TEXT, attachKinds: R.ATTACH_KINDS, classes: R.CLASSES, firearm: R.FIREARM, licences: [...Object.keys(R.LICENCES), ...R.OTHER_LICENCES], acts: R.ACTS, today: R.today() } }),
  setup: ({ shop, password }) => { if (svc.setting('password')) throw new UserError('A app já está configurada.'); return svc.tx(() => { svc.saveProfile(shop); newPassword(password); const c = newCode(); unlocked = true; return c; }); },
  login: ({ password }) => { attempt(() => same(String(password || ''), svc.setting('password'))); unlocked = true; },
  recover: ({ code, password }) => { attempt(() => same(cleanCode(code), svc.setting('recovery'))); newPassword(password); unlocked = true; return newCode(); },
  restore: async () => {
    if (svc.setting('password') && !unlocked) throw new UserError('Entre primeiro na app.');
    const f = await pick({ title: 'Escolha a cópia de segurança', filters: [{ name: 'Cópia do Armeiro', extensions: ['sqlite'] }], properties: ['openFile'] });
    if (!f) return null;
    checkBackup(f);
    if (svc.setting('password')) backupTo(path.join(dir, 'antes-de-repor'));
    const tmp = dbFile + '.novo';
    fs.copyFileSync(f, tmp); db.close(); db = null;
    for (const s of ['-wal', '-shm']) fs.rmSync(dbFile + s, { force: true });
    fs.renameSync(tmp, dbFile); unlocked = false; start(); return true;
  },
};
const api = {
  lock: () => { unlocked = false; },
  dashboard: () => ({ ...svc.dashboard(), backup: { dir: svc.setting('backup_dir'), ok: svc.setting('backup_ok'), err: svc.setting('backup_err') } }),
  saveShop: s => svc.saveShop(s),
  listProfiles: () => svc.listProfiles(),
  listSeries: () => svc.listSeries(),
  saveSeries: l => svc.saveSeries(l),
  saveProfile: s => svc.saveProfile(s),
  useProfile: ({ id }) => { svc.useProfile(id); return svc.getShop(); },
  changePassword: ({ old, password }) => { attempt(() => same(String(old || ''), svc.setting('password'))); newPassword(password); },
  newCode: () => newCode(),
  backup: async () => { const f = await pick({ title: 'Onde guardar a cópia?', properties: ['openDirectory', 'createDirectory'] }); if (!f) return null; try { return backupTo(f); } catch { throw new UserError('Não foi possível gravar nessa pasta.'); } },
  backupDir: async () => { const f = await pick({ title: 'Pasta para cópias automáticas', properties: ['openDirectory', 'createDirectory'] }); if (!f) return null; svc.setSetting('backup_dir', f); autoBackup(); return f; },
  backupInfo: () => ({ dir: svc.setting('backup_dir'), ok: svc.setting('backup_ok'), err: svc.setting('backup_err'), auto: autoDir }),
  exportAll: async () => { const n = new Date(), z = x => String(x).padStart(2, '0'), pr = (svc.getShop().profile || '').normalize('NFD').replace(/[^\w-]+/g, '_'); return saveAs(`Armeiro_Dados_${pr}_${R.today()}_${z(n.getHours())}h${z(n.getMinutes())}.xlsx`, (await X.exportAll(svc)).data); },
  openAuto: () => { fs.mkdirSync(autoDir, { recursive: true }); shell.openPath(autoDir); },
  importPick: async ({ kind }) => {
    const f = await pick({ filters: [{ name: 'Excel ou CSV', extensions: ['xlsx', 'csv', 'txt', 'xls'] }], properties: ['openFile'] });
    if (!f) return null;
    const t = await I.readTable(f, kind); return { ...t, map: I.autoMap(kind, t.headers), fields: Object.entries(I.FIELDS[kind]).map(([k, v]) => ({ key: k, label: v[0], req: !!v[1] })) };
  },
  importRun: ({ commit, ...p }) => { if (commit) backupTo(autoDir); return I.run(svc, { ...p, date: R.today() }, commit); },
  declaration: ({ id }) => pdf(P.declarationHtml(svc.getShop(), svc.getDoc(id)), `Declaracao_${id}.pdf`, false),
  registerPdf: f => pdf(P.registerHtml(svc.getShop(), f, svc.withBalance(svc.register({ ...f, voided: true }))), `Registos_de_Movimentos_${f.from || 'inicio'}_${f.to || R.today()}.pdf`, true),
  registerXlsx: async f => saveAs(`Registos_de_Movimentos_${f.from || 'inicio'}_${f.to || R.today()}.xlsx`, Buffer.from(await P.registerXlsx(svc.withBalance(svc.register({ ...f, voided: true }))))),
  documentH: async ({ id }) => {
    const { shop, d, m } = svc.docHData(id), data = await DH.documentH(shop, d, m);
    const name = `Documento_H_${String(m.item.serial || m.id).replace(/[^\w-]+/g, '_')}_${m.date}.docx`;
    svc.keepDocH(m, name, data);
    return saveAs(name, data);
  },
  attachFiles: async ({ weapon_id, movement_id, kind }) => {
    if (!R.ATTACH_KINDS.includes(kind)) throw new UserError('Escolha primeiro o tipo de documento.');
    const files = await pickMany(); if (!files.length) return 0;
    for (const f of files) if (fs.statSync(f).size > R.ATTACH_MAX) throw new UserError(`«${path.basename(f)}» tem mais de 25 MB. Digitalize com menos qualidade ou divida-o.`);
    // Todos ou nenhum: se um ficheiro for recusado, nenhum fica anexado
    svc.tx(() => { for (const f of files) svc.addAttachment({ weapon_id, movement_id, kind, name: path.basename(f), data: fs.readFileSync(f) }); });
    return files.length;
  },
  openAttachment: async ({ id }) => {
    const a = svc.getAttachment(id), d = path.join(attachTmp(), String(a.id)), f = path.join(d, safeName(a.name));
    fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(f, a.data);
    if (TEST) return f;
    const e = await shell.openPath(f); if (e) throw new UserError('Não há nenhum programa neste computador para abrir este tipo de ficheiro. Use «Guardar cópia».');
    return f;
  },
  saveAttachment: ({ id }) => { const a = svc.getAttachment(id); return saveAs(safeName(a.name), a.data); },
  removeAttachment: ({ id }) => svc.removeAttachment(id),
  stockPdf: ({ date }) => pdf(P.stockHtml(svc.getShop(), svc.stockAt(date)), `Stock_${date}.pdf`, true),
  stockXlsx: async ({ date }) => saveAs(`Stock_${date}.xlsx`, Buffer.from(await P.stockXlsx(svc.stockAt(date)))),
};
for (const m of ['listMakes', 'listParties', 'getParty', 'saveParty', 'listWeapons', 'getWeapon', 'saveWeapon', 'listAmmo', 'saveAmmo', 'validate', 'record', 'voidMovement', 'register', 'pspList', 'pspDone', 'pspUndo']) api[m] = a => svc[m](a);
ipcMain.handle('api', async (e, name, arg) => {
  try {
    if (e.senderFrame !== win?.webContents.mainFrame) throw new UserError('Pedido inválido.');
    const f = Object.hasOwn(open_, name) ? open_[name] : unlocked && Object.hasOwn(api, name) ? api[name] : null;
    if (!f) throw new UserError('A app está bloqueada.');
    return { ok: true, data: await f(arg ?? {}) };
  } catch (x) {
    if (!x.user) { console.error(x); try { fs.appendFileSync(path.join(dir, 'erros.log'), `${new Date().toISOString()} ${name} ${x.stack}\n`); } catch {} }
    return { ok: false, error: x.user ? x.message : 'Ocorreu um erro inesperado. Nada foi gravado. Se continuar, reinicie a app.', issues: x.issues };
  }
});
// Antes de converter dados de uma versão anterior, guarda-os tal como estavam
function backupBeforeUpgrade() {
  if (!fs.existsSync(dbFile)) return;
  const d = new DatabaseSync(dbFile);
  try {
    const v = d.prepare('PRAGMA user_version').get().user_version;
    if (v >= 1 && v < VERSION) {
      const folder = path.join(dir, 'antes-da-atualizacao'), f = path.join(folder, `Armeiro_v${v}_${R.today()}_${Date.now()}.sqlite`);
      fs.mkdirSync(folder, { recursive: true }); d.prepare('VACUUM INTO ?').run(f);
    }
  } finally { d.close(); }
}
function start() { backupBeforeUpgrade(); db = open(dbFile); svc = new Service(db); }
app.whenReady().then(() => {
  cleanAttachTmp();
  Menu.setApplicationMenu(null);
  try { fs.mkdirSync(dir, { recursive: true }); start(); }
  catch (e) { dialog.showErrorBox('Armeiro', 'Não foi possível abrir os dados.\n\n' + e.message + '\n\nAs cópias de segurança estão em:\n' + autoDir); app.exit(1); return; }
  autoBackup();
  win = new BrowserWindow({ width: 1280, height: 820, minWidth: 980, minHeight: 640, show: false, backgroundColor: '#f4f3ef', icon: path.join(__dirname, '../build/icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) e.preventDefault(); });
  win.once('ready-to-show', () => { if (!TEST) win.maximize(); win.show(); });
  win.loadFile(path.join(__dirname, 'ui/index.html'));
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { cleanAttachTmp(); if (db) { autoBackup(); try { db.close(); } catch {} db = null; } });
