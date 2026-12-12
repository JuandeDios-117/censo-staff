const socket = io();

let token = localStorage.getItem('staff_token') || null;
let currentUser = null;
let config = null;
let staffList = [];
let departuresList = [];
let usersList = [];
let sortAsc = true;
let onlyReadyFilter = false;
let onlyBajaFilter = false;
let activeModalStaffId = null;

const VIEW_META = {
  censo: { title: 'Censo General de Staff', sub: 'Jerarquía activa, orientaciones manuales, áreas, warns y estado operativo' },
  ascensos: { title: 'Gestión de Ascensos', sub: 'Configura el mínimo de orientaciones, prepara la lista y aplica ascensos en un clic' },
  bajas: { title: 'Reporte Oficial de Bajas', sub: 'Historial detallado de salidas con rango al retirarse, fecha, motivo y responsable' },
  form: { title: 'Registrar / Editar Staff', sub: 'Alta y actualización de miembros en el censo administrativo' },
  access: { title: 'Gestión de Accesos', sub: 'Aprueba usuarios de Discord y administra los permisos de acceso al panel' }
};

const authScreen = document.getElementById('auth-screen');
const pendingScreen = document.getElementById('pending-screen');
const appScreen = document.getElementById('app-screen');
const toastEl = document.getElementById('toast');

(function handleDiscordRedirect() {
  const params = new URLSearchParams(window.location.search);
  const queryToken = (params.get('token') || '').trim();
  const authError = (params.get('auth_error') || '').trim();

  if (queryToken) {
    token = queryToken;
    localStorage.setItem('staff_token', queryToken);
  }
  if (authError) showAuthError(authError);
  if (queryToken || authError) history.replaceState(null, '', window.location.pathname);
})();

function showAuthError(msg) {
  const el = document.getElementById('auth-error');
  if (!el) return;
  if (msg) {
    el.textContent = msg;
    el.classList.remove('hidden');
  } else {
    el.textContent = '';
    el.classList.add('hidden');
  }
}

function updateWorldClocks() {
  const now = new Date();
  document.querySelectorAll('[data-tz]').forEach((el) => {
    try {
      el.textContent = new Intl.DateTimeFormat('es-MX', {
        timeZone: el.dataset.tz,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).format(now);
    } catch {
      el.textContent = '--:--:--';
    }
  });
}
updateWorldClocks();
setInterval(updateWorldClocks, 1000);

function normalizeSearch(str) {
  return String(str || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function todayLocalISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function daysBetween(dateStr) {
  if (!dateStr) return 0;
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return 0;
  const start = new Date(parts[0], parts[1] - 1, parts[2]);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diff = Math.floor((today - start) / 86400000);
  return diff < 0 ? 0 : diff;
}

function formatDateShort(dateStr) {
  if (!dateStr) return '—';
  const parts = String(dateStr).slice(0, 10).split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : dateStr;
}

function formatDuration(days) {
  if (days < 7) return `${days}d`;
  const weeks = Math.floor(days / 7);
  const rem = days % 7;
  return rem > 0 ? `${weeks} sem ${rem}d` : `${weeks} sem`;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 3900);
}

async function api(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Error en la petición');
  return data;
}

function getPromoInfo(member) {
  const rankMeta = config.ranksMeta.find((r) => r.name === member.rank) || config.ranksMeta[0];
  const daysInRank = daysBetween(member.rank_obtained_at);
  const daysJoined = daysBetween(member.joined_at);
  const minOri = Number(config.minOrientations ?? 15);
  const maxOriLevel = Number(config.maxOrientationRankLevel || 4);
  const requiresOrientations = Number(rankMeta.level) <= maxOriLevel;
  const orientations = Number(member.orientations || 0);
  const oriMet = !requiresOrientations || orientations >= minOri;
  const missingOrientations = requiresOrientations ? Math.max(0, minOri - orientations) : 0;

  if (!rankMeta.weeksToPromote) {
    return {
      rankMeta, daysInRank, daysJoined, requiredDays: 0, remainingDays: 0, pct: 100,
      timeMet: true, requiresOrientations: false, orientations, minOri, oriMet: true,
      missingOrientations: 0, isReady: false, canPromote: false, isMax: true
    };
  }

  const requiredDays = rankMeta.weeksToPromote * 7;
  const pct = Math.min(100, Math.round((daysInRank / requiredDays) * 100));
  const timeMet = daysInRank >= requiredDays;

  return {
    rankMeta, daysInRank, daysJoined, requiredDays,
    remainingDays: Math.max(0, requiredDays - daysInRank),
    pct, timeMet, requiresOrientations, orientations, minOri, oriMet, missingOrientations,
    isReady: timeMet && oriMet,
    canPromote: oriMet,
    isMax: false
  };
}

function canEditCenso() {
  return Boolean(currentUser && ['owner', 'admin'].includes(currentUser.role));
}

function canCurrentUserManageAccess() {
  return Boolean(currentUser && (currentUser.role === 'owner' || currentUser.can_manage_access));
}

function syncMinOrientationLabels() {
  const minOri = Number(config?.minOrientations ?? 15);
  const thEl = document.getElementById('censo-ori-th-label');
  if (thEl) thEl.textContent = `Orientaciones (Mín. ${minOri})`;
  const formLbl = document.getElementById('staff-ori-label');
  if (formLbl) formLbl.textContent = `🧭 Orientaciones (Mín. ${minOri} para ascender)`;
  const inp = document.getElementById('min-ori-input');
  if (inp) inp.value = minOri;
  const ro = document.getElementById('min-ori-readonly-msg');
  if (ro) ro.innerHTML = `Requisito actual de <strong>Moderador En Pruebas</strong> hasta <strong>Moderador Experto</strong>: <strong>${minOri} orientaciones</strong>.`;
}

async function init() {
  try {
    config = await api('/api/config');
    populateControls();
    syncMinOrientationLabels();
  } catch (err) {
    showAuthError(err.message);
    return;
  }

  if (token) {
    try {
      const { user } = await api('/api/auth/me');
      currentUser = user;
      renderSessionState();
    } catch {
      logout();
    }
  } else {
    showAuthScreen();
  }
}

function buildCardPicker(containerId, metaList) {
  const box = document.getElementById(containerId);
  box.innerHTML = '';
  metaList.forEach((item) => {
    const label = document.createElement('label');
    label.className = 'pick-card';
    label.style.setProperty('--chip-color', item.color);
    label.style.setProperty('--chip-border', item.border);
    label.style.setProperty('--chip-bg', item.bg);
    label.innerHTML = `<input type="checkbox" value="${escapeHtml(item.name)}" /><span>${item.emoji}</span><span>${escapeHtml(item.name)}</span>`;
    const cb = label.querySelector('input');
    cb.addEventListener('change', () => label.classList.toggle('selected', cb.checked));
    box.appendChild(label);
  });
}

function setPickerValues(containerId, selectedArray) {
  document.querySelectorAll(`#${containerId} .pick-card`).forEach((label) => {
    const cb = label.querySelector('input');
    const active = selectedArray.includes(cb.value);
    cb.checked = active;
    label.classList.toggle('selected', active);
  });
}

function getPickerValues(containerId) {
  return Array.from(document.querySelectorAll(`#${containerId} input:checked`)).map((cb) => cb.value);
}

function populateControls() {
  const fillSelect = (id, metaList, defaultText = null) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.innerHTML = defaultText ? `<option value="">${defaultText}</option>` : '';
    metaList.forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item.name;
      opt.textContent = `${item.emoji} · ${item.name}`;
      el.appendChild(opt);
    });
  };

  fillSelect('staff-rank', config.ranksMeta);
  fillSelect('staff-status', config.statusMeta);
  fillSelect('feedback-type', config.feedbackTypes);
  fillSelect('baja-type', config.departureTypes);
  fillSelect('mb-rank', config.ranksMeta);
  fillSelect('mb-type', config.departureTypes);

  fillSelect('filter-rank', config.ranksMeta, 'Todos los rangos');
  fillSelect('filter-encargado', config.encargadoMeta, 'Todos (Encargado de)');
  fillSelect('filter-principal', config.principalMeta, 'Todos (Principal de)');
  fillSelect('filter-subrango', config.subrangosMeta, 'Todos los subrangos');
  fillSelect('filter-status', config.statusMeta, 'Todos los estados');
  fillSelect('baja-filter-type', config.departureTypes, 'Todos los tipos de baja');
  fillSelect('baja-filter-rank', config.ranksMeta, 'Todos los rangos');

  buildCardPicker('picker-encargado', config.encargadoMeta);
  buildCardPicker('picker-principal', config.principalMeta);
  buildCardPicker('picker-subrangos', config.subrangosMeta);
}

