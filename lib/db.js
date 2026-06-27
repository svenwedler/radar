const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const { normalizePhone } = require('./phone');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS leads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT,
    address TEXT,
    type TEXT,
    rating REAL,
    maps_url TEXT,
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS reminders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    due_date TEXT NOT NULL,
    text TEXT,
    done INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    direction TEXT NOT NULL,
    body TEXT NOT NULL,
    wa_message_id TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_notes_lead ON notes(lead_id);
  CREATE INDEX IF NOT EXISTS idx_reminders_lead ON reminders(lead_id);
  CREATE INDEX IF NOT EXISTS idx_reminders_due ON reminders(due_date, done);
  CREATE INDEX IF NOT EXISTS idx_messages_lead ON messages(lead_id);
`);

const seedCount = db.prepare('SELECT COUNT(*) AS n FROM templates').get().n;
if (seedCount === 0) {
  const insertTpl = db.prepare('INSERT INTO templates (name, body) VALUES (?, ?)');
  insertTpl.run('Erstkontakt', 'Hallo {{name}}, ich habe gesehen, dass Sie noch keine Webseite haben. Ich helfe Unternehmen in der Region dabei, online gefunden zu werden. Hätten Sie kurz Zeit für ein Gespräch?');
  insertTpl.run('Follow-up', 'Hallo {{name}}, ich wollte kurz nachfragen, ob Sie meine letzte Nachricht erhalten haben. Gerne erkläre ich unverbindlich, wie eine Webseite Ihnen neue Kunden bringen kann.');
  insertTpl.run('Terminvorschlag', 'Hallo {{name}}, passt es Ihnen diese Woche für ein kurzes Telefonat? Ich schlage gerne ein paar Termine vor.');
}

function rowsToArray(stmt, params = []) {
  return stmt.all(...params);
}

const leads = {
  list(status) {
    if (status) {
      return rowsToArray(db.prepare('SELECT * FROM leads WHERE status = ? ORDER BY updated_at DESC'), [status]);
    }
    return rowsToArray(db.prepare('SELECT * FROM leads ORDER BY updated_at DESC'));
  },
  get(id) {
    return db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
  },
  findByPhone(phone) {
    return db.prepare('SELECT * FROM leads WHERE phone = ?').get(normalizePhone(phone));
  },
  create({ name, phone, address, type, rating, maps_url }) {
    const result = db.prepare(
      'INSERT INTO leads (name, phone, address, type, rating, maps_url) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(name, normalizePhone(phone), address || null, type || null, rating || null, maps_url || null);
    return leads.get(Number(result.lastInsertRowid));
  },
  update(id, fields) {
    const allowed = ['name', 'phone', 'address', 'type', 'rating', 'maps_url', 'status'];
    const keys = Object.keys(fields).filter((k) => allowed.includes(k));
    if (keys.length === 0) return leads.get(id);
    if (keys.includes('phone')) fields.phone = normalizePhone(fields.phone);
    const setClause = keys.map((k) => `${k} = ?`).join(', ');
    const values = keys.map((k) => fields[k]);
    db.prepare(`UPDATE leads SET ${setClause}, updated_at = datetime('now') WHERE id = ?`).run(...values, id);
    return leads.get(id);
  },
  remove(id) {
    db.prepare('DELETE FROM leads WHERE id = ?').run(id);
  },
};

const notes = {
  listForLead(leadId) {
    return rowsToArray(db.prepare('SELECT * FROM notes WHERE lead_id = ? ORDER BY created_at DESC'), [leadId]);
  },
  create(leadId, text) {
    const result = db.prepare('INSERT INTO notes (lead_id, text) VALUES (?, ?)').run(leadId, text);
    return db.prepare('SELECT * FROM notes WHERE id = ?').get(Number(result.lastInsertRowid));
  },
  remove(id) {
    db.prepare('DELETE FROM notes WHERE id = ?').run(id);
  },
};

const reminders = {
  listForLead(leadId) {
    return rowsToArray(db.prepare('SELECT * FROM reminders WHERE lead_id = ? ORDER BY due_date ASC'), [leadId]);
  },
  listDueToday() {
    return rowsToArray(db.prepare(`
      SELECT reminders.*, leads.name AS lead_name, leads.phone AS lead_phone
      FROM reminders
      JOIN leads ON leads.id = reminders.lead_id
      WHERE reminders.done = 0 AND date(reminders.due_date) <= date('now')
      ORDER BY reminders.due_date ASC
    `));
  },
  create(leadId, { due_date, text }) {
    const result = db.prepare('INSERT INTO reminders (lead_id, due_date, text) VALUES (?, ?, ?)').run(leadId, due_date, text || null);
    return db.prepare('SELECT * FROM reminders WHERE id = ?').get(Number(result.lastInsertRowid));
  },
  setDone(id, done) {
    db.prepare('UPDATE reminders SET done = ? WHERE id = ?').run(done ? 1 : 0, id);
    return db.prepare('SELECT * FROM reminders WHERE id = ?').get(id);
  },
  remove(id) {
    db.prepare('DELETE FROM reminders WHERE id = ?').run(id);
  },
};

const templates = {
  list() {
    return rowsToArray(db.prepare('SELECT * FROM templates ORDER BY id ASC'));
  },
  create(name, body) {
    const result = db.prepare('INSERT INTO templates (name, body) VALUES (?, ?)').run(name, body);
    return db.prepare('SELECT * FROM templates WHERE id = ?').get(Number(result.lastInsertRowid));
  },
  update(id, { name, body }) {
    db.prepare('UPDATE templates SET name = ?, body = ? WHERE id = ?').run(name, body, id);
    return db.prepare('SELECT * FROM templates WHERE id = ?').get(id);
  },
  remove(id) {
    db.prepare('DELETE FROM templates WHERE id = ?').run(id);
  },
};

const messages = {
  listForLead(leadId) {
    return rowsToArray(db.prepare('SELECT * FROM messages WHERE lead_id = ? ORDER BY created_at ASC'), [leadId]);
  },
  create(leadId, { direction, body, wa_message_id }) {
    const result = db.prepare(
      'INSERT INTO messages (lead_id, direction, body, wa_message_id) VALUES (?, ?, ?, ?)'
    ).run(leadId, direction, body, wa_message_id || null);
    return db.prepare('SELECT * FROM messages WHERE id = ?').get(Number(result.lastInsertRowid));
  },
};

module.exports = { db, leads, notes, reminders, templates, messages };
