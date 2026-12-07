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

// Catálogo oficial de rangos (ordenados de menor a mayor jerarquía)
const RANKS_META = [
  {
    level: 1,
    name: 'Moderador En Pruebas',
    emoji: '📕',
    weeksToPromote: 2,
    nextRank: 'Moderador',
    color: '#fca5a5',
    border: '#dc2626',
    bg: 'rgba(220, 38, 38, 0.16)'
  },
  {
    level: 2,
    name: 'Moderador',
    emoji: '📗',
    weeksToPromote: 2,
    nextRank: 'Moderador Avanzado',
    color: '#86efac',
    border: '#22c55e',
    bg: 'rgba(34, 197, 94, 0.16)'
  },
  {
    level: 3,
    name: 'Moderador Avanzado',
    emoji: '🔰',
    weeksToPromote: 2,
    nextRank: 'Moderador Experto',
    color: '#bef264',
    border: '#84cc16',
    bg: 'rgba(132, 204, 22, 0.16)'
  },
  {
    level: 4,
    name: 'Moderador Experto',
    emoji: '📘',
    weeksToPromote: 4,
    nextRank: 'Administrador Junior',
    color: '#7dd3fc',
    border: '#38bdf8',
    bg: 'rgba(56, 189, 248, 0.16)'
  },
  {
    level: 5,
    name: 'Administrador Junior',
    emoji: '🎓',
    weeksToPromote: 4,
    nextRank: 'Administrador',
    color: '#fdba74',
    border: '#f97316',
    bg: 'rgba(249, 115, 22, 0.16)'
  },
  {
    level: 6,
    name: 'Administrador',
    emoji: '💎',
    weeksToPromote: 6,
    nextRank: 'Administrador Superior',
    color: '#38bdf8',
    border: '#0ea5e9',
    bg: 'rgba(14, 165, 233, 0.18)'
  },
  {
    level: 7,
    name: 'Administrador Superior',
    emoji: '✨',
    weeksToPromote: 0,
    nextRank: null,
    color: '#fde047',
    border: '#eab308',
    bg: 'rgba(234, 179, 8, 0.18)'
  }
];

const ENCARGADO_META = [
  { name: 'Encargado de Ilegales', emoji: '🎩', color: '#fda4af', border: '#e11d48', bg: 'rgba(225, 29, 72, 0.16)' },
  { name: 'Encargado de Legales', emoji: '🚓', color: '#93c5fd', border: '#3b82f6', bg: 'rgba(59, 130, 246, 0.16)' },
  { name: 'Encargado de EMS', emoji: '🚑', color: '#f9a8d4', border: '#ec4899', bg: 'rgba(236, 72, 153, 0.18)' },
  { name: 'Encargado de Negocios', emoji: '💼', color: '#fcd34d', border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.16)' },
  { name: 'Encargado de Eventos', emoji: '🎉', color: '#d8b4fe', border: '#a855f7', bg: 'rgba(168, 85, 247, 0.16)' },
  { name: 'Encargado de Seguridad', emoji: '🛡️', color: '#67e8f9', border: '#06b6d4', bg: 'rgba(6, 182, 212, 0.16)' },
  { name: 'Encargado de Orientaciones', emoji: '🧭', color: '#6ee7b7', border: '#10b981', bg: 'rgba(16, 185, 129, 0.16)' }
];