function showAuthScreen() {
  authScreen.classList.remove('hidden');
  pendingScreen.classList.add('hidden');
  appScreen.classList.add('hidden');
}

function renderSessionState() {
  authScreen.classList.add('hidden');

  if (!['owner', 'admin', 'lector'].includes(currentUser.role)) {
    appScreen.classList.add('hidden');
    pendingScreen.classList.remove('hidden');
    document.getElementById('pending-name').textContent = currentUser.name;
    document.getElementById('pending-discord').textContent = currentUser.discord_id;

    const pAv = document.getElementById('pending-avatar');
    if (currentUser.avatar_url) { pAv.src = currentUser.avatar_url; pAv.classList.remove('hidden'); }
    else pAv.classList.add('hidden');

    if (currentUser.role === 'rechazado') {
      document.getElementById('pending-icon').textContent = '🚫';
      document.getElementById('pending-title').textContent = 'ACCESO DENEGADO';
      document.getElementById('pending-desc').textContent = 'El acceso de tu cuenta de Discord ha sido bloqueado o rechazado.';
    } else {
      document.getElementById('pending-icon').textContent = '⏳';
      document.getElementById('pending-title').textContent = 'ACCESO PENDIENTE DE APROBACIÓN';
      document.getElementById('pending-desc').textContent = 'Tu usuario de Discord fue detectado y guardado. Espera a que un Propietario o Gestor apruebe tu acceso.';
    }
    return;
  }

  pendingScreen.classList.add('hidden');
  appScreen.classList.remove('hidden');

  document.getElementById('user-name').textContent = currentUser.name;
  const uAv = document.getElementById('user-avatar');
  if (currentUser.avatar_url) { uAv.src = currentUser.avatar_url; uAv.classList.remove('hidden'); }
  else uAv.classList.add('hidden');

  let roleText = 'Lector';
  if (currentUser.role === 'owner') roleText = 'Propietario';
  else if (currentUser.role === 'admin') roleText = currentUser.can_manage_access ? 'Admin · Gestor' : 'Admin';
  else if (currentUser.can_manage_access) roleText = 'Lector · Gestor';
  document.getElementById('user-role').textContent = roleText;

  const canEdit = canEditCenso();
  const canManageAccess = canCurrentUserManageAccess();

  document.getElementById('sb-admin-label').classList.toggle('hidden', !canEdit && !canManageAccess);
  document.getElementById('nav-register').classList.toggle('hidden', !canEdit);
  document.getElementById('nav-access').classList.toggle('hidden', !canManageAccess);
  document.getElementById('btn-open-manual-baja').classList.toggle('hidden', !canEdit);
  document.getElementById('th-baja-actions').classList.toggle('hidden', !canEdit);
  document.getElementById('min-ori-editor-row').classList.toggle('hidden', !canEdit);
  document.getElementById('btn-apply-promotions').classList.toggle('hidden', !canEdit);
  document.getElementById('th-promo-cand-action').classList.toggle('hidden', !canEdit);

  if (!canManageAccess && !document.getElementById('view-access').classList.contains('hidden')) switchView('censo');
  if (!canEdit && !document.getElementById('view-form').classList.contains('hidden')) switchView('censo');

  syncMinOrientationLabels();
  loadStaff();
  loadDepartures();
  if (canManageAccess) loadUsers();
  else {
    usersList = [];
    document.getElementById('users-tbody').innerHTML = '';
    document.getElementById('pending-badge').classList.add('hidden');
  }
}

function logout() {
  token = null;
  currentUser = null;
  usersList = [];
  localStorage.removeItem('staff_token');
  closeModal();
  closeBajaAlertModal();
  closeBajaModal();
  closeManualBajaModal();
  showAuthScreen();
}

document.getElementById('btn-logout').addEventListener('click', logout);
document.getElementById('btn-pending-logout').addEventListener('click', logout);
document.getElementById('btn-recheck').addEventListener('click', async () => {
  try {
    const { user } = await api('/api/auth/me');
    currentUser = user;
    renderSessionState();
    showToast('Estado verificado.');
  } catch {
    logout();
  }
});

// NAVEGACIÓN
function switchView(viewName) {
  if (viewName === 'access' && !canCurrentUserManageAccess()) viewName = 'censo';
  if (viewName === 'form' && !canEditCenso()) viewName = 'censo';
  document.querySelectorAll('.nav-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.view === viewName));
  document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
  document.getElementById(`view-${viewName}`).classList.remove('hidden');

  const meta = VIEW_META[viewName] || VIEW_META.censo;
  document.getElementById('topbar-title').textContent = meta.title;
  document.getElementById('topbar-sub').textContent = meta.sub;
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    if (btn.dataset.view === 'form' && !document.getElementById('staff-id').value) resetStaffForm();
    switchView(btn.dataset.view);
  });
});

// ========================
// CENSO GENERAL (6 COLUMNAS ESPACIOSAS + ORIENTACIONES MANUALES)
// ========================

async function loadStaff() {
  try {
    staffList = await api('/api/staff');
    renderStats();
    renderStaffTable();
    renderPromotionsView();
    if (activeModalStaffId) refreshActiveModal();
  } catch (err) {
    showToast(err.message);
  }
}

function renderStats() {
  const maxW = config.maxWarns || 3;
  const queuedCount = staffList.filter((s) => s.promo_queued).length;
  const badge = document.getElementById('ascensos-badge');
  badge.textContent = queuedCount;
  badge.classList.toggle('hidden', queuedCount === 0);

  document.getElementById('stat-total').textContent = staffList.length;
  document.getElementById('stat-operativo').textContent = staffList.filter((s) => s.status === 'Operativo').length;
  document.getElementById('stat-ready').textContent = staffList.filter((s) => getPromoInfo(s).isReady).length;
  document.getElementById('stat-ausencia').textContent = staffList.filter((s) => s.status === 'Ausencia').length;
  document.getElementById('stat-baja').textContent = staffList.filter((s) => (s.warn_count || 0) >= maxW).length;
}

function renderColoredChip(name, metaList) {
  const meta = metaList.find((m) => m.name === name);
  if (!meta) return `<span class="tag-chip">${escapeHtml(name)}</span>`;
  return `<span class="tag-chip" style="--c-color:${meta.color}; --c-border:${meta.border}; --c-bg:${meta.bg};">${meta.emoji} ${escapeHtml(meta.name)}</span>`;
}

function renderRankBadge(rankName) {
  const meta = config.ranksMeta.find((r) => r.name === rankName) || config.ranksMeta[0];
  return `<span class="discord-role-badge" style="--r-color:${meta.color}; --r-border:${meta.border}; --r-bg:${meta.bg};">${meta.emoji} · ${escapeHtml(meta.name)}</span>`;
}

function getFilteredStaff() {
  const q = normalizeSearch(document.getElementById('filter-search').value.trim());
  const fRank = document.getElementById('filter-rank').value;
  const fEnc = document.getElementById('filter-encargado').value;
  const fPrin = document.getElementById('filter-principal').value;
  const fSub = document.getElementById('filter-subrango').value;
  const fStatus = document.getElementById('filter-status').value;
  const maxW = config.maxWarns || 3;

  const filtered = staffList.filter((s) => {
    if (q) {
      const searchable = normalizeSearch([s.name, s.discord_id, s.rank, ...(s.encargado_de || []), ...(s.principal_de || []), ...(s.subrangos || [])].join(' '));
      if (!searchable.includes(q)) return false;
    }
    if (fRank && s.rank !== fRank) return false;
    if (fEnc && !s.encargado_de.includes(fEnc)) return false;
    if (fPrin && !s.principal_de.includes(fPrin)) return false;
    if (fSub && !s.subrangos.includes(fSub)) return false;
    if (fStatus && s.status !== fStatus) return false;
    if (onlyReadyFilter && !getPromoInfo(s).isReady) return false;
    if (onlyBajaFilter && (s.warn_count || 0) < maxW) return false;
    return true;
  });

  return filtered.sort((a, b) => {
    const diff = a.rank_level - b.rank_level;
    if (diff !== 0) return sortAsc ? diff : -diff;
    return a.name.localeCompare(b.name);
  });
}

