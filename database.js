const { createClient } = require('@libsql/client');

const db = createClient({
  url: process.env.TURSO_DATABASE_URL || 'file:censo_staff.db',
  authToken: process.env.TURSO_AUTH_TOKEN || undefined
});

async function initDB() {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      discord_id TEXT UNIQUE NOT NULL,
      avatar_url TEXT DEFAULT '',
      password_hash TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'pendiente',
      can_manage_access INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      discord_id TEXT UNIQUE NOT NULL,
      rank TEXT NOT NULL,
      rank_level INTEGER NOT NULL,
      encargado_de TEXT NOT NULL DEFAULT '[]',
      principal_de TEXT NOT NULL DEFAULT '[]',
      subrangos TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'Operativo',
      joined_at TEXT DEFAULT '',
      rank_obtained_at TEXT DEFAULT '',
      orientations INTEGER NOT NULL DEFAULT 0,
      promo_queued INTEGER NOT NULL DEFAULT 0,
      promo_target_rank TEXT DEFAULT '',
      promo_note TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      updated_by TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS staff_feedbacks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER NOT NULL,
      author_name TEXT NOT NULL,
      author_discord_id TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'Positivo',
      comment TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS staff_departures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      discord_id TEXT NOT NULL,
      rank TEXT NOT NULL,
      rank_level INTEGER NOT NULL DEFAULT 1,
      departure_type TEXT NOT NULL DEFAULT 'Baja Voluntaria',
      reason TEXT NOT NULL,
      joined_at TEXT DEFAULT '',
      departed_at TEXT NOT NULL,
      warns_at_departure INTEGER NOT NULL DEFAULT 0,
      orientations_at_departure INTEGER NOT NULL DEFAULT 0,
      areas_summary TEXT DEFAULT '',
      processed_by TEXT NOT NULL,
      processed_by_discord_id TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL DEFAULT '',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.execute("INSERT OR IGNORE INTO app_settings (key, value) VALUES ('min_orientations', '15')");

  const safeMigrations = [
    "ALTER TABLE staff ADD COLUMN joined_at TEXT DEFAULT ''",
    "ALTER TABLE staff ADD COLUMN rank_obtained_at TEXT DEFAULT ''",
    'ALTER TABLE staff ADD COLUMN orientations INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE staff ADD COLUMN promo_queued INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE staff ADD COLUMN promo_target_rank TEXT DEFAULT ''",
    "ALTER TABLE staff ADD COLUMN promo_note TEXT DEFAULT ''",
    'ALTER TABLE users ADD COLUMN can_manage_access INTEGER NOT NULL DEFAULT 0',
    "ALTER TABLE users ADD COLUMN avatar_url TEXT DEFAULT ''"
  ];

  for (const sql of safeMigrations) {
    try { await db.execute(sql); } catch {}
  }

  const mode = process.env.TURSO_DATABASE_URL ? 'Turso (Nube)' : 'SQLite Local';
  console.log(`✅ Base de datos Staff lista en modo: ${mode}`);
}

module.exports = { db, initDB };