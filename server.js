const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { db, initDB } = require('./database');

const app = express();
app.set('trust proxy', 1);

const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'clave_secreta_censo_staff_2026';

// OAuth2 Discord (solo lectura de cuenta) y Propietarios
const DISCORD_CLIENT_ID = (process.env.DISCORD_CLIENT_ID || '').trim();
const DISCORD_CLIENT_SECRET = (process.env.DISCORD_CLIENT_SECRET || '').trim();
const DISCORD_REDIRECT_URI = (process.env.DISCORD_REDIRECT_URI || '').trim();
const OWNER_DISCORD_IDS = new Set(
  [
    ...(process.env.OWNER_DISCORD_ID || '').split(','),
    ...(process.env.OWNER_DISCORD_ID_2 || '').split(',')
  ]
    .map((id) => id.replace(/\D/g, '').trim())
    .filter(Boolean)
);

const MAX_WARNS = 3;
const DEFAULT_MIN_ORIENTATIONS = 15;
const MAX_ORIENTATION_RANK_LEVEL = 4; // Moderador En Pruebas (1) hasta Moderador Experto (4)

const RANKS_META = [
  { level: 1, name: 'Moderador En Pruebas', emoji: '📕', weeksToPromote: 2, nextRank: 'Moderador', requiresOrientations: true, color: '#fca5a5', border: '#dc2626', bg: 'rgba(220, 38, 38, 0.14)' },
  { level: 2, name: 'Moderador', emoji: '📗', weeksToPromote: 2, nextRank: 'Moderador Avanzado', requiresOrientations: true, color: '#86efac', border: '#22c55e', bg: 'rgba(34, 197, 94, 0.14)' },
  { level: 3, name: 'Moderador Avanzado', emoji: '🔰', weeksToPromote: 2, nextRank: 'Moderador Experto', requiresOrientations: true, color: '#bef264', border: '#84cc16', bg: 'rgba(132, 204, 22, 0.14)' },
  { level: 4, name: 'Moderador Experto', emoji: '📘', weeksToPromote: 4, nextRank: 'Administrador Junior', requiresOrientations: true, color: '#7dd3fc', border: '#38bdf8', bg: 'rgba(56, 189, 248, 0.14)' },
  { level: 5, name: 'Administrador Junior', emoji: '🎓', weeksToPromote: 4, nextRank: 'Administrador', requiresOrientations: false, color: '#fdba74', border: '#f97316', bg: 'rgba(249, 115, 22, 0.14)' },
  { level: 6, name: 'Administrador', emoji: '💎', weeksToPromote: 6, nextRank: 'Administrador Superior', requiresOrientations: false, color: '#38bdf8', border: '#0ea5e9', bg: 'rgba(14, 165, 233, 0.16)' },
  { level: 7, name: 'Administrador Superior', emoji: '✨', weeksToPromote: 0, nextRank: null, requiresOrientations: false, color: '#fde047', border: '#eab308', bg: 'rgba(234, 179, 8, 0.16)' }
];

const ENCARGADO_META = [
  { name: 'Encargado de Ilegales', emoji: '🎩', color: '#fda4af', border: '#e11d48', bg: 'rgba(225, 29, 72, 0.14)' },
  { name: 'Encargado de Legales', emoji: '🚓', color: '#93c5fd', border: '#3b82f6', bg: 'rgba(59, 130, 246, 0.14)' },
  { name: 'Encargado de EMS', emoji: '🚑', color: '#f9a8d4', border: '#ec4899', bg: 'rgba(236, 72, 153, 0.16)' },
  { name: 'Encargado de Negocios', emoji: '💼', color: '#fcd34d', border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.14)' },
  { name: 'Encargado de Eventos', emoji: '🎉', color: '#d8b4fe', border: '#a855f7', bg: 'rgba(168, 85, 247, 0.14)' },
  { name: 'Encargado de Seguridad', emoji: '🛡️', color: '#67e8f9', border: '#06b6d4', bg: 'rgba(6, 182, 212, 0.14)' },
  { name: 'Encargado de Orientaciones', emoji: '🧭', color: '#6ee7b7', border: '#10b981', bg: 'rgba(16, 185, 129, 0.14)' }
];

const PRINCIPAL_META = [
  { name: 'Principal de Ilegales', emoji: '🎩', color: '#fecdd3', border: '#be123c', bg: 'rgba(190, 18, 60, 0.22)' },
  { name: 'Principal de Legales', emoji: '🚓', color: '#bfdbfe', border: '#2563eb', bg: 'rgba(37, 99, 235, 0.22)' },
  { name: 'Principal de EMS', emoji: '🚑', color: '#fbcfe8', border: '#db2777', bg: 'rgba(219, 39, 119, 0.22)' },
  { name: 'Principal de Negocio', emoji: '💼', color: '#fde68a', border: '#d97706', bg: 'rgba(217, 119, 6, 0.22)' },
  { name: 'Principal de Eventos', emoji: '🎉', color: '#e9d5ff', border: '#9333ea', bg: 'rgba(147, 51, 234, 0.22)' },
  { name: 'Principal de Seguridad', emoji: '🛡️', color: '#a5f3fc', border: '#0891b2', bg: 'rgba(8, 145, 178, 0.22)' },
  { name: 'Principal de Orientación', emoji: '🧭', color: '#a7f3d0', border: '#059669', bg: 'rgba(5, 150, 105, 0.22)' }
];