const PRINCIPAL_META = [
  { name: 'Principal de Ilegales', emoji: '🎩', color: '#fecdd3', border: '#be123c', bg: 'rgba(190, 18, 60, 0.25)' },
  { name: 'Principal de Legales', emoji: '🚓', color: '#bfdbfe', border: '#2563eb', bg: 'rgba(37, 99, 235, 0.25)' },
  { name: 'Principal de EMS', emoji: '🚑', color: '#fbcfe8', border: '#db2777', bg: 'rgba(219, 39, 119, 0.26)' },
  { name: 'Principal de Negocio', emoji: '💼', color: '#fde68a', border: '#d97706', bg: 'rgba(217, 119, 6, 0.25)' },
  { name: 'Principal de Eventos', emoji: '🎉', color: '#e9d5ff', border: '#9333ea', bg: 'rgba(147, 51, 234, 0.25)' },
  { name: 'Principal de Seguridad', emoji: '🛡️', color: '#a5f3fc', border: '#0891b2', bg: 'rgba(8, 145, 178, 0.25)' },
  { name: 'Principal de Orientación', emoji: '🧭', color: '#a7f3d0', border: '#059669', bg: 'rgba(5, 150, 105, 0.25)' }
];

const SUBRANGOS_META = [
  { name: 'Dar item', emoji: '🎁', color: '#fde047', border: '#a16207', bg: 'rgba(161, 98, 7, 0.24)' },
  { name: 'Gestión de CKs', emoji: '💀', color: '#facc15', border: '#854d0e', bg: 'rgba(133, 77, 14, 0.24)' },
  { name: 'Gestión de Baneos', emoji: '🔨', color: '#fda4af', border: '#9f1239', bg: 'rgba(159, 18, 57, 0.26)' },
  { name: 'Dar roles', emoji: '🏷️', color: '#5eead4', border: '#0f766e', bg: 'rgba(15, 118, 110, 0.26)' },
  { name: 'Entrevistador de Staff', emoji: '🎙️', color: '#fdba74', border: '#9a3412', bg: 'rgba(154, 52, 18, 0.24)' },
  { name: 'Instructor de Staff', emoji: '🧑‍🏫', color: '#cbd5e1', border: '#475569', bg: 'rgba(71, 85, 105, 0.28)' },
  { name: 'Security Helper', emoji: '🔒', color: '#f9a8d4', border: '#881337', bg: 'rgba(136, 19, 55, 0.28)' },
  { name: 'Soporte de Ventas', emoji: '💳', color: '#f0abfc', border: '#a21caf', bg: 'rgba(162, 28, 175, 0.28)' },
  { name: 'Encargado de Vehículo', emoji: '🚗', color: '#f472b6', border: '#9d174d', bg: 'rgba(157, 23, 77, 0.26)' },
  { name: 'Encargado de Tebex', emoji: '🛒', color: '#fbcfe8', border: '#db2777', bg: 'rgba(219, 39, 119, 0.24)' }
];

const STATUS_META = [
  { name: 'Operativo', emoji: '🟢', color: '#6ee7b7', border: '#10b981', bg: 'rgba(16, 185, 129, 0.16)' },
  { name: 'Ausencia', emoji: '🟡', color: '#fcd34d', border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.16)' },
  { name: 'Bajo Rendimiento', emoji: '🟠', color: '#fdba74', border: '#f97316', bg: 'rgba(249, 115, 22, 0.16)' },
  { name: 'Inactivo', emoji: '🔴', color: '#fca5a5', border: '#ef4444', bg: 'rgba(239, 68, 68, 0.16)' }
];

const FEEDBACK_TYPES = [
  { name: 'Positivo', emoji: '🌟', color: '#6ee7b7', border: '#10b981', bg: 'rgba(16, 185, 129, 0.16)' },
  { name: 'Neutral', emoji: '📝', color: '#93c5fd', border: '#3b82f6', bg: 'rgba(59, 130, 246, 0.16)' },
  { name: 'Warn', emoji: '⚠️', color: '#fcd34d', border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.18)' },
  { name: 'Falta Grave', emoji: '🚨', color: '#fca5a5', border: '#ef4444', bg: 'rgba(239, 68, 68, 0.18)' },
  { name: 'Ascenso', emoji: '🚀', color: '#f472b6', border: '#ec4899', bg: 'rgba(236, 72, 153, 0.18)' }
];

const MAX_WARNS = 3;

const ALIAS_MAP = {
  'gestion de ck': 'gestion de cks',
  'llamado de atencion': 'warn'
};

