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
-- O registo diário é definitivo: só se anula, nunca se altera nem apaga.
CREATE TRIGGER IF NOT EXISTS mov_nodel BEFORE DELETE ON movements BEGIN SELECT RAISE(ABORT,'O registo não pode ser apagado.'); END;
CREATE TRIGGER IF NOT EXISTS mov_noupd BEFORE UPDATE ON movements
 WHEN OLD.void_at IS NOT NULL OR NEW.void_at IS NULL OR NEW.id IS NOT OLD.id OR NEW.doc_id IS NOT OLD.doc_id OR NEW.date IS NOT OLD.date
 OR NEW.act IS NOT OLD.act OR NEW.weapon_id IS NOT OLD.weapon_id OR NEW.ammo_id IS NOT OLD.ammo_id OR NEW.item IS NOT OLD.item
 OR NEW.qty IS NOT OLD.qty OR NEW.delta IS NOT OLD.delta OR NEW.price IS NOT OLD.price OR NEW.auth IS NOT OLD.auth
 OR NEW.weapon_livrete IS NOT OLD.weapon_livrete OR NEW.prev_status IS NOT OLD.prev_status OR NEW.created IS NOT OLD.created
 BEGIN SELECT RAISE(ABORT,'O registo não pode ser alterado.'); END;
CREATE TRIGGER IF NOT EXISTS doc_nodel BEFORE DELETE ON docs BEGIN SELECT RAISE(ABORT,'O registo não pode ser apagado.'); END;
CREATE TRIGGER IF NOT EXISTS doc_noupd BEFORE UPDATE ON docs
 WHEN NEW.id IS NOT OLD.id OR NEW.act IS NOT OLD.act OR NEW.date IS NOT OLD.date OR NEW.party_id IS NOT OLD.party_id OR NEW.party IS NOT OLD.party
 OR NEW.licence IS NOT OLD.licence OR NEW.notes IS NOT OLD.notes OR NEW.invoice IS NOT OLD.invoice OR NEW.created IS NOT OLD.created
 BEGIN SELECT RAISE(ABORT,'O registo não pode ser alterado.'); END;
`;
function open(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;');
  const v = db.prepare('PRAGMA user_version').get().user_version;
  if (v > 1) throw new Error('Os dados foram criados por uma versão mais recente da app.');
  db.exec(SCHEMA); db.exec('PRAGMA user_version=1');
  return db;
}
module.exports = { open };