const SUBRANGOS_META = [
  { name: 'Dar item', emoji: '🎁', color: '#fde047', border: '#a16207', bg: 'rgba(161, 98, 7, 0.2)' },
  { name: 'Gestión de CKs', emoji: '💀', color: '#facc15', border: '#854d0e', bg: 'rgba(133, 77, 14, 0.2)' },
  { name: 'Gestión de Baneos', emoji: '🔨', color: '#fda4af', border: '#9f1239', bg: 'rgba(159, 18, 57, 0.22)' },
  { name: 'Dar roles', emoji: '🏷️', color: '#5eead4', border: '#0f766e', bg: 'rgba(15, 118, 110, 0.22)' },
  { name: 'Entrevistador de Staff', emoji: '🎙️', color: '#fdba74', border: '#9a3412', bg: 'rgba(154, 52, 18, 0.2)' },
  { name: 'Instructor de Staff', emoji: '🧑‍🏫', color: '#cbd5e1', border: '#475569', bg: 'rgba(71, 85, 105, 0.24)' },
  { name: 'Security Helper', emoji: '🔒', color: '#f9a8d4', border: '#881337', bg: 'rgba(136, 19, 55, 0.24)' },
  { name: 'Soporte de Ventas', emoji: '💳', color: '#f0abfc', border: '#a21caf', bg: 'rgba(162, 28, 175, 0.22)' },
  { name: 'Encargado de Vehículo', emoji: '🚗', color: '#f472b6', border: '#9d174d', bg: 'rgba(157, 23, 77, 0.22)' },
  { name: 'Encargado de Tebex', emoji: '🛒', color: '#fbcfe8', border: '#db2777', bg: 'rgba(219, 39, 119, 0.2)' }
];

const STATUS_META = [
  { name: 'Operativo', emoji: '🟢', color: '#6ee7b7', border: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' },
  { name: 'Ausencia', emoji: '🟡', color: '#fcd34d', border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.15)' },
  { name: 'Bajo Rendimiento', emoji: '🟠', color: '#fdba74', border: '#f97316', bg: 'rgba(249, 115, 22, 0.15)' },
  { name: 'Inactivo', emoji: '🔴', color: '#fca5a5', border: '#ef4444', bg: 'rgba(239, 68, 68, 0.15)' }
];

const FEEDBACK_TYPES = [
  { name: 'Positivo', emoji: '🌟', color: '#6ee7b7', border: '#10b981', bg: 'rgba(16, 185, 129, 0.15)' },
  { name: 'Neutral', emoji: '📝', color: '#93c5fd', border: '#3b82f6', bg: 'rgba(59, 130, 246, 0.15)' },
  { name: 'Warn', emoji: '⚠️', color: '#fcd34d', border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.16)' },
  { name: 'Falta Grave', emoji: '🚨', color: '#fca5a5', border: '#ef4444', bg: 'rgba(239, 68, 68, 0.16)' },
  { name: 'Ascenso', emoji: '🚀', color: '#f472b6', border: '#ec4899', bg: 'rgba(236, 72, 153, 0.16)' }
];

const DEPARTURE_TYPES = [
  { name: 'Baja Voluntaria', emoji: '👋', color: '#93c5fd', border: '#3b82f6', bg: 'rgba(59, 130, 246, 0.16)' },
  { name: 'Expulsión (3 Warns)', emoji: '🚨', color: '#fca5a5', border: '#ef4444', bg: 'rgba(239, 68, 68, 0.18)' },
  { name: 'Inactividad', emoji: '⏳', color: '#fcd34d', border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.16)' },
  { name: 'Falta Grave', emoji: '⛔', color: '#fda4af', border: '#e11d48', bg: 'rgba(225, 29, 72, 0.18)' },
  { name: 'Otro Motivo', emoji: '📋', color: '#cbd5e1', border: '#64748b', bg: 'rgba(100, 116, 139, 0.18)' }
];

const ALIAS_MAP = { 'gestion de ck': 'gestion de cks', 'llamado de atencion': 'warn' };

function normalizeKey(str) {
  const clean = String(str || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return ALIAS_MAP[clean] || clean;
}

function normalizeFeedbackType(type) {
  const key = normalizeKey(type);
  const found = FEEDBACK_TYPES.find((t) => normalizeKey(t.name) === key);
  return found ? found.name : 'Positivo';
}

function normalizeDepartureType(type) {
  const key = normalizeKey(type);
  const found = DEPARTURE_TYPES.find((t) => normalizeKey(t.name) === key);
  return found ? found.name : 'Baja Voluntaria';
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function findRankMeta(rankName) {
  const key = normalizeKey(rankName);
  return RANKS_META.find((r) => normalizeKey(r.name) === key) || null;
}

async function getMinOrientations() {
  try {
    const res = await db.execute({ sql: "SELECT value FROM app_settings WHERE key = 'min_orientations'", args: [] });
    if (res.rows && res.rows.length > 0) {
      const n = Math.floor(Number(res.rows[0].value));
      if (!isNaN(n) && n >= 0) return n;
    }
  } catch {}
  return DEFAULT_MIN_ORIENTATIONS;
}

function normalizeMultiList(raw, validMetaList) {
  let items = [];
  if (Array.isArray(raw)) items = raw;
  else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed.startsWith('[')) {
      try { const p = JSON.parse(trimmed); if (Array.isArray(p)) items = p; } catch { items = []; }
    } else if (trimmed && normalizeKey(trimmed) !== 'ninguno') {
      items = [trimmed];
    }
  }
  const normalized = [];
  for (const item of items) {
    const key = normalizeKey(item);
    const match = validMetaList.find((m) => normalizeKey(m.name) === key);
    if (match && !normalized.includes(match.name)) normalized.push(match.name);
  }
  return normalized;
}

function formatUserRow(row) {
  const isOwner = row.role === 'owner';
  const isApproved = ['owner', 'admin', 'lector'].includes(row.role);
  return {
    id: Number(row.id),
    name: row.name,
    discord_id: String(row.discord_id || '').replace(/\D/g, ''),
    avatar_url: row.avatar_url || '',
    role: row.role,
    can_manage_access: isOwner ? true : isApproved && Boolean(Number(row.can_manage_access || 0)),
    created_at: row.created_at
  };
}

function formatStaffRow(row) {
  const rankMeta = findRankMeta(row.rank) || RANKS_META[0];
  const fallbackDate = row.created_at ? String(row.created_at).slice(0, 10) : todayISO();
  const targetMeta = row.promo_target_rank ? findRankMeta(row.promo_target_rank) : null;
  return {
    id: Number(row.id),
    name: row.name,
    discord_id: String(row.discord_id || '').replace(/\D/g, ''),
    rank: rankMeta.name,
    rank_level: rankMeta.level,
    encargado_de: normalizeMultiList(row.encargado_de, ENCARGADO_META),
    principal_de: normalizeMultiList(row.principal_de, PRINCIPAL_META),
    subrangos: normalizeMultiList(row.subrangos, SUBRANGOS_META),
    status: STATUS_META.some((s) => s.name === row.status) ? row.status : 'Operativo',
    joined_at: row.joined_at && String(row.joined_at).trim() ? String(row.joined_at).slice(0, 10) : fallbackDate,
    rank_obtained_at: row.rank_obtained_at && String(row.rank_obtained_at).trim() ? String(row.rank_obtained_at).slice(0, 10) : fallbackDate,
    orientations: Math.max(0, Math.floor(Number(row.orientations || 0))),
    promo_queued: Boolean(Number(row.promo_queued || 0)),
    promo_target_rank: targetMeta ? targetMeta.name : (rankMeta.nextRank || ''),
    promo_note: row.promo_note || '',
    notes: row.notes || '',
    updated_by: row.updated_by || '',
    feedback_count: Number(row.feedback_count || 0),
    warn_count: Number(row.warn_count || 0),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function formatDepartureRow(row) {
  const rankMeta = findRankMeta(row.rank) || RANKS_META[0];
  return {
    id: Number(row.id),
    name: row.name,
    discord_id: String(row.discord_id || '').replace(/\D/g, ''),
    rank: rankMeta.name,
    rank_level: Number(row.rank_level || rankMeta.level),
    departure_type: normalizeDepartureType(row.departure_type),
    reason: row.reason || '',
    joined_at: row.joined_at || '',
    departed_at: row.departed_at || todayISO(),
    warns_at_departure: Number(row.warns_at_departure || 0),
    orientations_at_departure: Number(row.orientations_at_departure || 0),
    areas_summary: row.areas_summary || '',
    processed_by: row.processed_by || 'Administración',
    processed_by_discord_id: row.processed_by_discord_id || '',
    created_at: row.created_at
  };
}

app.use(express.json());

app.get('/', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'index.html')); });
app.get('/styles.css', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'styles.css')); });
app.get('/app.js', (req, res) => { res.setHeader('Cache-Control', 'no-store'); res.sendFile(path.join(__dirname, 'app.js')); });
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
  if (!authHeader || !authHeader.startsWith('Bearer ')) return res.status(401).json({ error: 'Token no proporcionado' });
  try {
    const decoded = jwt.verify(authHeader.split(' ')[1], JWT_SECRET);
    const result = await db.execute({
      sql: 'SELECT id, name, discord_id, avatar_url, role, can_manage_access, created_at FROM users WHERE id = ?',
      args: [decoded.id]
    });
    if (result.rows.length === 0) return res.status(401).json({ error: 'Usuario no encontrado' });
    req.user = formatUserRow(result.rows[0]);
    next();
  } catch {
    return res.status(401).json({ error: 'Sesión inválida o expirada' });
  }
}

