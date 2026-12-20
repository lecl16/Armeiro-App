const { DatabaseSync } = require('node:sqlite');
const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS parties(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN('particular','armeiro','empresa')), name TEXT NOT NULL,
  nif TEXT, doc_type TEXT, doc_no TEXT, doc_valid TEXT, birth TEXT, address TEXT, phone TEXT, email TEXT,
  alvara TEXT, alvara_type TEXT, alvara_valid TEXT, notes TEXT, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS licences(
  id INTEGER PRIMARY KEY, party_id INTEGER NOT NULL REFERENCES parties(id), type TEXT NOT NULL, number TEXT NOT NULL, valid_until TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS weapons(
  id INTEGER PRIMARY KEY, class TEXT NOT NULL, type TEXT, make TEXT NOT NULL, model TEXT, calibre TEXT,
  serial TEXT, capacity TEXT, livrete TEXT, notes TEXT, price INTEGER,
  status TEXT NOT NULL DEFAULT 'novo' CHECK(status IN('novo','stock','saiu','oficina','guarda','devolvida')));
CREATE TABLE IF NOT EXISTS ammo(
  id INTEGER PRIMARY KEY, class TEXT NOT NULL, make TEXT NOT NULL, model TEXT, calibre TEXT NOT NULL,
  min_stock INTEGER NOT NULL DEFAULT 0, price INTEGER, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS docs(
  id INTEGER PRIMARY KEY, act TEXT NOT NULL, date TEXT NOT NULL, party_id INTEGER REFERENCES parties(id), party TEXT,
  invoice TEXT, licence TEXT, psp_due TEXT, psp_done TEXT, psp_ref TEXT, notes TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS movements(
  id INTEGER PRIMARY KEY, doc_id INTEGER NOT NULL REFERENCES docs(id), date TEXT NOT NULL, act TEXT NOT NULL,
  weapon_id INTEGER REFERENCES weapons(id), ammo_id INTEGER REFERENCES ammo(id), item TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK(qty>0), delta INTEGER NOT NULL, price INTEGER, auth TEXT, weapon_livrete TEXT,
  prev_status TEXT, created TEXT NOT NULL, void_at TEXT, void_reason TEXT,
  CHECK((weapon_id IS NULL)<>(ammo_id IS NULL)));
CREATE INDEX IF NOT EXISTS m_date ON movements(date);
CREATE INDEX IF NOT EXISTS m_weapon ON movements(weapon_id);
CREATE INDEX IF NOT EXISTS m_ammo ON movements(ammo_id);
`;
// Versão 2: perfis (um por alvará). Clientes e fornecedores são partilhados; o resto pertence a um perfil.
const PROFILE_TABLES = ['weapons', 'ammo', 'docs', 'movements'];
function migrate2(db) {
  db.exec('CREATE TABLE profiles(id INTEGER PRIMARY KEY, name TEXT NOT NULL, shop TEXT NOT NULL, created TEXT NOT NULL)');
  const old = db.prepare("SELECT value FROM settings WHERE key='shop'").get();
  if (old) { // instalação anterior: todos os dados passam para o primeiro perfil
    const shop = JSON.parse(old.value);
    db.prepare('INSERT INTO profiles(id,name,shop,created) VALUES(1,?,?,?)').run(shop.alvara ? `Alvará ${shop.alvara}` : 'Alvará 1', old.value, new Date().toISOString());
    db.exec("INSERT INTO settings VALUES('profile','1') ON CONFLICT(key) DO UPDATE SET value='1'; DELETE FROM settings WHERE key='shop';");
  }
  db.exec('DROP TRIGGER IF EXISTS mov_noupd; DROP TRIGGER IF EXISTS doc_noupd;');
  // DEFAULT 1 só serve para as linhas existentes; o código indica sempre o perfil
  for (const t of PROFILE_TABLES) db.exec(`ALTER TABLE ${t} ADD COLUMN profile_id INTEGER NOT NULL DEFAULT 1; CREATE INDEX ${t}_profile ON ${t}(profile_id);`);
}
const TRIGGERS = `
-- O registo é definitivo: só se anula, nunca se altera nem apaga.
CREATE TRIGGER IF NOT EXISTS mov_nodel BEFORE DELETE ON movements BEGIN SELECT RAISE(ABORT,'O registo não pode ser apagado.'); END;
CREATE TRIGGER IF NOT EXISTS mov_noupd BEFORE UPDATE ON movements
 WHEN OLD.void_at IS NOT NULL OR NEW.void_at IS NULL OR NEW.id IS NOT OLD.id OR NEW.doc_id IS NOT OLD.doc_id OR NEW.date IS NOT OLD.date
 OR NEW.act IS NOT OLD.act OR NEW.weapon_id IS NOT OLD.weapon_id OR NEW.ammo_id IS NOT OLD.ammo_id OR NEW.item IS NOT OLD.item
 OR NEW.qty IS NOT OLD.qty OR NEW.delta IS NOT OLD.delta OR NEW.price IS NOT OLD.price OR NEW.auth IS NOT OLD.auth
 OR NEW.weapon_livrete IS NOT OLD.weapon_livrete OR NEW.prev_status IS NOT OLD.prev_status OR NEW.created IS NOT OLD.created
 OR NEW.profile_id IS NOT OLD.profile_id OR NEW.book IS NOT OLD.book OR NEW.sclass IS NOT OLD.sclass OR NEW.seq IS NOT OLD.seq OR NEW.ref_seq IS NOT OLD.ref_seq
 BEGIN SELECT RAISE(ABORT,'O registo não pode ser alterado.'); END;
CREATE TRIGGER IF NOT EXISTS doc_nodel BEFORE DELETE ON docs BEGIN SELECT RAISE(ABORT,'O registo não pode ser apagado.'); END;
CREATE TRIGGER IF NOT EXISTS doc_noupd BEFORE UPDATE ON docs
 WHEN NEW.id IS NOT OLD.id OR NEW.act IS NOT OLD.act OR NEW.date IS NOT OLD.date OR NEW.party_id IS NOT OLD.party_id OR NEW.party IS NOT OLD.party
 OR NEW.licence IS NOT OLD.licence OR NEW.notes IS NOT OLD.notes OR NEW.invoice IS NOT OLD.invoice OR NEW.created IS NOT OLD.created
 OR NEW.profile_id IS NOT OLD.profile_id
 BEGIN SELECT RAISE(ABORT,'O registo não pode ser alterado.'); END;
`;
// Versão 3: numeração de entradas e saídas de armas (livro + classe + n.º, sem repetições por alvará)
function migrate3(db) {
  db.exec(`DROP TRIGGER IF EXISTS mov_noupd;
    ALTER TABLE movements ADD COLUMN book TEXT; ALTER TABLE movements ADD COLUMN sclass TEXT;
    ALTER TABLE movements ADD COLUMN seq INTEGER; ALTER TABLE movements ADD COLUMN ref_seq INTEGER;
    CREATE UNIQUE INDEX m_seq ON movements(profile_id, book, sclass, seq) WHERE seq IS NOT NULL;
    CREATE TABLE series(profile_id INTEGER NOT NULL, book TEXT NOT NULL, class TEXT NOT NULL, next INTEGER NOT NULL CHECK(next > 0), PRIMARY KEY(profile_id, book, class));`);
}
// Versão 4: ID do cliente no programa de faturação (opcional, único)
function migrate4(db) {
  db.exec('ALTER TABLE parties ADD COLUMN ext_id TEXT; CREATE UNIQUE INDEX p_ext_id ON parties(ext_id) WHERE ext_id IS NOT NULL;');
}
// Versão 5: carta de caçador do cliente (n.º e validade)
function migrate5(db) {
  db.exec('ALTER TABLE parties ADD COLUMN hunter_no TEXT; ALTER TABLE parties ADD COLUMN hunter_valid TEXT;');
}
// Versão 6: n.º de canos da arma (pedido 10, registo de entradas e saídas das classes B, B1, C e D)
function migrate6(db) {
  db.exec('ALTER TABLE weapons ADD COLUMN barrels INTEGER;');
}
// Versão 7: anexos (pedido 12). Os ficheiros ficam na própria base de dados, para a cópia .sqlite repor tudo.
function migrate7(db) {
  db.exec(`CREATE TABLE attachments(id INTEGER PRIMARY KEY, profile_id INTEGER NOT NULL REFERENCES profiles(id), weapon_id INTEGER NOT NULL REFERENCES weapons(id),
    movement_id INTEGER REFERENCES movements(id), kind TEXT NOT NULL, name TEXT NOT NULL, size INTEGER NOT NULL, data BLOB NOT NULL, created TEXT NOT NULL);
    CREATE INDEX a_weapon ON attachments(weapon_id);`);
}
// Versão 8: ficha da arma (pedido 5). «type» passa a ser o Subtipo; «category» é o Tipo (Armas / Armas de fogo).
// Outros números e canos/kits em JSON. Os tipos antigos que coincidem com a lista ficam com o nome da lista e o Tipo.
function migrate8(db) {
  db.exec(`ALTER TABLE weapons ADD COLUMN category TEXT; ALTER TABLE weapons ADD COLUMN action TEXT; ALTER TABLE weapons ADD COLUMN ignition TEXT;
    ALTER TABLE weapons ADD COLUMN loading TEXT; ALTER TABLE weapons ADD COLUMN hammers TEXT; ALTER TABLE weapons ADD COLUMN length TEXT;
    ALTER TABLE weapons ADD COLUMN barrel_sets TEXT; ALTER TABLE weapons ADD COLUMN shots TEXT; ALTER TABLE weapons ADD COLUMN punches TEXT;
    ALTER TABLE weapons ADD COLUMN active TEXT; ALTER TABLE weapons ADD COLUMN voltage TEXT; ALTER TABLE weapons ADD COLUMN idnums TEXT; ALTER TABLE weapons ADD COLUMN kits TEXT;`);
  const R = require('./rules'), up = db.prepare('UPDATE weapons SET category=?, type=? WHERE id=?');
  for (const w of db.prepare('SELECT id, type FROM weapons WHERE type IS NOT NULL').all()) {
    const c = R.categoryOf(null, w.type); if (c) up.run(c, R.pick(R.WEAPON.category[c], w.type), w.id);
  }
}
const VERSION = 8;
function open(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;');
  const v = db.prepare('PRAGMA user_version').get().user_version;
  if (v > VERSION) throw new Error('Os dados foram criados por uma versão mais recente da app.');
  if (v < VERSION) {
    db.exec('BEGIN IMMEDIATE');
    try {
      if (v < 1) db.exec(SCHEMA);
      if (v < 2) migrate2(db);
      if (v < 3) migrate3(db);
      if (v < 4) migrate4(db);
      if (v < 5) migrate5(db);
      if (v < 6) migrate6(db);
      if (v < 7) migrate7(db);
      if (v < 8) migrate8(db);
      db.exec(`PRAGMA user_version=${VERSION}`); db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  db.exec(TRIGGERS);
  return db;
}
module.exports = { open, VERSION, migrate2 };
