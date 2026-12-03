const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { db, initDB } = require('./database');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'clave_secreta_censo_staff_2026';

// Catálogos oficiales ordenados de menor a mayor jerarquía
const RANKS = [
  'Moderador en pruebas',
  'Moderador',
  'Moderador avanzado',
  'Moderador experto',
  'Administrador junior',
  'Administrador',
  'Administrador superior'
];

const ENCARGADO_OPTIONS = [
  'Ninguno',
  'Encargado de ilegales',
  'Encargado de legales',
  'Encargado de EMS',
  'Encargado de Negocios',
  'Encargado de Eventos',
  'Encargado de Seguridad',
  'Encargado de Orientaciones'
];

const PRINCIPAL_OPTIONS = [
  'Ninguno',
  'Principal de Ilegales',
  'Principal de legales',
  'Principal de Negocio',
  'Principal de EMS',
  'Principal de Eventos',
  'Principal de Seguridad',
  'Principal de Orientación'
];

const SUBRANGOS_OPTIONS = [
  'Dar item',
  'Encargado de tebex',
  'Gestión de CK',
  'Gestión de baneos',
  'Entrevistador de Staff'
];

const STATUS_OPTIONS = [
  'Operativo',
  'Ausencia',
  'Bajo Rendimiento',
  'Inactivo'
];

app.use(express.json());

// Servir solo index.html y logo.png sin exponer server.js ni database.js
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/logo.png', (req, res) => {
  const logoPath = path.join(__dirname, 'logo.png');
  if (fs.existsSync(logoPath)) {
    return res.sendFile(logoPath);
  }
  return res.status(404).end();
});

// ========================
// MIDDLEWARES DE SEGURIDAD
// ========================

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token no proporcionado' });
  }

  const token = authHeader.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const result = await db.execute({
      sql: 'SELECT id, name, discord_id, role FROM users WHERE id = ?',
      args: [decoded.id]
    });

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Usuario no encontrado' });
    }

    req.user = result.rows[0];
    next();
  } catch {
    return res.status(401).json({ error: 'Sesión inválida o expirada' });
  }
}