function requireApproved(req, res, next) {
  if (!['owner', 'admin', 'lector'].includes(req.user.role)) return res.status(403).json({ error: 'Tu cuenta aún no tiene acceso autorizado' });
  next();
}

function requireAdmin(req, res, next) {
  if (!['owner', 'admin'].includes(req.user.role)) return res.status(403).json({ error: 'No tienes permisos para modificar el censo' });
  next();
}

function requireAccessManager(req, res, next) {
  if (!req.user.can_manage_access) return res.status(403).json({ error: 'No tienes permiso para gestionar accesos' });
  next();
}

function requireOwner(req, res, next) {
  if (req.user.role !== 'owner') return res.status(403).json({ error: 'Solo el Propietario Principal puede realizar esta acción' });
  next();
}

// ========================
// CONFIG, SETTINGS & LOGIN EXCLUSIVO CON DISCORD
// ========================

app.get('/api/config', async (req, res) => {
  const minOrientations = await getMinOrientations();
  res.json({
    oauthEnabled: Boolean(DISCORD_CLIENT_ID && DISCORD_CLIENT_SECRET),
    ranksMeta: RANKS_META,
    encargadoMeta: ENCARGADO_META,
    principalMeta: PRINCIPAL_META,
    subrangosMeta: SUBRANGOS_META,
    statusMeta: STATUS_META,
    feedbackTypes: FEEDBACK_TYPES,
    departureTypes: DEPARTURE_TYPES,
    maxWarns: MAX_WARNS,
    minOrientations,
    maxOrientationRankLevel: MAX_ORIENTATION_RANK_LEVEL
  });
});