function renderStaffTable() {
  const tbody = document.getElementById('staff-tbody');
  const rows = getFilteredStaff();
  const canEdit = canEditCenso();
  const maxW = config.maxWarns || 3;

  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">No hay miembros que coincidan con los filtros o búsqueda.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map((s) => {
    const promo = getPromoInfo(s);
    const statusMeta = config.statusMeta.find((st) => st.name === s.status) || config.statusMeta[0];
    const warns = Number(s.warn_count || 0);
    const isBaja = warns >= maxW;
    const warnClass = warns >= maxW ? 'warn-3' : warns === 2 ? 'warn-2' : warns === 1 ? 'warn-1' : 'warn-0';
    const warnIcon = warns >= maxW ? '🚨' : warns > 0 ? '⚠️' : '✅';

    let promoHtml = '';
    if (promo.isMax) {
      promoHtml = `<div class="promo-box"><div class="promo-text"><span>En rango: ${formatDuration(promo.daysInRank)}</span><span>👑 Máximo</span></div></div>`;
    } else {
      let badgeHtml = '';
      if (s.promo_queued) {
        badgeHtml = `<span class="promo-pill queued">📋 En cola → ${escapeHtml(s.promo_target_rank || promo.rankMeta.nextRank)}</span>`;
      } else if (promo.isReady) {
        badgeHtml = `<span class="promo-pill ready">🚀 Listo para ${escapeHtml(promo.rankMeta.nextRank)}</span>`;
      } else if (promo.timeMet && !promo.oriMet) {
        badgeHtml = `<span class="promo-pill blocked">🔒 Faltan ${promo.missingOrientations} orient. (${promo.orientations}/${promo.minOri})</span>`;
      } else if (!promo.oriMet) {
        badgeHtml = `<div style="font-size:0.74rem; color:var(--muted); margin-top:5px;">Faltan ${promo.remainingDays}d · <span style="color:#fcd34d;">Faltan ${promo.missingOrientations} orient.</span></div>`;
      } else {
        badgeHtml = `<div style="font-size:0.74rem; color:var(--muted); margin-top:5px;">Faltan ${promo.remainingDays}d (${promo.rankMeta.weeksToPromote} sem)</div>`;
      }

      const barClass = promo.isReady ? 'ready' : (promo.timeMet && !promo.oriMet) ? 'warn' : '';
      promoHtml = `
        <div class="promo-box">
          <div class="promo-text"><span>Desde ${formatDateShort(s.rank_obtained_at)}</span><strong>${promo.daysInRank}/${promo.requiredDays}d</strong></div>
          <div class="progress-track"><div class="progress-fill ${barClass}" style="width:${promo.pct}%"></div></div>
          ${badgeHtml}
        </div>
      `;
    }

    // Orientaciones manuales directas (solo Moderador En Pruebas a Moderador Experto)
    let oriHtml = '<span class="muted">No aplica (Admin+)</span>';
    if (promo.requiresOrientations) {
      const oriPct = promo.minOri > 0 ? Math.min(100, Math.round((promo.orientations / promo.minOri) * 100)) : 100;
      const inputId = `ori-censo-${s.id}`;
      oriHtml = `
        <div class="ori-box">
          ${canEdit
            ? `<div class="ori-manual-row">
                 <input type="number" id="${inputId}" class="ori-input" min="0" step="1" value="${promo.orientations}" onkeydown="if(event.key==='Enter'){saveManualOrientations(${s.id},'${inputId}');}" />
                 <span class="ori-goal">/ ${promo.minOri}</span>
                 <button class="btn btn-xs btn-pink-soft" type="button" title="Guardar orientaciones" onclick="saveManualOrientations(${s.id}, '${inputId}')">💾</button>
               </div>`
            : `<strong style="color:${promo.oriMet ? '#34d399' : '#fcd34d'};">🧭 ${promo.orientations} / ${promo.minOri}</strong>`}
          <div class="progress-track"><div class="progress-fill ${promo.oriMet ? 'ready' : 'warn'}" style="width:${oriPct}%"></div></div>
          <span class="ori-status ${promo.oriMet ? 'ok' : 'pending'}">
            ${promo.oriMet ? '✓ Requisito cumplido' : `🔒 Faltan ${promo.missingOrientations} para ascender`}
          </span>
        </div>
      `;
    }

    // Áreas y Subrangos agrupados limpiamente
    const blocks = [];
    if (s.principal_de.length) blocks.push(`<div class="area-block"><span class="mini-label">👑 Principal</span><div class="chip-list">${s.principal_de.map((p) => renderColoredChip(p, config.principalMeta)).join('')}</div></div>`);
    if (s.encargado_de.length) blocks.push(`<div class="area-block"><span class="mini-label">📌 Encargado</span><div class="chip-list">${s.encargado_de.map((e) => renderColoredChip(e, config.encargadoMeta)).join('')}</div></div>`);
    if (s.subrangos.length) blocks.push(`<div class="area-block"><span class="mini-label">⚙️ Subrangos</span><div class="chip-list">${s.subrangos.map((sr) => renderColoredChip(sr, config.subrangosMeta)).join('')}</div></div>`);
    const areasSubHtml = blocks.length ? blocks.join('') : '<span class="muted">Sin áreas ni subrangos</span>';

    // Estado + Warns combinados
    const statusControl = canEdit
      ? `<select class="status-select" style="color:${statusMeta.color}; border-color:${statusMeta.border}; background:${statusMeta.bg};" onchange="changeStaffStatus(${s.id}, this.value)">
           ${config.statusMeta.map((st) => `<option value="${st.name}" style="background:#12131b; color:#fff;" ${st.name === s.status ? 'selected' : ''}>${st.emoji} ${st.name}</option>`).join('')}
         </select>`
      : `<span class="tag-chip" style="--c-color:${statusMeta.color}; --c-border:${statusMeta.border}; --c-bg:${statusMeta.bg};">${statusMeta.emoji} ${escapeHtml(statusMeta.name)}</span>`;

    const statusWarnHtml = `
      <div class="status-warn-col">
        ${statusControl}
        <div class="warn-inline-row">
          <span class="warn-pill ${warnClass}" title="Ver o poner Warn" onclick="openDossier(${s.id}, 'Warn')">${warnIcon} Warns: ${warns}/${maxW}</span>
          ${isBaja ? '<span class="baja-mini-tag">Baja</span>' : ''}
        </div>
      </div>
    `;

    // Acciones
    const queueBtn = canEdit && !promo.isMax
      ? s.promo_queued
        ? `<button class="btn btn-pink-soft btn-sm" title="Ver en cola de Ascensos" onclick="switchView('ascensos')">📋</button>`
        : promo.oriMet
          ? `<button class="btn btn-success btn-sm" title="Agregar a la cola de Ascensos" onclick="quickQueuePromotion(${s.id})">🚀</button>`
          : `<button class="btn btn-sm" disabled title="No puede ascender: faltan ${promo.missingOrientations} orientaciones">🔒</button>`
      : '';

    const editIcons = canEdit
      ? `<div class="action-group">
           <button class="btn btn-warning btn-sm" title="Poner Warn" onclick="openDossier(${s.id}, 'Warn')">⚠️</button>
           ${queueBtn}
           <button class="btn btn-sm" title="Editar" onclick="editStaff(${s.id})">✏️</button>
           <button class="btn btn-danger btn-sm" title="Dar de baja con motivo" onclick="openBajaModal(${s.id})">📤</button>
         </div>`
      : '';

    return `
      <tr class="${isBaja ? 'row-baja' : ''}">
        <td>
          <div class="staff-name-link" onclick="openDossier(${s.id})">${escapeHtml(s.name)}</div>
          <span class="discord-copy" title="Copiar ID" onclick="copyText('${escapeHtml(s.discord_id)}')">${escapeHtml(s.discord_id)}</span>
          <div class="join-meta">📅 Ingreso: ${formatDateShort(s.joined_at)} · ${formatDuration(promo.daysJoined)}</div>
        </td>
        <td>${renderRankBadge(s.rank)}${promoHtml}</td>
        <td>${oriHtml}</td>
        <td>${areasSubHtml}</td>
        <td>${statusWarnHtml}</td>
        <td>
          <div class="actions-stack">
            <button class="btn btn-pink-soft btn-sm" onclick="openDossier(${s.id})">💬 Expediente (${s.feedback_count})</button>
            ${editIcons}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

window.copyText = (text) => { navigator.clipboard.writeText(text); showToast(`ID copiado: ${text}`); };

window.saveManualOrientations = async (id, inputId) => {
  const inp = document.getElementById(inputId);
  if (!inp) return;
  const val = Math.max(0, Math.floor(Number(inp.value || 0)));
  try {
    const res = await api(`/api/staff/${id}/orientations`, { method: 'PATCH', body: JSON.stringify({ orientations: val }) });
    showToast(`🧭 ${res.message}`);
  } catch (err) {
    showToast(err.message);
  }
};

window.changeStaffStatus = async (id, status) => {
  try {
    await api(`/api/staff/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    showToast(`Estado actualizado a: ${status}`);
  } catch (err) {
    showToast(err.message);
    loadStaff();
  }
};