function requireApproved(req, res, next) {
  if (!['owner', 'admin', 'lector'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Tu cuenta aún no tiene acceso autorizado' });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!['owner', 'admin'].includes(req.user.role)) {
    return res.status(403).json({ error: 'No tienes permisos para modificar el censo' });
  }
  next();
}

function requireOwner(req, res, next) {
  if (req.user.role !== 'owner') {
    return res.status(403).json({ error: 'Solo el Propietario Principal puede realizar esta acción' });
  }
  next();
}

function formatStaffRow(row) {
  let subrangos = [];
  try {
    subrangos = JSON.parse(row.subrangos || '[]');
  } catch {
    subrangos = [];
  }
  return {
    id: Number(row.id),
    name: row.name,
    discord_id: row.discord_id,
    rank: row.rank,
    rank_level: Number(row.rank_level),
    encargado_de: row.encargado_de,
    principal_de: row.principal_de,
    subrangos,
    status: row.status,
    notes: row.notes || '',
    updated_by: row.updated_by || '',
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

// ========================
// AUTENTICACIÓN Y CONFIG
// ========================

app.get('/api/config', (req, res) => {
  res.json({
    ranks: RANKS,
    encargadoOptions: ENCARGADO_OPTIONS,
    principalOptions: PRINCIPAL_OPTIONS,
    subrangosOptions: SUBRANGOS_OPTIONS,
    statusOptions: STATUS_OPTIONS
  });
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const name = (req.body.name || '').trim();
    const discord_id = (req.body.discord_id || '').trim();
    const password = req.body.password || '';

    if (!name || !discord_id || password.length < 6) {
      return res.status(400).json({
        error: 'Completa nombre, ID de Discord y una contraseña de al menos 6 caracteres.'
      });
    }

    const existing = await db.execute({
      sql: 'SELECT id FROM users WHERE discord_id = ?',
      args: [discord_id]
    });

    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Ese ID de Discord ya está registrado.' });
    }

    const countRes = await db.execute('SELECT COUNT(*) as total FROM users');
    const totalUsers = Number(countRes.rows[0].total);
    const ownerEnv = (process.env.OWNER_DISCORD_ID || '').trim();
    const isOwner = totalUsers === 0 || (ownerEnv !== '' && ownerEnv === discord_id);

    const role = isOwner ? 'owner' : 'pendiente';
    const password_hash = await bcrypt.hash(password, 10);

    const insertRes = await db.execute({
      sql: 'INSERT INTO users (name, discord_id, password_hash, role) VALUES (?, ?, ?, ?)',
      args: [name, discord_id, password_hash, role]
    });

    const newUserId = Number(insertRes.lastInsertRowid);
    const user = { id: newUserId, name, discord_id, role };
    const token = jwt.sign({ id: newUserId }, JWT_SECRET, { expiresIn: '7d' });

    io.emit('users:updated');
    res.status(201).json({ token, user });
  } catch (err) {
    console.error('Error en registro:', err);
    res.status(500).json({ error: 'Error interno al crear la cuenta.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const discord_id = (req.body.discord_id || '').trim();
    const password = req.body.password || '';

    if (!discord_id || !password) {
      return res.status(400).json({ error: 'Ingresa tu ID de Discord y contraseña.' });
    }

    const result = await db.execute({
      sql: 'SELECT * FROM users WHERE discord_id = ?',
      args: [discord_id]
    });

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Credenciales incorrectas.' });
    }

    const row = result.rows[0];
    const valid = await bcrypt.compare(password, row.password_hash);
    if (!valid) {
      return res.status(401).json({ error: 'Credenciales incorrectas.' });
    }

    const user = {
      id: Number(row.id),
      name: row.name,
      discord_id: row.discord_id,
      role: row.role
    };
    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });

    res.json({ token, user });
  } catch (err) {
    console.error('Error en login:', err);
    res.status(500).json({ error: 'Error interno al iniciar sesión.' });
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({
    user: {
      id: Number(req.user.id),
      name: req.user.name,
      discord_id: req.user.discord_id,
      role: req.user.role
    }
  });
});

// ========================
// CENSO DE STAFF
// ========================

app.get('/api/staff', requireAuth, requireApproved, async (req, res) => {
  try {
    const result = await db.execute(
      'SELECT * FROM staff ORDER BY rank_level ASC, name ASC'
    );
    res.json(result.rows.map(formatStaffRow));
  } catch (err) {
    console.error('Error al obtener staff:', err);
    res.status(500).json({ error: 'No se pudo cargar el censo.' });
  }
});

app.post('/api/staff', requireAuth, requireAdmin, async (req, res) => {
  try {
    const name = (req.body.name || '').trim();
    const discord_id = (req.body.discord_id || '').trim();
    const rank = req.body.rank;
    const encargado_de = ENCARGADO_OPTIONS.includes(req.body.encargado_de)
      ? req.body.encargado_de
      : 'Ninguno';
    const principal_de = PRINCIPAL_OPTIONS.includes(req.body.principal_de)
      ? req.body.principal_de
      : 'Ninguno';
    const subrangos = Array.isArray(req.body.subrangos)
      ? req.body.subrangos.filter((s) => SUBRANGOS_OPTIONS.includes(s))
      : [];
    const status = STATUS_OPTIONS.includes(req.body.status) ? req.body.status : 'Operativo';
    const notes = (req.body.notes || '').trim();

    const rankIndex = RANKS.indexOf(rank);
    if (!name || !discord_id || rankIndex === -1) {
      return res.status(400).json({ error: 'Nombre, ID de Discord y rango válido son obligatorios.' });
    }

    const exists = await db.execute({
      sql: 'SELECT id FROM staff WHERE discord_id = ?',
      args: [discord_id]
    });
    if (exists.rows.length > 0) {
      return res.status(409).json({ error: 'Ya existe un miembro del staff con ese ID de Discord.' });
    }

    const insertRes = await db.execute({
      sql: `INSERT INTO staff
            (name, discord_id, rank, rank_level, encargado_de, principal_de, subrangos, status, notes, updated_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        name,
        discord_id,
        rank,
        rankIndex + 1,
        encargado_de,
        principal_de,
        JSON.stringify(subrangos),
        status,
        notes,
        req.user.name
      ]
    });

    io.emit('staff:updated');
    res.status(201).json({ id: Number(insertRes.lastInsertRowid), message: 'Staff registrado.' });
  } catch (err) {
    console.error('Error al registrar staff:', err);
    res.status(500).json({ error: 'Error al guardar el registro.' });
  }
});

app.put('/api/staff/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const name = (req.body.name || '').trim();
    const discord_id = (req.body.discord_id || '').trim();
    const rank = req.body.rank;
    const encargado_de = ENCARGADO_OPTIONS.includes(req.body.encargado_de)
      ? req.body.encargado_de
      : 'Ninguno';
    const principal_de = PRINCIPAL_OPTIONS.includes(req.body.principal_de)
      ? req.body.principal_de
      : 'Ninguno';
    const subrangos = Array.isArray(req.body.subrangos)
      ? req.body.subrangos.filter((s) => SUBRANGOS_OPTIONS.includes(s))
      : [];
    const status = STATUS_OPTIONS.includes(req.body.status) ? req.body.status : 'Operativo';
    const notes = (req.body.notes || '').trim();

    const rankIndex = RANKS.indexOf(rank);
    if (!name || !discord_id || rankIndex === -1) {
      return res.status(400).json({ error: 'Datos inválidos para actualizar.' });
    }

    const dup = await db.execute({
      sql: 'SELECT id FROM staff WHERE discord_id = ? AND id != ?',
      args: [discord_id, id]
    });
    if (dup.rows.length > 0) {
      return res.status(409).json({ error: 'Ese ID de Discord ya pertenece a otro miembro.' });
    }

    await db.execute({
      sql: `UPDATE staff SET
            name = ?, discord_id = ?, rank = ?, rank_level = ?,
            encargado_de = ?, principal_de = ?, subrangos = ?,
            status = ?, notes = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
      args: [
        name,
        discord_id,
        rank,
        rankIndex + 1,
        encargado_de,
        principal_de,
        JSON.stringify(subrangos),
        status,
        notes,
        req.user.name,
        id
      ]
    });

    io.emit('staff:updated');
    res.json({ message: 'Registro actualizado.' });
  } catch (err) {
    console.error('Error al actualizar staff:', err);
    res.status(500).json({ error: 'Error al actualizar el registro.' });
  }
});

app.patch('/api/staff/:id/status', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = req.body.status;
    if (!STATUS_OPTIONS.includes(status)) {
      return res.status(400).json({ error: 'Estado no válido.' });
    }

    await db.execute({
      sql: 'UPDATE staff SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      args: [status, req.user.name, id]
    });

    io.emit('staff:updated');
    res.json({ message: 'Estado actualizado.' });
  } catch (err) {
    console.error('Error al cambiar estado:', err);
    res.status(500).json({ error: 'Error al actualizar estado.' });
  }
});