app.put('/api/settings/orientations', requireAuth, requireAdmin, async (req, res) => {
  try {
    const val = Math.floor(Number(req.body.min_orientations));
    if (isNaN(val) || val < 0 || val > 500) {
      return res.status(400).json({ error: 'Ingresa un mínimo de orientaciones válido (entre 0 y 500).' });
    }
    await db.execute({
      sql: `INSERT INTO app_settings (key, value, updated_at)
            VALUES ('min_orientations', ?, CURRENT_TIMESTAMP)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
      args: [String(val)]
    });
    io.emit('settings:updated', { minOrientations: val });
    res.json({ minOrientations: val, message: `Mínimo de orientaciones actualizado a ${val}.` });
  } catch {
    res.status(500).json({ error: 'No se pudo guardar el mínimo de orientaciones.' });
  }
});

function getRedirectUri(req) {
  return DISCORD_REDIRECT_URI || `${req.protocol}://${req.get('host')}/auth/discord/callback`;
}

app.get('/auth/discord', (req, res) => {
  if (!DISCORD_CLIENT_ID || !DISCORD_CLIENT_SECRET) {
    return res.redirect('/?auth_error=' + encodeURIComponent('Falta configurar DISCORD_CLIENT_ID y DISCORD_CLIENT_SECRET en Render.'));
  }
  const params = new URLSearchParams({
    client_id: DISCORD_CLIENT_ID,
    redirect_uri: getRedirectUri(req),
    response_type: 'code',
    scope: 'identify'
  });
  res.redirect(`https://discord.com/oauth2/authorize?${params.toString()}`);
});

app.get('/auth/discord/callback', async (req, res) => {
  try {
    const code = req.query.code;
    if (!code) return res.redirect('/?auth_error=' + encodeURIComponent('Inicio de sesión cancelado en Discord.'));

    const tokenRes = await fetch('https://discord.com/api/oauth2/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: DISCORD_CLIENT_ID,
        client_secret: DISCORD_CLIENT_SECRET,
        grant_type: 'authorization_code',
        code: String(code),
        redirect_uri: getRedirectUri(req)
      })
    });

    const tokenData = await tokenRes.json();
    if (!tokenRes.ok || !tokenData.access_token) {
      return res.redirect('/?auth_error=' + encodeURIComponent(`Discord rechazó el acceso: ${tokenData.error_description || tokenData.error || 'revisa DISCORD_CLIENT_SECRET y DISCORD_REDIRECT_URI'}`));
    }

    const meRes = await fetch('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${tokenData.access_token}` } });
    const dUser = await meRes.json();
    if (!meRes.ok || !dUser.id) return res.redirect('/?auth_error=' + encodeURIComponent('No se pudo leer tu perfil de Discord.'));

    const discordId = String(dUser.id).replace(/\D/g, '');
    const displayName = dUser.global_name || dUser.username || `Staff ${discordId.slice(-4)}`;
    const avatarUrl = dUser.avatar ? `https://cdn.discordapp.com/avatars/${discordId}/${dUser.avatar}.png?size=128` : '';
    const isEnvOwner = OWNER_DISCORD_IDS.has(discordId);

    const existing = await db.execute({ sql: 'SELECT * FROM users WHERE discord_id = ?', args: [discordId] });
    let userId;
    if (existing.rows.length > 0) {
      userId = Number(existing.rows[0].id);
      await db.execute({
        sql: isEnvOwner
          ? "UPDATE users SET name = ?, avatar_url = ?, role = 'owner', can_manage_access = 1 WHERE id = ?"
          : 'UPDATE users SET name = ?, avatar_url = ? WHERE id = ?',
        args: [displayName, avatarUrl, userId]
      });
    } else {
      const countRes = await db.execute('SELECT COUNT(*) as total FROM users');
      const totalUsers = Number(countRes.rows[0].total);
      const isOwner = totalUsers === 0 || isEnvOwner;
      const role = isOwner ? 'owner' : 'pendiente';
      const ins = await db.execute({
        sql: "INSERT INTO users (name, discord_id, avatar_url, password_hash, role, can_manage_access) VALUES (?, ?, ?, '', ?, ?)",
        args: [displayName, discordId, avatarUrl, role, isOwner ? 1 : 0]
      });
      userId = Number(ins.lastInsertRowid);
      io.emit('users:updated');
    }

    const jwtToken = jwt.sign({ id: userId }, JWT_SECRET, { expiresIn: '7d' });
    res.redirect(`/?token=${encodeURIComponent(jwtToken)}`);
  } catch (err) {
    res.redirect('/?auth_error=' + encodeURIComponent(`Error conectando con Discord: ${err.message}`));
  }
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// ========================
// CENSO DE STAFF + ORIENTACIONES + COLA DE ASCENSOS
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
  } catch {
    res.status(500).json({ error: 'No se pudo cargar el censo.' });
  }
});

app.post('/api/staff', requireAuth, requireAdmin, async (req, res) => {
  try {
    const name = (req.body.name || '').trim();
    const discord_id = String(req.body.discord_id || '').replace(/\D/g, '');
    const rankMeta = findRankMeta(req.body.rank);
    const encargado_de = normalizeMultiList(req.body.encargado_de, ENCARGADO_META);
    const principal_de = normalizeMultiList(req.body.principal_de, PRINCIPAL_META);
    const subrangos = normalizeMultiList(req.body.subrangos, SUBRANGOS_META);
    const status = STATUS_META.some((s) => s.name === req.body.status) ? req.body.status : 'Operativo';
    const joined_at = (req.body.joined_at || '').trim() || todayISO();
    const rank_obtained_at = (req.body.rank_obtained_at || '').trim() || joined_at;
    const orientations = Math.max(0, Math.floor(Number(req.body.orientations || 0)));
    const notes = (req.body.notes || '').trim();

    if (!name || !discord_id || !rankMeta) {
      return res.status(400).json({ error: 'Nombre, ID numérico de Discord y rango válido son obligatorios.' });
    }

    const exists = await db.execute({ sql: 'SELECT id FROM staff WHERE discord_id = ?', args: [discord_id] });
    if (exists.rows.length > 0) return res.status(409).json({ error: 'Ya existe un miembro del staff con ese ID de Discord.' });

    const insertRes = await db.execute({
      sql: `INSERT INTO staff
            (name, discord_id, rank, rank_level, encargado_de, principal_de, subrangos, status, joined_at, rank_obtained_at, orientations, notes, updated_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [name, discord_id, rankMeta.name, rankMeta.level, JSON.stringify(encargado_de), JSON.stringify(principal_de), JSON.stringify(subrangos), status, joined_at, rank_obtained_at, orientations, notes, req.user.name]
    });

    io.emit('staff:updated');
    res.status(201).json({ id: Number(insertRes.lastInsertRowid), message: 'Staff registrado en el censo.' });
  } catch {
    res.status(500).json({ error: 'Error al guardar el registro.' });
  }
});

app.put('/api/staff/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const name = (req.body.name || '').trim();
    const discord_id = String(req.body.discord_id || '').replace(/\D/g, '');
    const rankMeta = findRankMeta(req.body.rank);
    const encargado_de = normalizeMultiList(req.body.encargado_de, ENCARGADO_META);
    const principal_de = normalizeMultiList(req.body.principal_de, PRINCIPAL_META);
    const subrangos = normalizeMultiList(req.body.subrangos, SUBRANGOS_META);
    const status = STATUS_META.some((s) => s.name === req.body.status) ? req.body.status : 'Operativo';
    const joined_at = (req.body.joined_at || '').trim() || todayISO();
    const rank_obtained_at = (req.body.rank_obtained_at || '').trim() || todayISO();
    const orientations = Math.max(0, Math.floor(Number(req.body.orientations || 0)));
    const notes = (req.body.notes || '').trim();

    if (!name || !discord_id || !rankMeta) return res.status(400).json({ error: 'Datos inválidos para actualizar.' });

    const dup = await db.execute({ sql: 'SELECT id FROM staff WHERE discord_id = ? AND id != ?', args: [discord_id, id] });
    if (dup.rows.length > 0) return res.status(409).json({ error: 'Ese ID de Discord ya pertenece a otro miembro.' });

    await db.execute({
      sql: `UPDATE staff SET
            name = ?, discord_id = ?, rank = ?, rank_level = ?,
            encargado_de = ?, principal_de = ?, subrangos = ?,
            status = ?, joined_at = ?, rank_obtained_at = ?, orientations = ?, notes = ?,
            updated_by = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
      args: [name, discord_id, rankMeta.name, rankMeta.level, JSON.stringify(encargado_de), JSON.stringify(principal_de), JSON.stringify(subrangos), status, joined_at, rank_obtained_at, orientations, notes, req.user.name, id]
    });

    io.emit('staff:updated');
    res.json({ message: 'Registro actualizado.' });
  } catch {
    res.status(500).json({ error: 'Error al actualizar el registro.' });
  }
});

app.patch('/api/staff/:id/orientations', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const cur = await db.execute({ sql: 'SELECT id, name, rank_level, orientations FROM staff WHERE id = ?', args: [id] });
    if (cur.rows.length === 0) return res.status(404).json({ error: 'Miembro no encontrado.' });

    const row = cur.rows[0];
    if (Number(row.rank_level) > MAX_ORIENTATION_RANK_LEVEL) {
      return res.status(400).json({ error: 'Las orientaciones solo aplican de Moderador Experto hacia abajo.' });
    }

    let nextVal = Number(row.orientations || 0);
    if (req.body.orientations !== undefined && req.body.orientations !== '') {
      nextVal = Math.floor(Number(req.body.orientations));
    } else if (req.body.delta !== undefined) {
      nextVal += Math.trunc(Number(req.body.delta || 0));
    }
    if (isNaN(nextVal) || nextVal < 0) nextVal = 0;

    const minOri = await getMinOrientations();
    await db.execute({
      sql: 'UPDATE staff SET orientations = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      args: [nextVal, req.user.name, id]
    });

    io.emit('staff:updated');
    res.json({ orientations: nextVal, message: `Orientaciones de ${row.name}: ${nextVal}/${minOri}` });
  } catch {
    res.status(500).json({ error: 'No se pudieron actualizar las orientaciones.' });
  }
});