// ========================
// APARTADO: GESTIÓN DE ASCENSOS + MÍNIMO CONFIGURABLE + APLICAR CON UN BOTÓN
// ========================

document.getElementById('btn-save-min-ori').addEventListener('click', async () => {
  const val = Math.floor(Number(document.getElementById('min-ori-input').value));
  if (isNaN(val) || val < 0) return showToast('Ingresa un número válido (0 o mayor).');
  try {
    const res = await api('/api/settings/orientations', { method: 'PUT', body: JSON.stringify({ min_orientations: val }) });
    config.minOrientations = res.minOrientations;
    syncMinOrientationLabels();
    renderStats();
    renderStaffTable();
    renderPromotionsView();
    if (activeModalStaffId) refreshActiveModal();
    showToast(`✅ ${res.message}`);
  } catch (err) {
    showToast(err.message);
  }
});

function renderPromotionsView() {
  const canEdit = canEditCenso();
  const queued = staffList.filter((s) => s.promo_queued);
  const candidates = staffList.filter((s) => Number(s.rank_level) < 7);
  const readyCount = candidates.filter((s) => getPromoInfo(s).isReady).length;
  const blockedCount = candidates.filter((s) => !getPromoInfo(s).oriMet).length;

  document.getElementById('promo-stat-queued').textContent = queued.length;
  document.getElementById('promo-stat-ready').textContent = readyCount;
  document.getElementById('promo-stat-blocked').textContent = blockedCount;
  document.getElementById('promo-queue-count').textContent = queued.length;

  const applyBtn = document.getElementById('btn-apply-promotions');
  const validQueuedCount = queued.filter((s) => getPromoInfo(s).oriMet).length;
  applyBtn.disabled = validQueuedCount === 0;
  applyBtn.textContent = validQueuedCount > 0 ? `🚀 Aplicar ${validQueuedCount} Ascenso(s)` : '🚀 Aplicar Ascensos';

  // Cola de ascensos programados
  const queueBox = document.getElementById('promo-queue-list');
  if (!queued.length) {
    queueBox.innerHTML = '<div class="muted text-center" style="padding:26px;">No hay ascensos programados todavía. Agrega candidatos en la tabla de abajo y luego pulsa <strong>Aplicar Ascensos</strong>.</div>';
  } else {
    queueBox.innerHTML = queued.map((s) => {
      const promo = getPromoInfo(s);
      const targetName = s.promo_target_rank || promo.rankMeta.nextRank;
      const blockedWarn = !promo.oriMet
        ? `<div class="promo-pill blocked" style="margin-top:6px;">⚠️ Bloqueado: ahora requiere ${promo.minOri} orientaciones (tiene ${promo.orientations})</div>`
        : '';
      return `
        <div class="promo-queue-item">
          <div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <strong style="font-size:0.96rem; color:#fff;">${escapeHtml(s.name)}</strong>
              ${renderRankBadge(s.rank)}
              <span class="promo-arrow">→</span>
              ${renderRankBadge(targetName)}
            </div>
            <div class="join-meta" style="margin-top:6px;">
              ${promo.requiresOrientations ? `🧭 Orientaciones: ${promo.orientations}/${promo.minOri} · ` : ''}
              ⏱️ En rango: ${formatDuration(promo.daysInRank)}
              ${s.promo_note ? ` · 📝 ${escapeHtml(s.promo_note)}` : ''}
            </div>
            ${blockedWarn}
          </div>
          ${canEdit ? `<button class="btn btn-danger btn-sm" type="button" onclick="removeQueuedPromotion(${s.id})">✕ Quitar</button>` : ''}
        </div>
      `;
    }).join('');
  }

  // Tabla de candidatos
  const q = normalizeSearch(document.getElementById('promo-cand-search').value.trim());
  const fMode = document.getElementById('promo-cand-filter').value;

  const filtered = candidates.filter((s) => {
    const promo = getPromoInfo(s);
    if (q && !normalizeSearch(`${s.name} ${s.discord_id} ${s.rank}`).includes(q)) return false;
    if (fMode === 'listos' && !promo.isReady) return false;
    if (fMode === 'cumplen_ori' && !promo.oriMet) return false;
    if (fMode === 'bloqueados' && promo.oriMet) return false;
    if (fMode === 'en_cola' && !s.promo_queued) return false;
    return true;
  }).sort((a, b) => a.rank_level - b.rank_level || a.name.localeCompare(b.name));

  const tbody = document.getElementById('promo-candidates-tbody');
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="${canEdit ? 5 : 4}" class="empty-cell">No hay candidatos en esta categoría.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((s) => {
    const promo = getPromoInfo(s);
    const higherRanks = config.ranksMeta.filter((r) => r.level > s.rank_level);
    const selectedTarget = s.promo_target_rank && higherRanks.some((r) => r.name === s.promo_target_rank)
      ? s.promo_target_rank
      : (promo.rankMeta.nextRank || higherRanks[0]?.name || '');

    const oriInputId = `ori-promo-${s.id}`;
    const oriCell = promo.requiresOrientations
      ? `<div class="ori-box">
           ${canEdit
             ? `<div class="ori-manual-row">
                  <input type="number" id="${oriInputId}" class="ori-input" min="0" step="1" value="${promo.orientations}" onkeydown="if(event.key==='Enter'){saveManualOrientations(${s.id},'${oriInputId}');}" />
                  <span class="ori-goal">/ ${promo.minOri}</span>
                  <button class="btn btn-xs btn-pink-soft" type="button" onclick="saveManualOrientations(${s.id}, '${oriInputId}')">💾</button>
                </div>`
             : `<strong>${promo.orientations} / ${promo.minOri}</strong>`}
           <span class="ori-status ${promo.oriMet ? 'ok' : 'pending'}">${promo.oriMet ? '✓ Cumple mínimo' : `🔒 Faltan ${promo.missingOrientations}`}</span>
         </div>`
      : '<span class="muted">No requiere (Admin+)</span>';

    const targetCell = canEdit
      ? `<div style="display:flex; flex-direction:column; gap:6px; min-width:210px;">
           <select id="promo-target-${s.id}">
             ${higherRanks.map((r) => `<option value="${escapeHtml(r.name)}" ${r.name === selectedTarget ? 'selected' : ''}>${r.emoji} ${escapeHtml(r.name)}</option>`).join('')}
           </select>
           <input type="text" id="promo-note-${s.id}" value="${escapeHtml(s.promo_note || '')}" placeholder="Nota de ascenso (opcional)" style="padding:6px 10px; font-size:0.8rem;" />
         </div>`
      : renderRankBadge(selectedTarget);

    let actionCell = '';
    if (canEdit) {
      if (!promo.oriMet) {
        actionCell = `<td><button class="btn btn-sm" disabled>🔒 Faltan ${promo.missingOrientations} orient.</button></td>`;
      } else if (s.promo_queued) {
        actionCell = `<td><div class="action-group"><button class="btn btn-pink-soft btn-sm" type="button" onclick="queuePromotionFromRow(${s.id})">💾 Actualizar</button><button class="btn btn-danger btn-sm" type="button" onclick="removeQueuedPromotion(${s.id})">✕</button></div></td>`;
      } else {
        actionCell = `<td><button class="btn btn-success btn-sm" type="button" onclick="queuePromotionFromRow(${s.id})">➕ Poner en Ascensos</button></td>`;
      }
    }

    return `
      <tr>
        <td>
          <strong class="staff-name-link" onclick="openDossier(${s.id})">${escapeHtml(s.name)}</strong>
          <div class="join-meta">${renderRankBadge(s.rank)}</div>
        </td>
        <td>
          <strong>${promo.daysInRank} / ${promo.requiredDays} días</strong>
          <div class="join-meta">${promo.timeMet ? '<span style="color:#34d399;">✓ Tiempo cumplido</span>' : `Faltan ${promo.remainingDays} días`}</div>
        </td>
        <td>${oriCell}</td>
        <td>${targetCell}</td>
        ${actionCell}
      </tr>
    `;
  }).join('');
}