app.delete('/api/staff/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.execute({
      sql: 'DELETE FROM staff WHERE id = ?',
      args: [id]
    });

    io.emit('staff:updated');
    res.json({ message: 'Miembro eliminado del censo.' });
  } catch (err) {
    console.error('Error al eliminar staff:', err);
    res.status(500).json({ error: 'Error al eliminar registro.' });
  }
});

// ========================
// GESTIÓN DE ACCESOS (SOLO OWNER)
// ========================

app.get('/api/users', requireAuth, requireOwner, async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT id, name, discord_id, role, created_at
      FROM users
      ORDER BY CASE role
        WHEN 'owner' THEN 1
        WHEN 'pendiente' THEN 2
        WHEN 'admin' THEN 3
        WHEN 'lector' THEN 4
        ELSE 5
      END, created_at DESC
    `);

    res.json(
      result.rows.map((u) => ({
        id: Number(u.id),
        name: u.name,
        discord_id: u.discord_id,
        role: u.role,
        created_at: u.created_at
      }))
    );
  } catch (err) {
    console.error('Error al listar usuarios:', err);
    res.status(500).json({ error: 'Error al cargar cuentas.' });
  }
});

app.patch('/api/users/:id/role', requireAuth, requireOwner, async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    const newRole = req.body.role;

    if (!['admin', 'lector', 'pendiente', 'rechazado'].includes(newRole)) {
      return res.status(400).json({ error: 'Rol no válido.' });
    }

    if (targetId === Number(req.user.id)) {
      return res.status(400).json({ error: 'No puedes cambiar tu propio rol de Propietario.' });
    }

    await db.execute({
      sql: "UPDATE users SET role = ? WHERE id = ? AND role != 'owner'",
      args: [newRole, targetId]
    });

    io.emit('users:updated');
    io.emit('user:roleChanged', { userId: targetId, role: newRole });
    res.json({ message: 'Permiso actualizado.' });
  } catch (err) {
    console.error('Error al cambiar rol:', err);
    res.status(500).json({ error: 'No se pudo actualizar el permiso.' });
  }
});

app.delete('/api/users/:id', requireAuth, requireOwner, async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    if (targetId === Number(req.user.id)) {
      return res.status(400).json({ error: 'No puedes eliminar tu propia cuenta.' });
    }

    await db.execute({
      sql: "DELETE FROM users WHERE id = ? AND role != 'owner'",
      args: [targetId]
    });

    io.emit('users:updated');
    io.emit('user:roleChanged', { userId: targetId, role: 'deleted' });
    res.json({ message: 'Cuenta eliminada.' });
  } catch (err) {
    console.error('Error al eliminar usuario:', err);
    res.status(500).json({ error: 'Error al eliminar la cuenta.' });
  }
});

// ========================
// ARRANQUE
// ========================

initDB()
  .then(() => {
    server.listen(PORT, () => {
      console.log(`🚀 Censo de Staff corriendo en el puerto ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('❌ Error al iniciar la base de datos:', err);
    process.exit(1);
  });