// Agregar o actualizar un miembro en la cola de ascensos
app.post('/api/staff/:id/queue-promotion', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const currentRes = await db.execute({ sql: 'SELECT * FROM staff WHERE id = ?', args: [id] });
    if (currentRes.rows.length === 0) return res.status(404).json({ error: 'Miembro no encontrado.' });

    const member = formatStaffRow(currentRes.rows[0]);
    const requestedTarget = req.body.target_rank ? findRankMeta(req.body.target_rank) : RANKS_META.find((r) => r.level === member.rank_level + 1);
    if (!requestedTarget || requestedTarget.level <= member.rank_level) {
      return res.status(400).json({ error: 'Selecciona un rango superior al rango actual.' });
    }

    const minOri = await getMinOrientations();
    if (member.rank_level <= MAX_ORIENTATION_RANK_LEVEL && member.orientations < minOri) {
      const missing = minOri - member.orientations;
      return res.status(400).json({
        error: `No puede entrar a ascensos: ${member.name} tiene ${member.orientations}/${minOri} orientaciones (le faltan ${missing}).`
      });
    }

    const promo_note = String(req.body.note || '').trim();
    await db.execute({
      sql: 'UPDATE staff SET promo_queued = 1, promo_target_rank = ?, promo_note = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      args: [requestedTarget.name, promo_note, req.user.name, id]
    });

    io.emit('staff:updated');
    res.json({ message: `${member.name} agregado a la lista de ascensos (→ ${requestedTarget.name}).` });
  } catch {
    res.status(500).json({ error: 'No se pudo agregar a la lista de ascensos.' });
  }
});

// Quitar un miembro de la cola de ascensos
app.delete('/api/staff/:id/queue-promotion', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.execute({
      sql: "UPDATE staff SET promo_queued = 0, promo_target_rank = '', promo_note = '', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      args: [id]
    });
    io.emit('staff:updated');
    res.json({ message: 'Retirado de la lista de ascensos.' });
  } catch {
    res.status(500).json({ error: 'No se pudo retirar de la lista de ascensos.' });
  }
});