document.getElementById('promo-cand-search').addEventListener('input', renderPromotionsView);
document.getElementById('promo-cand-filter').addEventListener('change', renderPromotionsView);

window.quickQueuePromotion = async (staffId) => {
  const member = staffList.find((s) => s.id === staffId);
  if (!member) return;
  const promo = getPromoInfo(member);
  if (!promo.oriMet) return showToast(`🔒 Faltan ${promo.missingOrientations} orientaciones para poder ascender.`);
  try {
    const res = await api(`/api/staff/${staffId}/queue-promotion`, {
      method: 'POST',
      body: JSON.stringify({ target_rank: promo.rankMeta.nextRank, note: '' })
    });
    showToast(`📋 ${res.message}`);
  } catch (err) {
    showToast(err.message);
  }
};

window.queuePromotionFromRow = async (staffId) => {
  const targetRank = document.getElementById(`promo-target-${staffId}`)?.value || '';
  const note = document.getElementById(`promo-note-${staffId}`)?.value.trim() || '';
  try {
    const res = await api(`/api/staff/${staffId}/queue-promotion`, {
      method: 'POST',
      body: JSON.stringify({ target_rank: targetRank, note })
    });
    showToast(`📋 ${res.message}`);
  } catch (err) {
    showToast(err.message);
  }
};

window.removeQueuedPromotion = async (staffId) => {
  try {
    const res = await api(`/api/staff/${staffId}/queue-promotion`, { method: 'DELETE' });
    showToast(res.message);
  } catch (err) {
    showToast(err.message);
  }
};

document.getElementById('btn-apply-promotions').addEventListener('click', async () => {
  const validCount = staffList.filter((s) => s.promo_queued && getPromoInfo(s).oriMet).length;
  if (validCount === 0) return showToast('No hay ascensos válidos en la lista.');
  if (!confirm(`¿Aplicar ahora ${validCount} ascenso(s) programados? Se actualizará su rango, fecha de rango a hoy y se registrará en su expediente.`)) return;
  try {
    const res = await api('/api/promotions/apply', { method: 'POST' });
    showToast(`🚀 ${res.message}`);
  } catch (err) {
    showToast(err.message);
  }
});

window.promoteStaff = async (id) => {
  const member = staffList.find((s) => s.id === id);
  if (!member) return;
  const promo = getPromoInfo(member);
  if (promo.isMax) return;
  if (!promo.oriMet) return showToast(`🔒 No puede ascender: tiene ${promo.orientations}/${promo.minOri} orientaciones (le faltan ${promo.missingOrientations}).`);
  if (!confirm(`¿Ascender a ${member.name} al rango ${promo.rankMeta.nextRank}?`)) return;
  try {
    const res = await api(`/api/staff/${id}/promote`, { method: 'POST' });
    showToast(`🚀 ${res.message}`);
  } catch (err) {
    showToast(err.message);
  }
};

// ========================
// FORMULARIO REGISTRAR / EDITAR STAFF
// ========================

function syncOrientationFieldVisibility() {
  const rankName = document.getElementById('staff-rank').value;
  const meta = config?.ranksMeta.find((r) => r.name === rankName);
  const needsOri = meta ? Number(meta.level) <= (config.maxOrientationRankLevel || 4) : true;
  document.getElementById('field-staff-orientations').classList.toggle('hidden', !needsOri);
}
document.getElementById('staff-rank').addEventListener('change', syncOrientationFieldVisibility);

window.editStaff = (id) => {
  const member = staffList.find((s) => s.id === id);
  if (!member) return;
  document.getElementById('staff-id').value = member.id;
  document.getElementById('staff-name').value = member.name;
  document.getElementById('staff-discord').value = member.discord_id;
  document.getElementById('staff-rank').value = member.rank;
  document.getElementById('staff-status').value = member.status;
  document.getElementById('staff-joined').value = member.joined_at || todayLocalISO();
  document.getElementById('staff-rank-date').value = member.rank_obtained_at || todayLocalISO();
  document.getElementById('staff-orientations').value = member.orientations || 0;
  document.getElementById('staff-notes').value = member.notes || '';
  setPickerValues('picker-encargado', member.encargado_de || []);
  setPickerValues('picker-principal', member.principal_de || []);
  setPickerValues('picker-subrangos', member.subrangos || []);
  syncOrientationFieldVisibility();

  document.getElementById('staff-form-title').textContent = `✏️ Editando a ${member.name}`;
  document.getElementById('btn-save-staff').textContent = '💾 Actualizar Cambios';
  document.getElementById('btn-cancel-edit').classList.remove('hidden');
  switchView('form');
};

function resetStaffForm() {
  document.getElementById('staff-form').reset();
  document.getElementById('staff-id').value = '';
  const today = todayLocalISO();
  document.getElementById('staff-joined').value = today;
  document.getElementById('staff-rank-date').value = today;
  document.getElementById('staff-orientations').value = 0;
  setPickerValues('picker-encargado', []);
  setPickerValues('picker-principal', []);
  setPickerValues('picker-subrangos', []);
  syncOrientationFieldVisibility();
  document.getElementById('staff-form-title').textContent = '➕ Registrar Nuevo Miembro del Staff';
  document.getElementById('btn-save-staff').textContent = '💾 Guardar en el Censo';
  document.getElementById('btn-cancel-edit').classList.add('hidden');
}

document.getElementById('btn-cancel-edit').addEventListener('click', () => { resetStaffForm(); switchView('censo'); });

