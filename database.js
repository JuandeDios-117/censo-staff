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
      password_hash TEXT NOT NULL,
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

  // Migraciones seguras para bases de datos ya existentes en Turso
  const safeMigrations = [
    "ALTER TABLE staff ADD COLUMN joined_at TEXT DEFAULT ''",
    "ALTER TABLE staff ADD COLUMN rank_obtained_at TEXT DEFAULT ''",
    "ALTER TABLE users ADD COLUMN can_manage_access INTEGER NOT NULL DEFAULT 0"
  ];

  for (const sql of safeMigrations) {
    try {
      await db.execute(sql);
    } catch {
      // La columna ya existe
    }
  }

  const mode = process.env.TURSO_DATABASE_URL ? 'Turso (Nube)' : 'SQLite Local';
  console.log(`✅ Base de datos lista en modo: ${mode}`);
}

module.exports = { db, initDB };