// Aplicar todos los ascensos programados en la cola con un solo clic
app.post('/api/promotions/apply', requireAuth, requireAdmin, async (req, res) => {
  try {
    const minOri = await getMinOrientations();
    const queuedRes = await db.execute('SELECT * FROM staff WHERE promo_queued = 1 ORDER BY rank_level ASC, name ASC');
    const rows = queuedRes.rows || [];
    if (rows.length === 0) return res.status(400).json({ error: 'No hay ascensos programados en la lista.' });

    const today = todayISO();
    const applied = [];
    const skipped = [];

    for (const r of rows) {
      const member = formatStaffRow(r);
      const targetMeta = findRankMeta(member.promo_target_rank) || RANKS_META.find((x) => x.level === member.rank_level + 1);

      if (!targetMeta || targetMeta.level <= member.rank_level) {
        skipped.push(`${member.name} (rango destino inválido)`);
        continue;
      }
      if (member.rank_level <= MAX_ORIENTATION_RANK_LEVEL && member.orientations < minOri) {
        skipped.push(`${member.name} (${member.orientations}/${minOri} orient.)`);
        continue;
      }

      const oriNote = member.rank_level <= MAX_ORIENTATION_RANK_LEVEL ? ` · ${member.orientations} orientaciones` : '';
      const extraNote = member.promo_note ? ` — ${member.promo_note}` : '';

      await db.execute({
        sql: `UPDATE staff SET
              rank = ?, rank_level = ?, rank_obtained_at = ?, orientations = 0,
              promo_queued = 0, promo_target_rank = '', promo_note = '',
              updated_by = ?, updated_at = CURRENT_TIMESTAMP
              WHERE id = ?`,
        args: [targetMeta.name, targetMeta.level, today, req.user.name, member.id]
      });

      await db.execute({
        sql: 'INSERT INTO staff_feedbacks (staff_id, author_name, author_discord_id, type, comment) VALUES (?, ?, ?, ?, ?)',
        args: [member.id, req.user.name, req.user.discord_id, 'Ascenso', `Ascendido de ${member.rank} a ${targetMeta.emoji} ${targetMeta.name}${oriNote}${extraNote}.`]
      });

      applied.push({ id: member.id, name: member.name, newRank: targetMeta.name });
      io.emit('feedback:updated', { staffId: member.id });
    }

    io.emit('staff:updated');
    if (applied.length === 0) {
      return res.status(400).json({ error: `No se aplicó ningún ascenso. Bloqueados: ${skipped.join(', ')}` });
    }

    const skipTxt = skipped.length ? ` · Omitidos: ${skipped.join(', ')}` : '';
    res.json({
      appliedCount: applied.length,
      applied,
      skipped,
      message: `${applied.length} ascenso(s) aplicados correctamente${skipTxt}.`
    });
  } catch (err) {
    res.status(500).json({ error: `Error aplicando ascensos: ${err.message}` });
  }
});

// Ascenso individual rápido
app.post('/api/staff/:id/promote', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const currentRes = await db.execute({ sql: 'SELECT * FROM staff WHERE id = ?', args: [id] });
    if (currentRes.rows.length === 0) return res.status(404).json({ error: 'Miembro no encontrado.' });

    const member = formatStaffRow(currentRes.rows[0]);
    const nextMeta = (req.body?.target_rank ? findRankMeta(req.body.target_rank) : null) || RANKS_META.find((r) => r.level === member.rank_level + 1);
    if (!nextMeta || nextMeta.level <= member.rank_level) return res.status(400).json({ error: 'Ya posee el rango máximo.' });

    const minOri = await getMinOrientations();
    if (member.rank_level <= MAX_ORIENTATION_RANK_LEVEL && member.orientations < minOri) {
      const missing = minOri - member.orientations;
      return res.status(400).json({
        error: `No puede ascender: tiene ${member.orientations}/${minOri} orientaciones (le faltan ${missing}).`
      });
    }

    const today = todayISO();
    const oriNote = member.rank_level <= MAX_ORIENTATION_RANK_LEVEL ? ` (${member.orientations} orientaciones completadas)` : '';

    await db.execute({
      sql: `UPDATE staff SET
            rank = ?, rank_level = ?, rank_obtained_at = ?, orientations = 0,
            promo_queued = 0, promo_target_rank = '', promo_note = '',
            updated_by = ?, updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
      args: [nextMeta.name, nextMeta.level, today, req.user.name, id]
    });

    await db.execute({
      sql: 'INSERT INTO staff_feedbacks (staff_id, author_name, author_discord_id, type, comment) VALUES (?, ?, ?, ?, ?)',
      args: [id, req.user.name, req.user.discord_id, 'Ascenso', `Ascendido de ${member.rank} a ${nextMeta.emoji} ${nextMeta.name}${oriNote}.`]
    });

    io.emit('staff:updated');
    io.emit('feedback:updated', { staffId: id });
    res.json({ message: `Ascendido a ${nextMeta.name}` });
  } catch {
    res.status(500).json({ error: 'No se pudo realizar el ascenso.' });
  }
});

app.patch('/api/staff/:id/status', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = req.body.status;
    if (!STATUS_META.some((s) => s.name === status)) return res.status(400).json({ error: 'Estado no válido.' });
    await db.execute({ sql: 'UPDATE staff SET status = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', args: [status, req.user.name, id] });
    io.emit('staff:updated');
    res.json({ message: 'Estado actualizado.' });
  } catch {
    res.status(500).json({ error: 'Error al actualizar estado.' });
  }
});

app.post('/api/staff/:id/baja', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const departure_type = normalizeDepartureType(req.body.departure_type);
    const reason = String(req.body.reason || '').trim();
    const departed_at = String(req.body.departed_at || '').trim() || todayISO();

    if (!reason) return res.status(400).json({ error: 'Debes escribir el motivo detallado de la baja.' });

    const staffRes = await db.execute({
      sql: `SELECT s.*,
              (SELECT COUNT(*) FROM staff_feedbacks f WHERE f.staff_id = s.id AND f.type IN ('Warn', 'Llamado de Atención')) AS warn_count
            FROM staff s WHERE s.id = ?`,
      args: [id]
    });
    if (staffRes.rows.length === 0) return res.status(404).json({ error: 'Miembro no encontrado.' });

    const member = formatStaffRow(staffRes.rows[0]);
    const areasList = [...member.principal_de, ...member.encargado_de, ...member.subrangos];

    await db.execute({
      sql: `INSERT INTO staff_departures
            (name, discord_id, rank, rank_level, departure_type, reason, joined_at, departed_at,
             warns_at_departure, orientations_at_departure, areas_summary, processed_by, processed_by_discord_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        member.name, member.discord_id, member.rank, member.rank_level,
        departure_type, reason, member.joined_at, departed_at,
        member.warn_count, member.orientations, areasList.join(', '),
        req.user.name, req.user.discord_id
      ]
    });

    await db.execute({ sql: 'DELETE FROM staff_feedbacks WHERE staff_id = ?', args: [id] });
    await db.execute({ sql: 'DELETE FROM staff WHERE id = ?', args: [id] });

    io.emit('staff:updated');
    io.emit('departures:updated');
    res.json({ message: `${member.name} dado de baja y registrado en el Reporte de Bajas.` });
  } catch (err) {
    res.status(500).json({ error: `Error al registrar la baja: ${err.message}` });
  }
});