document.getElementById('staff-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('staff-id').value;
  const payload = {
    name: document.getElementById('staff-name').value.trim(),
    discord_id: document.getElementById('staff-discord').value.trim(),
    rank: document.getElementById('staff-rank').value,
    status: document.getElementById('staff-status').value,
    joined_at: document.getElementById('staff-joined').value,
    rank_obtained_at: document.getElementById('staff-rank-date').value,
    orientations: Number(document.getElementById('staff-orientations').value || 0),
    encargado_de: getPickerValues('picker-encargado'),
    principal_de: getPickerValues('picker-principal'),
    subrangos: getPickerValues('picker-subrangos'),
    notes: document.getElementById('staff-notes').value.trim()
  };

  try {
    if (id) {
      await api(`/api/staff/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
      showToast('Miembro actualizado correctamente.');
    } else {
      await api('/api/staff', { method: 'POST', body: JSON.stringify(payload) });
      showToast('Miembro registrado en el censo.');
    }
    resetStaffForm();
    switchView('censo');
  } catch (err) {
    showToast(err.message);
  }
});

// FILTROS CENSO
['filter-search', 'filter-rank', 'filter-encargado', 'filter-principal', 'filter-subrango', 'filter-status']
  .forEach((id) => document.getElementById(id).addEventListener('input', renderStaffTable));

function syncQuickFilterButtons() {
  document.getElementById('btn-only-ready').classList.toggle('btn-success', onlyReadyFilter);
  document.getElementById('btn-only-baja').classList.toggle('btn-danger', onlyBajaFilter);
}

document.getElementById('btn-clear-filters').addEventListener('click', () => {
  ['filter-search', 'filter-rank', 'filter-encargado', 'filter-principal', 'filter-subrango', 'filter-status']
    .forEach((id) => (document.getElementById(id).value = ''));
  onlyReadyFilter = false;
  onlyBajaFilter = false;
  syncQuickFilterButtons();
  renderStaffTable();
});

document.getElementById('btn-only-ready').addEventListener('click', () => { onlyReadyFilter = !onlyReadyFilter; syncQuickFilterButtons(); renderStaffTable(); });
document.getElementById('btn-only-baja').addEventListener('click', () => { onlyBajaFilter = !onlyBajaFilter; syncQuickFilterButtons(); renderStaffTable(); });
document.getElementById('card-stat-baja').addEventListener('click', () => { onlyBajaFilter = !onlyBajaFilter; syncQuickFilterButtons(); renderStaffTable(); });
document.getElementById('btn-sort').addEventListener('click', (e) => {
  sortAsc = !sortAsc;
  e.target.textContent = sortAsc ? '⬆️ Menor a Mayor' : '⬇️ Mayor a Menor';
  renderStaffTable();
});

// ========================
// REPORTE DE BAJAS
// ========================

async function loadDepartures() {
  try {
    departuresList = await api('/api/departures');
    const badge = document.getElementById('bajas-badge');
    badge.textContent = departuresList.length;
    badge.classList.toggle('hidden', departuresList.length === 0);
    renderDeparturesStats();
    renderDeparturesTable();
  } catch (err) {
    showToast(err.message);
  }
}

function renderDeparturesStats() {
  document.getElementById('baja-stat-total').textContent = departuresList.length;
  document.getElementById('baja-stat-vol').textContent = departuresList.filter((d) => d.departure_type === 'Baja Voluntaria').length;
  document.getElementById('baja-stat-exp').textContent = departuresList.filter((d) => ['Expulsión (3 Warns)', 'Falta Grave'].includes(d.departure_type)).length;
  document.getElementById('baja-stat-inac').textContent = departuresList.filter((d) => d.departure_type === 'Inactividad').length;
}

function renderDeparturesTable() {
  const q = normalizeSearch(document.getElementById('baja-search').value.trim());
  const fType = document.getElementById('baja-filter-type').value;
  const fRank = document.getElementById('baja-filter-rank').value;
  const canEdit = canEditCenso();

  const filtered = departuresList.filter((d) => {
    if (q) {
      const blob = normalizeSearch(`${d.name} ${d.discord_id} ${d.rank} ${d.departure_type} ${d.reason} ${d.processed_by} ${d.areas_summary}`);
      if (!blob.includes(q)) return false;
    }
    if (fType && d.departure_type !== fType) return false;
    if (fRank && d.rank !== fRank) return false;
    return true;
  });

  const tbody = document.getElementById('bajas-tbody');
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="${canEdit ? 6 : 5}" class="empty-cell">No hay registros de bajas que coincidan.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((d) => {
    const depMeta = config.departureTypes.find((t) => t.name === d.departure_type) || config.departureTypes[0];
    const extraMeta = [];
    if (d.joined_at) extraMeta.push(`Ingreso: ${formatDateShort(d.joined_at)}`);
    if (d.warns_at_departure > 0) extraMeta.push(`Warns: ${d.warns_at_departure}/${config.maxWarns || 3}`);
    if (d.rank_level <= (config.maxOrientationRankLevel || 4)) extraMeta.push(`Orient.: ${d.orientations_at_departure}`);

    return `
      <tr>
        <td>
          <strong style="font-size:0.96rem; color:#fff;">${escapeHtml(d.name)}</strong><br/>
          <span class="discord-copy" onclick="copyText('${escapeHtml(d.discord_id)}')">${escapeHtml(d.discord_id)}</span>
          ${d.areas_summary ? `<div class="join-meta">Áreas: ${escapeHtml(d.areas_summary)}</div>` : ''}
        </td>
        <td>
          ${renderRankBadge(d.rank)}
          ${extraMeta.length ? `<div class="join-meta">${escapeHtml(extraMeta.join(' · '))}</div>` : ''}
        </td>
        <td style="white-space:nowrap;">
          <span class="tag-chip" style="--c-color:${depMeta.color}; --c-border:${depMeta.border}; --c-bg:${depMeta.bg};">${depMeta.emoji} ${escapeHtml(depMeta.name)}</span>
          <div class="join-meta" style="margin-top:7px;">📅 Baja: <strong style="color:#fff;">${formatDateShort(d.departed_at)}</strong></div>
        </td>
        <td class="reason-cell">${escapeHtml(d.reason)}</td>
        <td style="white-space:nowrap;">
          <strong>${escapeHtml(d.processed_by)}</strong>
          ${d.processed_by_discord_id ? `<div class="join-meta">ID: ${escapeHtml(d.processed_by_discord_id)}</div>` : ''}
        </td>
        ${canEdit ? `<td><button class="btn btn-danger btn-sm" title="Eliminar registro" onclick="deleteDeparture(${d.id})">🗑️</button></td>` : ''}
      </tr>
    `;
  }).join('');
}

['baja-search', 'baja-filter-type', 'baja-filter-rank']
  .forEach((id) => document.getElementById(id).addEventListener('input', renderDeparturesTable));

window.openBajaModal = (staffId) => {
  const member = staffList.find((s) => s.id === staffId);
  if (!member) return;
  closeBajaAlertModal();

  document.getElementById('baja-form').reset();
  document.getElementById('baja-staff-id').value = member.id;
  document.getElementById('baja-modal-title').textContent = `📤 Registrar Baja · ${member.name}`;
  document.getElementById('baja-staff-summary').innerHTML = `Se retirará a <strong>${escapeHtml(member.name)}</strong> (${escapeHtml(member.rank)}) del Censo Activo y se guardará en el <strong>Reporte de Bajas</strong>.`;
  document.getElementById('baja-date').value = todayLocalISO();
  document.getElementById('baja-type').value = (member.warn_count || 0) >= (config.maxWarns || 3) ? 'Expulsión (3 Warns)' : 'Baja Voluntaria';
  document.getElementById('baja-modal').classList.remove('hidden');
};

function closeBajaModal() { document.getElementById('baja-modal').classList.add('hidden'); }
document.getElementById('btn-close-baja-modal').addEventListener('click', closeBajaModal);
document.getElementById('btn-cancel-baja').addEventListener('click', closeBajaModal);
document.getElementById('baja-modal').addEventListener('click', (e) => { if (e.target.id === 'baja-modal') closeBajaModal(); });

document.getElementById('baja-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = Number(document.getElementById('baja-staff-id').value);
  if (!id) return;
  try {
    const res = await api(`/api/staff/${id}/baja`, {
      method: 'POST',
      body: JSON.stringify({
        departure_type: document.getElementById('baja-type').value,
        departed_at: document.getElementById('baja-date').value,
        reason: document.getElementById('baja-reason').value.trim()
      })
    });
    closeBajaModal();
    closeModal();
    showToast(`📤 ${res.message}`);
  } catch (err) {
    showToast(err.message);
  }
});

document.getElementById('btn-open-manual-baja').addEventListener('click', () => {
  document.getElementById('manual-baja-form').reset();
  document.getElementById('mb-date').value = todayLocalISO();
  document.getElementById('manual-baja-modal').classList.remove('hidden');
});

function closeManualBajaModal() { document.getElementById('manual-baja-modal').classList.add('hidden'); }
document.getElementById('btn-close-manual-baja').addEventListener('click', closeManualBajaModal);
document.getElementById('btn-cancel-manual-baja').addEventListener('click', closeManualBajaModal);
document.getElementById('manual-baja-modal').addEventListener('click', (e) => { if (e.target.id === 'manual-baja-modal') closeManualBajaModal(); });

document.getElementById('manual-baja-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const res = await api('/api/departures', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('mb-name').value.trim(),
        discord_id: document.getElementById('mb-discord').value.trim(),
        rank: document.getElementById('mb-rank').value,
        departure_type: document.getElementById('mb-type').value,
        joined_at: document.getElementById('mb-joined').value,
        departed_at: document.getElementById('mb-date').value,
        reason: document.getElementById('mb-reason').value.trim()
      })
    });
    closeManualBajaModal();
    showToast(`📤 ${res.message}`);
  } catch (err) {
    showToast(err.message);
  }
});

window.deleteDeparture = async (id) => {
  if (!confirm('¿Eliminar este registro del historial de bajas?')) return;
  try { await api(`/api/departures/${id}`, { method: 'DELETE' }); showToast('Registro de baja eliminado.'); }
  catch (err) { showToast(err.message); }
};

// ========================
// MODAL EXPEDIENTE, ORIENTACIONES MANUALES, WARNS Y FEEDBACKS
// ========================

window.openDossier = async (staffId, preselectType = null) => {
  activeModalStaffId = staffId;
  document.getElementById('dossier-modal').classList.remove('hidden');
  if (preselectType) document.getElementById('feedback-type').value = preselectType;
  refreshActiveModal();
  await loadFeedbacks(staffId);
};

function refreshActiveModal() {
  const member = staffList.find((s) => s.id === activeModalStaffId);
  if (!member) { closeModal(); return; }

  const promo = getPromoInfo(member);
  const canEdit = canEditCenso();
  const statusMeta = config.statusMeta.find((st) => st.name === member.status) || config.statusMeta[0];
  const maxW = config.maxWarns || 3;
  const warns = Number(member.warn_count || 0);
  const isBaja = warns >= maxW;

  document.getElementById('modal-staff-name').textContent = member.name;
  document.getElementById('modal-staff-badges').innerHTML = `
    ${renderRankBadge(member.rank)}
    <span class="tag-chip" style="--c-color:${statusMeta.color}; --c-border:${statusMeta.border}; --c-bg:${statusMeta.bg};">${statusMeta.emoji} ${escapeHtml(statusMeta.name)}</span>
    <span class="tag-chip" style="--c-color:${isBaja ? '#fecaca' : warns > 0 ? '#fcd34d' : '#6ee7b7'}; --c-border:${isBaja ? '#ef4444' : warns > 0 ? '#f59e0b' : '#10b981'}; --c-bg:${isBaja ? 'rgba(239,68,68,0.22)' : warns > 0 ? 'rgba(245,158,11,0.16)' : 'rgba(16,185,129,0.14)'};">${isBaja ? '🚨' : '⚠️'} Warns: ${warns}/${maxW}</span>
    <span class="discord-copy" style="margin-top:0;" onclick="copyText('${escapeHtml(member.discord_id)}')">ID: ${escapeHtml(member.discord_id)}</span>
  `;

  const bajaBanner = document.getElementById('modal-baja-banner');
  if (isBaja) {
    bajaBanner.classList.remove('hidden');
    document.getElementById('modal-baja-sub').textContent = `${member.name} acumula ${warns}/${maxW} Warns. Corresponde aplicar baja del Staff.`;
    document.getElementById('modal-baja-actions').innerHTML = canEdit
      ? `<button class="btn btn-warning btn-sm" onclick="changeStaffStatus(${member.id}, 'Inactivo')">🔴 Marcar Inactivo</button>
         <button class="btn btn-danger btn-sm" onclick="openBajaModal(${member.id})">📤 Registrar Baja</button>`
      : '';
  } else bajaBanner.classList.add('hidden');

  const modalOriId = `ori-modal-${member.id}`;
  const oriBoxHtml = promo.requiresOrientations
    ? `<div class="dossier-box" style="${!promo.oriMet ? 'border-color:rgba(245,158,11,0.45);' : 'border-color:rgba(16,185,129,0.4);'}">
         <small>🧭 Orientaciones (Mín. ${promo.minOri})</small>
         ${canEdit
           ? `<div class="ori-manual-row" style="margin:4px 0;">
                <input type="number" id="${modalOriId}" class="ori-input" min="0" step="1" value="${promo.orientations}" onkeydown="if(event.key==='Enter'){saveManualOrientations(${member.id},'${modalOriId}');}" />
                <span class="ori-goal">/ ${promo.minOri}</span>
                <button class="btn btn-xs btn-pink-soft" type="button" onclick="saveManualOrientations(${member.id}, '${modalOriId}')">💾</button>
              </div>`
           : `<strong style="color:${promo.oriMet ? '#6ee7b7' : '#fcd34d'};">${promo.orientations} / ${promo.minOri}</strong>`}
         <div class="muted">${promo.oriMet ? '✅ Cumplidas' : `🔒 Faltan ${promo.missingOrientations}`}</div>
       </div>`
    : `<div class="dossier-box"><small>🧭 Orientaciones</small><strong>No aplica</strong><div class="muted">Rango administrativo</div></div>`;

  document.getElementById('modal-dossier-info').innerHTML = `
    <div class="dossier-box">
      <small>📅 Ingreso al Staff</small>
      <strong>${formatDateShort(member.joined_at)}</strong>
      <div class="muted">${formatDuration(promo.daysJoined)} en el equipo</div>
    </div>
    <div class="dossier-box">
      <small>⬆️ Rango Obtenido</small>
      <strong>${formatDateShort(member.rank_obtained_at)}</strong>
      <div class="muted">${formatDuration(promo.daysInRank)} en este rango</div>
    </div>
    ${oriBoxHtml}
    <div class="dossier-box" style="${isBaja ? 'border-color:#ef4444; background:rgba(239,68,68,0.1);' : ''}">
      <small>⚠️ Warns</small>
      <strong style="color:${isBaja ? '#fca5a5' : warns > 0 ? '#fcd34d' : '#6ee7b7'};">${warns} / ${maxW}</strong>
      <div class="muted">${isBaja ? '🚨 Límite superado' : `Restan ${maxW - warns} para baja`}</div>
    </div>
  `;

  const promoteBar = document.getElementById('modal-promote-bar');
  const promoteBtn = document.getElementById('btn-modal-promote');
  if (canEdit && !promo.isMax) {
    promoteBar.classList.remove('hidden');
    promoteBtn.disabled = !promo.oriMet;
    if (!promo.oriMet) {
      document.getElementById('modal-promote-text').innerHTML = `<strong>🔒 No puede ascender a ${escapeHtml(promo.rankMeta.nextRank)}:</strong> tiene <strong>${promo.orientations}/${promo.minOri} orientaciones</strong> (le faltan ${promo.missingOrientations}).`;
    } else if (promo.isReady) {
      document.getElementById('modal-promote-text').innerHTML = `<strong>🚀 ¡Listo para ascender!</strong> Cumplió tiempo y orientaciones para subir a <strong>${escapeHtml(promo.rankMeta.nextRank)}</strong>.`;
    } else {
      document.getElementById('modal-promote-text').innerHTML = `Siguiente rango: <strong>${escapeHtml(promo.rankMeta.nextRank)}</strong> (faltan ${promo.remainingDays} días; orientaciones cumplidas).`;
    }
  } else promoteBar.classList.add('hidden');

  const notesBox = document.getElementById('modal-notes-box');
  if (member.notes) { notesBox.classList.remove('hidden'); document.getElementById('modal-notes-text').textContent = member.notes; }
  else notesBox.classList.add('hidden');

  document.getElementById('feedback-form-wrapper').classList.toggle('hidden', !canEdit);
}

async function loadFeedbacks(staffId) {
  const listEl = document.getElementById('feedback-list');
  listEl.innerHTML = '<div class="muted">Cargando expediente...</div>';
  try {
    const items = await api(`/api/staff/${staffId}/feedbacks`);
    document.getElementById('modal-fb-count').textContent = items.length;
    const canEdit = canEditCenso();

    if (!items.length) {
      listEl.innerHTML = '<div class="muted text-center" style="padding:18px;">Aún no hay feedbacks ni warns registrados.</div>';
      return;
    }

    listEl.innerHTML = items.map((fb) => {
      const typeMeta = config.feedbackTypes.find((t) => t.name === fb.type) || config.feedbackTypes[0];
      const dateText = fb.created_at ? fb.created_at.slice(0, 16).replace('T', ' ') : '';
      return `
        <div class="feedback-item">
          <div class="feedback-item-top">
            <div class="action-group">
              <span class="tag-chip" style="--c-color:${typeMeta.color}; --c-border:${typeMeta.border}; --c-bg:${typeMeta.bg};">${typeMeta.emoji} ${escapeHtml(typeMeta.name)}</span>
              <strong style="font-size:0.84rem;">${escapeHtml(fb.author_name)}</strong>
              <span class="muted" style="font-size:0.75rem;">${escapeHtml(dateText)}</span>
            </div>
            ${canEdit ? `<button class="btn btn-danger btn-sm" onclick="deleteFeedback(${fb.id})">🗑️</button>` : ''}
          </div>
          <div class="feedback-comment">${escapeHtml(fb.comment)}</div>
        </div>
      `;
    }).join('');
  } catch (err) {
    listEl.innerHTML = `<div class="error-msg">${escapeHtml(err.message)}</div>`;
  }
}

function openBajaAlertModal(staffId, staffName, warnCount) {
  const maxW = config.maxWarns || 3;
  const canEdit = canEditCenso();
  document.getElementById('baja-alert-message').innerHTML = `<strong>${escapeHtml(staffName)}</strong> alcanzó <strong>${warnCount} / ${maxW} Warns</strong> (3er aviso).`;
  document.getElementById('baja-alert-buttons').innerHTML = canEdit
    ? `<button class="btn btn-warning" onclick="changeStaffStatus(${staffId}, 'Inactivo'); closeBajaAlertModal();">🔴 Marcar Inactivo</button>
       <button class="btn btn-danger" onclick="openBajaModal(${staffId})">📤 Registrar Baja</button>
       <button class="btn" onclick="closeBajaAlertModal()">Entendido</button>`
    : '<button class="btn btn-primary" onclick="closeBajaAlertModal()">Entendido</button>';
  document.getElementById('baja-alert-modal').classList.remove('hidden');
}

window.closeBajaAlertModal = () => document.getElementById('baja-alert-modal').classList.add('hidden');
document.getElementById('btn-close-baja-alert').addEventListener('click', closeBajaAlertModal);
document.getElementById('baja-alert-modal').addEventListener('click', (e) => { if (e.target.id === 'baja-alert-modal') closeBajaAlertModal(); });

document.getElementById('btn-modal-promote').addEventListener('click', () => { if (activeModalStaffId) promoteStaff(activeModalStaffId); });

document.getElementById('feedback-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!activeModalStaffId) return;
  const targetId = activeModalStaffId;
  const type = document.getElementById('feedback-type').value;
  const comment = document.getElementById('feedback-comment').value.trim();
  if (!comment) return;
  try {
    const res = await api(`/api/staff/${targetId}/feedbacks`, { method: 'POST', body: JSON.stringify({ type, comment }) });
    document.getElementById('feedback-comment').value = '';
    showToast(res.message || 'Registro guardado.');
    if (res.reached_baja) openBajaAlertModal(targetId, res.staff_name, res.warn_count);
  } catch (err) {
    showToast(err.message);
  }
});

window.deleteFeedback = async (feedbackId) => {
  if (!confirm('¿Eliminar este registro del expediente?')) return;
  try { await api(`/api/feedbacks/${feedbackId}`, { method: 'DELETE' }); showToast('Registro eliminado.'); }
  catch (err) { showToast(err.message); }
};

function closeModal() { activeModalStaffId = null; document.getElementById('dossier-modal').classList.add('hidden'); }
document.getElementById('btn-close-modal').addEventListener('click', closeModal);
document.getElementById('dossier-modal').addEventListener('click', (e) => { if (e.target.id === 'dossier-modal') closeModal(); });

// ========================
// GESTIÓN DE ACCESOS
// ========================

async function loadUsers() {
  if (!canCurrentUserManageAccess()) return;
  try {
    usersList = await api('/api/users');
    const pendingCount = usersList.filter((u) => u.role === 'pendiente').length;
    const badge = document.getElementById('pending-badge');
    const isOwner = currentUser.role === 'owner';
    badge.textContent = pendingCount;
    badge.classList.toggle('hidden', pendingCount === 0);

    document.getElementById('access-mode-banner').innerHTML = isOwner
      ? '👑 <strong>Propietario:</strong> Aprueba las cuentas de Discord que intenten entrar y decide quién más puede gestionar accesos.'
      : '🔑 <strong>Gestor autorizado:</strong> Puedes aprobar usuarios de Discord como Admin o Solo Lectura.';

    const roleLabels = {
      owner: '👑 Propietario',
      admin: '✅ Admin (Edita Censo)',
      lector: '👁️ Solo Lectura',
      pendiente: '⏳ Pendiente',
      rechazado: '🚫 Bloqueado'
    };

    document.getElementById('users-tbody').innerHTML = usersList.map((u) => {
      let accessPermCell = '';
      if (u.role === 'owner') {
        accessPermCell = '<span class="tag-chip" style="--c-color:#fde047; --c-border:#eab308; --c-bg:rgba(234,179,8,0.16);">👑 Siempre</span>';
      } else if (isOwner) {
        if (!['admin', 'lector'].includes(u.role)) accessPermCell = '<span class="muted">Aprueba primero</span>';
        else if (u.can_manage_access) {
          accessPermCell = `<div class="action-group"><span class="tag-chip" style="--c-color:#f9a8d4; --c-border:#ec4899; --c-bg:rgba(236,72,153,0.18);">🔑 Gestor</span><button class="btn btn-warning btn-sm" onclick="toggleAccessPermission(${u.id}, false)">Quitar</button></div>`;
        } else {
          accessPermCell = `<button class="btn btn-pink-soft btn-sm" onclick="toggleAccessPermission(${u.id}, true)">🔑 Hacer Gestor</button>`;
        }
      } else {
        accessPermCell = u.can_manage_access
          ? '<span class="tag-chip" style="--c-color:#f9a8d4; --c-border:#ec4899; --c-bg:rgba(236,72,153,0.18);">🔑 Gestor</span>'
          : '<span class="muted">—</span>';
      }

      let actionsCell = '';
      if (u.role === 'owner') actionsCell = '<span class="muted">Propietario</span>';
      else if (u.id === currentUser.id) actionsCell = '<span class="muted">Tu cuenta</span>';
      else if (!isOwner && u.can_manage_access) actionsCell = '<span class="muted">Protegido</span>';
      else {
        actionsCell = `<div class="action-group">
          <button class="btn btn-success btn-sm" onclick="setUserRole(${u.id}, 'admin')">Admin</button>
          <button class="btn btn-sm" onclick="setUserRole(${u.id}, 'lector')">Lector</button>
          <button class="btn btn-warning btn-sm" onclick="setUserRole(${u.id}, 'rechazado')">Bloquear</button>
          <button class="btn btn-danger btn-sm" onclick="deleteUser(${u.id})">🗑️</button>
        </div>`;
      }

      return `
        <tr>
          <td>
            <div style="display:flex; align-items:center; gap:9px;">
              ${u.avatar_url ? `<img src="${escapeHtml(u.avatar_url)}" class="user-avatar" alt="Avatar" />` : ''}
              <strong>${escapeHtml(u.name)}</strong>
            </div>
          </td>
          <td><span class="discord-copy" onclick="copyText('${escapeHtml(u.discord_id)}')">${escapeHtml(u.discord_id)}</span></td>
          <td>${roleLabels[u.role] || escapeHtml(u.role)}</td>
          <td>${accessPermCell}</td>
          <td>${actionsCell}</td>
        </tr>
      `;
    }).join('');
  } catch (err) {
    showToast(err.message);
  }
}

window.setUserRole = async (id, role) => {
  try { await api(`/api/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }); showToast('Permiso actualizado.'); }
  catch (err) { showToast(err.message); }
};

