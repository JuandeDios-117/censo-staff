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
      encargado_de TEXT NOT NULL DEFAULT 'Ninguno',
      principal_de TEXT NOT NULL DEFAULT 'Ninguno',
      subrangos TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'Operativo',
      notes TEXT DEFAULT '',
      updated_by TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  const mode = process.env.TURSO_DATABASE_URL ? 'Turso (Nube)' : 'SQLite Local';
  console.log(`✅ Base de datos lista en modo: ${mode}`);
}

module.exports = { db, initDB };