// ========================
// REPORTE DE BAJAS
// ========================

app.get('/api/departures', requireAuth, requireApproved, async (req, res) => {
  try {
    const result = await db.execute('SELECT * FROM staff_departures ORDER BY departed_at DESC, id DESC');
    res.json(result.rows.map(formatDepartureRow));
  } catch {
    res.status(500).json({ error: 'No se pudo cargar el reporte de bajas.' });
  }
});

app.post('/api/departures', requireAuth, requireAdmin, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const discord_id = String(req.body.discord_id || '').replace(/\D/g, '');
    const rankMeta = findRankMeta(req.body.rank);
    const departure_type = normalizeDepartureType(req.body.departure_type);
    const reason = String(req.body.reason || '').trim();
    const joined_at = String(req.body.joined_at || '').trim();
    const departed_at = String(req.body.departed_at || '').trim() || todayISO();

    if (!name || !discord_id || !rankMeta || !reason) {
      return res.status(400).json({ error: 'Completa nombre, ID de Discord, rango y motivo detallado de la baja.' });
    }

    await db.execute({
      sql: `INSERT INTO staff_departures
            (name, discord_id, rank, rank_level, departure_type, reason, joined_at, departed_at,
             warns_at_departure, orientations_at_departure, areas_summary, processed_by, processed_by_discord_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, '', ?, ?)`,
      args: [name, discord_id, rankMeta.name, rankMeta.level, departure_type, reason, joined_at, departed_at, req.user.name, req.user.discord_id]
    });

    io.emit('departures:updated');
    res.status(201).json({ message: 'Baja registrada en el historial.' });
  } catch {
    res.status(500).json({ error: 'No se pudo registrar la baja manual.' });
  }
});

app.delete('/api/departures/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.execute({ sql: 'DELETE FROM staff_departures WHERE id = ?', args: [id] });
    io.emit('departures:updated');
    res.json({ message: 'Registro de baja eliminado.' });
  } catch {
    res.status(500).json({ error: 'No se pudo eliminar el registro de baja.' });
  }
});

// ========================
// FEEDBACKS & WARNS
// ========================

app.get('/api/staff/:id/feedbacks', requireAuth, requireApproved, async (req, res) => {
  try {
    const staffId = Number(req.params.id);
    const result = await db.execute({ sql: 'SELECT * FROM staff_feedbacks WHERE staff_id = ? ORDER BY created_at DESC, id DESC', args: [staffId] });
    res.json(result.rows.map((f) => ({
      id: Number(f.id), staff_id: Number(f.staff_id), author_name: f.author_name,
      author_discord_id: f.author_discord_id, type: normalizeFeedbackType(f.type),
      comment: f.comment, created_at: f.created_at
    })));
  } catch {
    res.status(500).json({ error: 'No se pudieron cargar los feedbacks.' });
  }
});

app.post('/api/staff/:id/feedbacks', requireAuth, requireAdmin, async (req, res) => {
  try {
    const staffId = Number(req.params.id);
    const type = normalizeFeedbackType(req.body.type);
    const comment = (req.body.comment || '').trim();
    if (!comment) return res.status(400).json({ error: 'Escribe un comentario para el feedback.' });

    const staffRes = await db.execute({ sql: 'SELECT id, name, discord_id FROM staff WHERE id = ?', args: [staffId] });
    if (staffRes.rows.length === 0) return res.status(404).json({ error: 'Miembro del staff no encontrado.' });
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
      io.emit('warn:bajaAlert', { staffId, staffName: staffMember.name, discordId: staffMember.discord_id, warnCount, authorName: req.user.name });
    }

    res.status(201).json({
      message: type === 'Warn' ? `Warn registrado (${warnCount}/${MAX_WARNS}).` : 'Feedback agregado.',
      warn_count: warnCount, reached_baja: reachedBaja, staff_name: staffMember.name
    });
  } catch {
    res.status(500).json({ error: 'No se pudo guardar el feedback.' });
  }
});

app.delete('/api/feedbacks/:feedbackId', requireAuth, requireAdmin, async (req, res) => {
  try {
    const feedbackId = Number(req.params.feedbackId);
    const existing = await db.execute({ sql: 'SELECT staff_id FROM staff_feedbacks WHERE id = ?', args: [feedbackId] });
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Feedback no encontrado.' });
    const staffId = Number(existing.rows[0].staff_id);
    await db.execute({ sql: 'DELETE FROM staff_feedbacks WHERE id = ?', args: [feedbackId] });
    io.emit('feedback:updated', { staffId });
    io.emit('staff:updated');
    res.json({ message: 'Registro eliminado.' });
  } catch {
    res.status(500).json({ error: 'No se pudo eliminar el registro.' });
  }
});