window.toggleAccessPermission = async (id, allow) => {
  try {
    const res = await api(`/api/users/${id}/access-permission`, { method: 'PATCH', body: JSON.stringify({ can_manage_access: allow }) });
    showToast(res.message);
  } catch (err) { showToast(err.message); }
};

window.deleteUser = async (id) => {
  if (!confirm('¿Eliminar esta cuenta definitivamente?')) return;
  try { await api(`/api/users/${id}`, { method: 'DELETE' }); showToast('Cuenta eliminada.'); }
  catch (err) { showToast(err.message); }
};

// TIEMPO REAL
socket.on('settings:updated', ({ minOrientations }) => {
  if (config && typeof minOrientations === 'number') {
    config.minOrientations = minOrientations;
    syncMinOrientationLabels();
    if (currentUser && ['owner', 'admin', 'lector'].includes(currentUser.role)) {
      renderStats();
      renderStaffTable();
      renderPromotionsView();
      if (activeModalStaffId) refreshActiveModal();
    }
  }
});
socket.on('staff:updated', () => { if (currentUser && ['owner', 'admin', 'lector'].includes(currentUser.role)) loadStaff(); });
socket.on('departures:updated', () => { if (currentUser && ['owner', 'admin', 'lector'].includes(currentUser.role)) loadDepartures(); });
socket.on('feedback:updated', ({ staffId }) => { if (activeModalStaffId === staffId) loadFeedbacks(staffId); });
socket.on('warn:bajaAlert', ({ staffName, warnCount }) => {
  if (currentUser && ['owner', 'admin', 'lector'].includes(currentUser.role)) {
    showToast(`🚨 3er Aviso (Baja): ${staffName} alcanzó ${warnCount}/3 Warns.`);
  }
});
socket.on('users:updated', () => { if (canCurrentUserManageAccess()) loadUsers(); });
socket.on('user:roleChanged', ({ userId, role, can_manage_access }) => {
  if (currentUser && currentUser.id === userId) {
    if (role === 'deleted') { logout(); showToast('Tu cuenta fue eliminada.'); }
    else {
      currentUser.role = role;
      if (typeof can_manage_access === 'boolean') currentUser.can_manage_access = can_manage_access;
      renderSessionState();
      showToast('Tus permisos han sido actualizados.');
    }
  }
});

init();