function normalizeKey(str) {
  const clean = String(str || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return ALIAS_MAP[clean] || clean;
}

function normalizeFeedbackType(type) {
  const key = normalizeKey(type);
  const found = FEEDBACK_TYPES.find((t) => normalizeKey(t.name) === key);
  return found ? found.name : 'Positivo';
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function findRankMeta(rankName) {
  const key = normalizeKey(rankName);
  return RANKS_META.find((r) => normalizeKey(r.name) === key) || null;
}

function normalizeMultiList(raw, validMetaList) {
  let items = [];
  if (Array.isArray(raw)) {
    items = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) items = parsed;
      } catch {
        items = [];
      }
    } else if (trimmed && normalizeKey(trimmed) !== 'ninguno') {
      items = [trimmed];
    }
  }

  const normalized = [];
  for (const item of items) {
    const key = normalizeKey(item);
    const match = validMetaList.find((m) => normalizeKey(m.name) === key);
    if (match && !normalized.includes(match.name)) {
      normalized.push(match.name);
    }
  }
  return normalized;
}

function formatUserRow(row) {
  const isOwner = row.role === 'owner';
  const isApproved = ['owner', 'admin', 'lector'].includes(row.role);
  return {
    id: Number(row.id),
    name: row.name,
    discord_id: row.discord_id,
    role: row.role,
    can_manage_access: isOwner ? true : isApproved && Boolean(Number(row.can_manage_access || 0)),
    created_at: row.created_at
  };
}