// ========================
// GESTIÓN DE ACCESOS
// ========================

app.get('/api/users', requireAuth, requireAccessManager, async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT id, name, discord_id, avatar_url, role, can_manage_access, created_at
      FROM users
      ORDER BY CASE WHEN role = 'owner' THEN 1 WHEN role = 'pendiente' THEN 2 WHEN can_manage_access = 1 THEN 3 WHEN role = 'admin' THEN 4 WHEN role = 'lector' THEN 5 ELSE 6 END, created_at DESC
    `);
    res.json(result.rows.map(formatUserRow));
  } catch {
    res.status(500).json({ error: 'Error al cargar cuentas.' });
  }
});

app.patch('/api/users/:id/role', requireAuth, requireAccessManager, async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    const newRole = req.body.role;
    if (!['admin', 'lector', 'pendiente', 'rechazado'].includes(newRole)) return res.status(400).json({ error: 'Rol no válido.' });
    if (targetId === req.user.id) return res.status(400).json({ error: 'No puedes cambiar tu propio rol.' });

    const targetRes = await db.execute({ sql: 'SELECT id, role, can_manage_access FROM users WHERE id = ?', args: [targetId] });
    if (targetRes.rows.length === 0) return res.status(404).json({ error: 'Cuenta no encontrada.' });
    const target = targetRes.rows[0];
    if (target.role === 'owner') return res.status(403).json({ error: 'No puedes modificar al Propietario Principal.' });
    if (req.user.role !== 'owner' && Boolean(Number(target.can_manage_access || 0))) {
      return res.status(403).json({ error: 'Solo el Propietario puede modificar a otro Gestor de Accesos.' });
    }

    const keepAccessPerm = ['admin', 'lector'].includes(newRole) ? Number(target.can_manage_access || 0) : 0;
    await db.execute({ sql: "UPDATE users SET role = ?, can_manage_access = ? WHERE id = ? AND role != 'owner'", args: [newRole, keepAccessPerm, targetId] });
    io.emit('users:updated');
    io.emit('user:roleChanged', { userId: targetId, role: newRole, can_manage_access: Boolean(keepAccessPerm) });
    res.json({ message: 'Permiso actualizado.' });
  } catch {
    res.status(500).json({ error: 'No se pudo actualizar el permiso.' });
  }
});

app.patch('/api/users/:id/access-permission', requireAuth, requireOwner, async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    const allow = Boolean(req.body.can_manage_access);
    if (targetId === req.user.id) return res.status(400).json({ error: 'Como Propietario siempre tienes este permiso.' });

    const targetRes = await db.execute({ sql: 'SELECT id, role FROM users WHERE id = ?', args: [targetId] });
    if (targetRes.rows.length === 0) return res.status(404).json({ error: 'Cuenta no encontrada.' });
    const target = targetRes.rows[0];
    if (target.role === 'owner') return res.status(400).json({ error: 'No se puede modificar al Propietario.' });
    if (allow && !['admin', 'lector'].includes(target.role)) return res.status(400).json({ error: 'Aprueba primero la cuenta como Admin o Solo Lectura.' });

    await db.execute({ sql: "UPDATE users SET can_manage_access = ? WHERE id = ? AND role != 'owner'", args: [allow ? 1 : 0, targetId] });
    io.emit('users:updated');
    io.emit('user:roleChanged', { userId: targetId, role: target.role, can_manage_access: allow });
    res.json({ message: allow ? 'Permiso de Gestión de Accesos concedido.' : 'Permiso de Gestión de Accesos retirado.' });
  } catch {
    res.status(500).json({ error: 'No se pudo actualizar el permiso de gestor.' });
  }
});

app.delete('/api/users/:id', requireAuth, requireAccessManager, async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    if (targetId === req.user.id) return res.status(400).json({ error: 'No puedes eliminar tu propia cuenta.' });
    const targetRes = await db.execute({ sql: 'SELECT id, role, can_manage_access FROM users WHERE id = ?', args: [targetId] });
    if (targetRes.rows.length === 0) return res.status(404).json({ error: 'Cuenta no encontrada.' });
    const target = targetRes.rows[0];
    if (target.role === 'owner') return res.status(403).json({ error: 'No puedes eliminar al Propietario.' });
    if (req.user.role !== 'owner' && Boolean(Number(target.can_manage_access || 0))) {
      return res.status(403).json({ error: 'Solo el Propietario puede eliminar a un Gestor.' });
    }
    await db.execute({ sql: "DELETE FROM users WHERE id = ? AND role != 'owner'", args: [targetId] });
    io.emit('users:updated');
    io.emit('user:roleChanged', { userId: targetId, role: 'deleted', can_manage_access: false });
    res.json({ message: 'Cuenta eliminada.' });
  } catch {
    res.status(500).json({ error: 'Error al eliminar la cuenta.' });
  }
});

// ========================
// ARRANQUE
// ========================

initDB()
  .then(async () => {
    try { await db.execute("UPDATE staff_feedbacks SET type = 'Warn' WHERE type = 'Llamado de Atención'"); } catch {}
    for (const ownerId of OWNER_DISCORD_IDS) {
      await db.execute({ sql: "UPDATE users SET role = 'owner', can_manage_access = 1 WHERE discord_id = ?", args: [ownerId] }).catch(() => {});
    }
    server.listen(PORT, () => console.log(`🚀 Censo Staff Origen RP corriendo en el puerto ${PORT}`));
  })
  .catch((err) => {
    console.error('❌ Error al iniciar la base de datos:', err);
    process.exit(1);
  });