function formatStaffRow(row) {
  const rankMeta = findRankMeta(row.rank) || RANKS_META[0];
  const fallbackDate = row.created_at ? String(row.created_at).slice(0, 10) : todayISO();

  return {
    id: Number(row.id),
    name: row.name,
    discord_id: row.discord_id,
    rank: rankMeta.name,
    rank_level: rankMeta.level,
    encargado_de: normalizeMultiList(row.encargado_de, ENCARGADO_META),
    principal_de: normalizeMultiList(row.principal_de, PRINCIPAL_META),
    subrangos: normalizeMultiList(row.subrangos, SUBRANGOS_META),
    status: STATUS_META.some((s) => s.name === row.status) ? row.status : 'Operativo',
    joined_at: row.joined_at && String(row.joined_at).trim() ? String(row.joined_at).slice(0, 10) : fallbackDate,
    rank_obtained_at:
      row.rank_obtained_at && String(row.rank_obtained_at).trim()
        ? String(row.rank_obtained_at).slice(0, 10)
        : fallbackDate,
    notes: row.notes || '',
    updated_by: row.updated_by || '',
    feedback_count: Number(row.feedback_count || 0),
    warn_count: Number(row.warn_count || 0),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

app.use(express.json());

// Servir solo index.html y logo.png
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.get('/logo.png', (req, res) => {
  const logoPath = path.join(__dirname, 'logo.png');
  if (fs.existsSync(logoPath)) return res.sendFile(logoPath);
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
      sql: 'SELECT id, name, discord_id, role, can_manage_access, created_at FROM users WHERE id = ?',
      args: [decoded.id]
    });

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Usuario no encontrado' });
    }

    req.user = formatUserRow(result.rows[0]);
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

function requireAccessManager(req, res, next) {
  if (!req.user.can_manage_access) {
    return res.status(403).json({ error: 'No tienes permiso para ver ni gestionar accesos de la página' });
  }
  next();
}

function requireOwner(req, res, next) {
  if (req.user.role !== 'owner') {
    return res.status(403).json({ error: 'Solo el Propietario Principal puede realizar esta acción' });
  }
  next();
}

// ========================
// CONFIG & AUTENTICACIÓN
// ========================

app.get('/api/config', (req, res) => {
  res.json({
    ranksMeta: RANKS_META,
    encargadoMeta: ENCARGADO_META,
    principalMeta: PRINCIPAL_META,
    subrangosMeta: SUBRANGOS_META,
    statusMeta: STATUS_META,
    feedbackTypes: FEEDBACK_TYPES,
    maxWarns: MAX_WARNS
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
    const canManage = isOwner ? 1 : 0;
    const password_hash = await bcrypt.hash(password, 10);

    const insertRes = await db.execute({
      sql: 'INSERT INTO users (name, discord_id, password_hash, role, can_manage_access) VALUES (?, ?, ?, ?, ?)',
      args: [name, discord_id, password_hash, role, canManage]
    });

    const newUserId = Number(insertRes.lastInsertRowid);
    const user = { id: newUserId, name, discord_id, role, can_manage_access: isOwner };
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

    const user = formatUserRow(row);
    const token = jwt.sign({ id: user.id }, JWT_SECRET, { expiresIn: '7d' });

    res.json({ token, user });
  } catch (err) {
    console.error('Error en login:', err);
    res.status(500).json({ error: 'Error interno al iniciar sesión.' });
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// ========================
// CENSO DE STAFF
// ========================

app.get('/api/staff', requireAuth, requireApproved, async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT s.*,
        (SELECT COUNT(*) FROM staff_feedbacks f WHERE f.staff_id = s.id) AS feedback_count,
        (SELECT COUNT(*) FROM staff_feedbacks f WHERE f.staff_id = s.id AND f.type IN ('Warn', 'Llamado de Atención')) AS warn_count
      FROM staff s
      ORDER BY s.rank_level ASC, s.name ASC
    `);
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
    const rankMeta = findRankMeta(req.body.rank);
    const encargado_de = normalizeMultiList(req.body.encargado_de, ENCARGADO_META);
    const principal_de = normalizeMultiList(req.body.principal_de, PRINCIPAL_META);
    const subrangos = normalizeMultiList(req.body.subrangos, SUBRANGOS_META);
    const status = STATUS_META.some((s) => s.name === req.body.status) ? req.body.status : 'Operativo';
    const joined_at = (req.body.joined_at || '').trim() || todayISO();
    const rank_obtained_at = (req.body.rank_obtained_at || '').trim() || joined_at;
    const notes = (req.body.notes || '').trim();

    if (!name || !discord_id || !rankMeta) {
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
            (name, discord_id, rank, rank_level, encargado_de, principal_de, subrangos, status, joined_at, rank_obtained_at, notes, updated_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        name,
        discord_id,
        rankMeta.name,
        rankMeta.level,
        JSON.stringify(encargado_de),
        JSON.stringify(principal_de),
        JSON.stringify(subrangos),
        status,
        joined_at,
        rank_obtained_at,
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
    const rankMeta = findRankMeta(req.body.rank);
    const encargado_de = normalizeMultiList(req.body.encargado_de, ENCARGADO_META);
    const principal_de = normalizeMultiList(req.body.principal_de, PRINCIPAL_META);
    const subrangos = normalizeMultiList(req.body.subrangos, SUBRANGOS_META);
    const status = STATUS_META.some((s) => s.name === req.body.status) ? req.body.status : 'Operativo';
    const joined_at = (req.body.joined_at || '').trim() || todayISO();
    const rank_obtained_at = (req.body.rank_obtained_at || '').trim() || todayISO();
    const notes = (req.body.notes || '').trim();

    if (!name || !discord_id || !rankMeta) {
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
            status = ?, joined_at = ?, rank_obtained_at = ?, notes = ?,
            updated_by = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
      args: [
        name,
        discord_id,
        rankMeta.name,
        rankMeta.level,
        JSON.stringify(encargado_de),
        JSON.stringify(principal_de),
        JSON.stringify(subrangos),
        status,
        joined_at,
        rank_obtained_at,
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

app.post('/api/staff/:id/promote', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const currentRes = await db.execute({ sql: 'SELECT * FROM staff WHERE id = ?', args: [id] });
    if (currentRes.rows.length === 0) {
      return res.status(404).json({ error: 'Miembro no encontrado.' });
    }

    const member = formatStaffRow(currentRes.rows[0]);
    const nextMeta = RANKS_META.find((r) => r.level === member.rank_level + 1);
    if (!nextMeta) {
      return res.status(400).json({ error: 'Ya posee el rango máximo.' });
    }

    const today = todayISO();
    await db.execute({
      sql: `UPDATE staff SET rank = ?, rank_level = ?, rank_obtained_at = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      args: [nextMeta.name, nextMeta.level, today, req.user.name, id]
    });

    await db.execute({
      sql: `INSERT INTO staff_feedbacks (staff_id, author_name, author_discord_id, type, comment) VALUES (?, ?, ?, ?, ?)`,
      args: [
        id,
        req.user.name,
        req.user.discord_id,
        'Ascenso',
        `Ascendido de ${member.rank} a ${nextMeta.emoji} ${nextMeta.name}.`
      ]
    });

    io.emit('staff:updated');
    io.emit('feedback:updated', { staffId: id });
    res.json({ message: `Ascendido a ${nextMeta.name}` });
  } catch (err) {
    console.error('Error al ascender staff:', err);
    res.status(500).json({ error: 'No se pudo realizar el ascenso.' });
  }
});

app.patch('/api/staff/:id/status', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = req.body.status;
    if (!STATUS_META.some((s) => s.name === status)) {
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
    await db.execute({ sql: 'DELETE FROM staff_feedbacks WHERE staff_id = ?', args: [id] });
    await db.execute({ sql: 'DELETE FROM staff WHERE id = ?', args: [id] });

    io.emit('staff:updated');
    res.json({ message: 'Miembro eliminado del censo.' });
  } catch (err) {
    console.error('Error al eliminar staff:', err);
    res.status(500).json({ error: 'Error al eliminar registro.' });
  }
});

// ========================
// FEEDBACKS & WARNS POR STAFF
// ========================

app.get('/api/staff/:id/feedbacks', requireAuth, requireApproved, async (req, res) => {
  try {
    const staffId = Number(req.params.id);
    const result = await db.execute({
      sql: 'SELECT * FROM staff_feedbacks WHERE staff_id = ? ORDER BY created_at DESC, id DESC',
      args: [staffId]
    });

    res.json(
      result.rows.map((f) => ({
        id: Number(f.id),
        staff_id: Number(f.staff_id),
        author_name: f.author_name,
        author_discord_id: f.author_discord_id,
        type: normalizeFeedbackType(f.type),
        comment: f.comment,
        created_at: f.created_at
      }))
    );
  } catch (err) {
    console.error('Error al cargar feedbacks:', err);
    res.status(500).json({ error: 'No se pudieron cargar los feedbacks.' });
  }
});

app.post('/api/staff/:id/feedbacks', requireAuth, requireAdmin, async (req, res) => {
  try {
    const staffId = Number(req.params.id);
    const type = normalizeFeedbackType(req.body.type);
    const comment = (req.body.comment || '').trim();

    if (!comment) {
      return res.status(400).json({ error: 'Escribe un comentario para el feedback.' });
    }

    const staffRes = await db.execute({
      sql: 'SELECT id, name, discord_id FROM staff WHERE id = ?',
      args: [staffId]
    });
    if (staffRes.rows.length === 0) {
      return res.status(404).json({ error: 'Miembro del staff no encontrado.' });
    }
    const staffMember = staffRes.rows[0];

    await db.execute({
      sql: 'INSERT INTO staff_feedbacks (staff_id, author_name, author_discord_id, type, comment) VALUES (?, ?, ?, ?, ?)',
      args: [staffId, req.user.name, req.user.discord_id, type, comment]
    });

    const warnRes = await db.execute({
      sql: "SELECT COUNT(*) AS total FROM staff_feedbacks WHERE staff_id = ? AND type IN ('Warn', 'Llamado de Atención')",
      args: [staffId]
    });
    const warnCount = Number(warnRes.rows[0].total || 0);
    const reachedBaja = type === 'Warn' && warnCount >= MAX_WARNS;

    io.emit('feedback:updated', { staffId });
    io.emit('staff:updated');

    if (reachedBaja) {
      io.emit('warn:bajaAlert', {
        staffId,
        staffName: staffMember.name,
        discordId: staffMember.discord_id,
        warnCount,
        authorName: req.user.name
      });
    }

    res.status(201).json({
      message: type === 'Warn' ? `Warn registrado (${warnCount}/${MAX_WARNS}).` : 'Feedback agregado.',
      warn_count: warnCount,
      reached_baja: reachedBaja,
      staff_name: staffMember.name
    });
  } catch (err) {
    console.error('Error al guardar feedback:', err);
    res.status(500).json({ error: 'No se pudo guardar el feedback.' });
  }
});

app.delete('/api/feedbacks/:feedbackId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const feedbackId = Number(req.params.feedbackId);
    const existing = await db.execute({
      sql: 'SELECT staff_id FROM staff_feedbacks WHERE id = ?',
      args: [feedbackId]
    });

    if (existing.rows.length === 0) {
      return res.status(404).json({ error: 'Feedback no encontrado.' });
    }

    const staffId = Number(existing.rows[0].staff_id);
    await db.execute({ sql: 'DELETE FROM staff_feedbacks WHERE id = ?', args: [feedbackId] });

    io.emit('feedback:updated', { staffId });
    io.emit('staff:updated');
    res.json({ message: 'Registro eliminado.' });
  } catch (err) {
    console.error('Error al eliminar feedback:', err);
    res.status(500).json({ error: 'No se pudo eliminar el registro.' });
  }
});

// ========================
// GESTIÓN DE ACCESOS (SOLO PROPIETARIO Y GESTORES AUTORIZADOS)
// ========================

app.get('/api/users', requireAuth, requireAccessManager, async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT id, name, discord_id, role, can_manage_access, created_at
      FROM users
      ORDER BY CASE
        WHEN role = 'owner' THEN 1
        WHEN role = 'pendiente' THEN 2
        WHEN can_manage_access = 1 THEN 3
        WHEN role = 'admin' THEN 4
        WHEN role = 'lector' THEN 5
        ELSE 6
      END, created_at DESC
    `);

    res.json(result.rows.map(formatUserRow));
  } catch (err) {
    console.error('Error al listar usuarios:', err);
    res.status(500).json({ error: 'Error al cargar cuentas.' });
  }
});

app.patch('/api/users/:id/role', requireAuth, requireAccessManager, async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    const newRole = req.body.role;

    if (!['admin', 'lector', 'pendiente', 'rechazado'].includes(newRole)) {
      return res.status(400).json({ error: 'Rol no válido.' });
    }

    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'No puedes cambiar tu propio rol.' });
    }

    const targetRes = await db.execute({
      sql: 'SELECT id, role, can_manage_access FROM users WHERE id = ?',
      args: [targetId]
    });
    if (targetRes.rows.length === 0) {
      return res.status(404).json({ error: 'Cuenta no encontrada.' });
    }

    const target = targetRes.rows[0];
    if (target.role === 'owner') {
      return res.status(403).json({ error: 'No puedes modificar la cuenta del Propietario Principal.' });
    }

    if (req.user.role !== 'owner' && Boolean(Number(target.can_manage_access || 0))) {
      return res.status(403).json({ error: 'Solo el Propietario Principal puede modificar a otro Gestor de Accesos.' });
    }

    const keepAccessPerm = ['admin', 'lector'].includes(newRole) ? Number(target.can_manage_access || 0) : 0;

    await db.execute({
      sql: "UPDATE users SET role = ?, can_manage_access = ? WHERE id = ? AND role != 'owner'",
      args: [newRole, keepAccessPerm, targetId]
    });

    io.emit('users:updated');
    io.emit('user:roleChanged', {
      userId: targetId,
      role: newRole,
      can_manage_access: Boolean(keepAccessPerm)
    });
    res.json({ message: 'Permiso actualizado.' });
  } catch (err) {
    console.error('Error al cambiar rol:', err);
    res.status(500).json({ error: 'No se pudo actualizar el permiso.' });
  }
});

// EXCLUSIVO DEL PROPIETARIO: elegir quién más puede ver y usar Gestión de Accesos
app.patch('/api/users/:id/access-permission', requireAuth, requireOwner, async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    const allow = Boolean(req.body.can_manage_access);

    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'Como Propietario siempre tienes este permiso.' });
    }

    const targetRes = await db.execute({
      sql: 'SELECT id, role FROM users WHERE id = ?',
      args: [targetId]
    });
    if (targetRes.rows.length === 0) {
      return res.status(404).json({ error: 'Cuenta no encontrada.' });
    }

    const target = targetRes.rows[0];
    if (target.role === 'owner') {
      return res.status(400).json({ error: 'No se puede modificar al Propietario.' });
    }

    if (allow && !['admin', 'lector'].includes(target.role)) {
      return res.status(400).json({
        error: 'Primero aprueba esta cuenta como Admin o Solo Lectura antes de darle Gestión de Accesos.'
      });
    }

    await db.execute({
      sql: "UPDATE users SET can_manage_access = ? WHERE id = ? AND role != 'owner'",
      args: [allow ? 1 : 0, targetId]
    });

    io.emit('users:updated');
    io.emit('user:roleChanged', {
      userId: targetId,
      role: target.role,
      can_manage_access: allow
    });
    res.json({
      message: allow
        ? 'Ahora esta cuenta puede ver y usar Gestión de Accesos.'
        : 'Se retiró el acceso a Gestión de Accesos.'
    });
  } catch (err) {
    console.error('Error al cambiar permiso de gestión de accesos:', err);
    res.status(500).json({ error: 'No se pudo actualizar el permiso de gestor.' });
  }
});

app.delete('/api/users/:id', requireAuth, requireAccessManager, async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'No puedes eliminar tu propia cuenta.' });
    }

    const targetRes = await db.execute({
      sql: 'SELECT id, role, can_manage_access FROM users WHERE id = ?',
      args: [targetId]
    });
    if (targetRes.rows.length === 0) {
      return res.status(404).json({ error: 'Cuenta no encontrada.' });
    }

    const target = targetRes.rows[0];
    if (target.role === 'owner') {
      return res.status(403).json({ error: 'No puedes eliminar al Propietario Principal.' });
    }

    if (req.user.role !== 'owner' && Boolean(Number(target.can_manage_access || 0))) {
      return res.status(403).json({ error: 'Solo el Propietario Principal puede eliminar a un Gestor de Accesos.' });
    }

    await db.execute({
      sql: "DELETE FROM users WHERE id = ? AND role != 'owner'",
      args: [targetId]
    });

    io.emit('users:updated');
    io.emit('user:roleChanged', { userId: targetId, role: 'deleted', can_manage_access: false });
    res.json({ message: 'Cuenta eliminada.' });
  } catch (err) {
    console.error('Error al eliminar usuario:', err);
    res.status(500).json({ error: 'Error al eliminar la cuenta.' });
  }
});

// ========================
// ARRANQUE Y MIGRACIÓN AUTOMÁTICA DE WARNS
// ========================

initDB()
  .then(async () => {
    try {
      await db.execute("UPDATE staff_feedbacks SET type = 'Warn' WHERE type = 'Llamado de Atención'");
    } catch {
      // Continuar si la tabla está vacía o ya migrada
    }

    server.listen(PORT, () => {
      console.log(`🚀 Censo de Staff corriendo en el puerto ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('❌ Error al iniciar la base de datos:', err);
    process.exit(1);
  });