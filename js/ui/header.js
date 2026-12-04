import { openSettings } from './settings.js';
import { syncManager } from '../sync.js';
import { authManager } from '../auth.js';
import { showToast } from './toast.js';

let appState = null;
let appDb = null;

export function initHeader(state, db) {
  appState = state;
  appDb = db;

  const settingsBtn = document.getElementById('settingsBtn');
  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => {
      openSettings(state);
    });
  }

  const btnRoleSwitch = document.getElementById('btnRoleSwitch');
  if (btnRoleSwitch) {
    btnRoleSwitch.addEventListener('click', () => {
      openRoleSwitchModal(state, db);
    });
  }

  const btnLockCustomer = document.getElementById('btnLockCustomer');
  if (btnLockCustomer) {
    btnLockCustomer.addEventListener('click', () => {
      authManager.lockToCustomer(state);
      showToast('Locked to Customer Mode.', 'info', 2500);
    });
  }

  const btnSyncNow = document.getElementById('btnSyncNow');
  if (btnSyncNow) {
    btnSyncNow.addEventListener('click', (e) => {
      e.stopPropagation();
      syncManager.syncNow({ interactive: true });
    });
  }

  // Subscribe to sync status updates
  syncManager.subscribe((statusInfo) => {
    renderSyncPill(statusInfo);
  });

  // Initial render
  updateHeaderRoleUI(state);
  renderSyncPill(syncManager.getStatus());
  updateDbBanner(state);
}

export function updateHeaderRoleUI(state) {
  const role = state?.currentRole || 'customer';
  const btnSwitch = document.getElementById('btnRoleSwitch');
  const iconEl = document.getElementById('roleBadgeIcon');
  const textEl = document.getElementById('roleBadgeText');
  const btnLock = document.getElementById('btnLockCustomer');
  const settingsBtn = document.getElementById('settingsBtn');
  const syncPill = document.getElementById('syncStatusPill');

  if (btnSwitch && iconEl && textEl) {
    btnSwitch.classList.remove('is-customer', 'is-worker', 'is-owner');
    btnSwitch.classList.add(`is-${role}`);

    if (role === 'owner') {
      iconEl.textContent = '👑';
      textEl.textContent = 'Owner';
    } else if (role === 'worker') {
      iconEl.textContent = '👷';
      textEl.textContent = 'Worker';
    } else {
      iconEl.textContent = '👤';
      textEl.textContent = 'Customer';
    }
  }

  if (btnLock) {
    btnLock.style.display = role === 'customer' ? 'none' : 'inline-flex';
  }

  if (settingsBtn) {
    settingsBtn.style.display = role === 'customer' ? 'none' : 'inline-flex';
    settingsBtn.title = role === 'worker' ? 'Worker Cash In & Out' : 'Manager & Settings';
  }

  if (syncPill) {
    syncPill.style.display = role === 'customer' ? 'none' : 'inline-flex';
  }

  updateDbBanner(state);
}

export function openRoleSwitchModal(state, db) {
  const overlay = document.getElementById('modalOverlay');
  if (!overlay) return;

  let selectedRole = state.currentRole === 'customer' ? 'worker' : (state.currentRole === 'worker' ? 'owner' : 'customer');

  overlay.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" style="max-width:420px;">
      <h3 class="modal-title">🔐 Switch Interface Mode</h3>
      <p class="modal-message" style="margin-bottom:14px;">
        Choose who is using the counter screen:
      </p>

      <div class="role-picker-grid">
        <button type="button" class="role-pick-btn ${selectedRole === 'customer' ? 'is-selected' : ''}" data-pick-role="customer">
          <span class="role-pick-icon">👤</span>
          <span class="role-pick-label">Customer</span>
          <span class="role-pick-sub">Drop-off only</span>
        </button>
        <button type="button" class="role-pick-btn ${selectedRole === 'worker' ? 'is-selected' : ''}" data-pick-role="worker">
          <span class="role-pick-icon">👷</span>
          <span class="role-pick-label">Worker</span>
          <span class="role-pick-sub">Orders & Cashflow</span>
        </button>
        <button type="button" class="role-pick-btn ${selectedRole === 'owner' ? 'is-selected' : ''}" data-pick-role="owner">
          <span class="role-pick-icon">👑</span>
          <span class="role-pick-label">Owner</span>
          <span class="role-pick-sub">BIR, Pricing & Sync</span>
        </button>
      </div>

      <form id="roleAuthForm" style="margin-top:16px;">
        <div id="rolePasswordWrap" style="display:${selectedRole === 'customer' ? 'none' : 'block'}; margin-bottom:12px;">
          <label for="rolePasswordInput" style="display:block; font-size:0.82rem; font-weight:600; margin-bottom:6px;">
            Enter Password
          </label>
          <div style="display:flex; gap:6px;">
            <input type="password" id="rolePasswordInput" placeholder="Enter password..." autocomplete="current-password" style="flex:1; padding:10px 12px; border:1px solid var(--border); border-radius:var(--radius-sm); font-size:0.95rem;">
            <button type="button" class="btn-secondary" id="btnTogglePwdVis" style="min-height:40px; padding:0 12px;" title="Show/Hide Password">👁️</button>
          </div>
          <p id="roleAuthError" style="color:var(--danger); font-size:0.82rem; margin:6px 0 0; display:none;"></p>
        </div>

        <div class="modal-actions">
          <button type="button" class="btn-secondary" id="btnCancelRoleModal">Cancel</button>
          <button type="submit" class="btn-primary" id="btnConfirmRoleSwitch">Switch Mode</button>
        </div>
      </form>
    </div>
  `;

  overlay.style.display = 'flex';

  const pwdWrap = overlay.querySelector('#rolePasswordWrap');
  const pwdInput = overlay.querySelector('#rolePasswordInput');
  const errEl = overlay.querySelector('#roleAuthError');
  const btnToggleVis = overlay.querySelector('#btnTogglePwdVis');

  if (selectedRole !== 'customer') {
    setTimeout(() => pwdInput?.focus(), 50);
  }

  overlay.querySelectorAll('.role-pick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedRole = btn.dataset.pickRole;
      overlay.querySelectorAll('.role-pick-btn').forEach(b => b.classList.remove('is-selected'));
      btn.classList.add('is-selected');
      if (errEl) errEl.style.display = 'none';

      if (selectedRole === 'customer') {
        pwdWrap.style.display = 'none';
      } else {
        pwdWrap.style.display = 'block';
        pwdInput.value = '';
        pwdInput.focus();
      }
    });
  });

  btnToggleVis?.addEventListener('click', () => {
    if (!pwdInput) return;
    pwdInput.type = pwdInput.type === 'password' ? 'text' : 'password';
  });

  const closeModal = () => {
    overlay.style.display = 'none';
    overlay.innerHTML = '';
  };

  overlay.querySelector('#btnCancelRoleModal')?.addEventListener('click', closeModal);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeModal();
  });

  overlay.querySelector('#roleAuthForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();

    if (selectedRole === 'customer') {
      authManager.lockToCustomer(state);
      closeModal();
      showToast('Switched to Customer Mode.', 'info', 2500);
      return;
    }

    const password = pwdInput?.value || '';
    const confirmBtn = overlay.querySelector('#btnConfirmRoleSwitch');
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Verifying...';
    }

    const res = await authManager.unlockRole(selectedRole, password, db, state);
    if (!res.success) {
      if (errEl) {
        errEl.textContent = res.error || 'Incorrect password.';
        errEl.style.display = 'block';
      }
      if (confirmBtn) {
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Switch Mode';
      }
      pwdInput?.select();
      return;
    }

    closeModal();
    showToast(`Unlocked ${selectedRole === 'owner' ? 'Manager / Owner' : 'Worker / Employee'} Mode!`, 'success', 3000);
  });
}

export function renderSyncPill(statusInfo) {
  const pill = document.getElementById('syncStatusPill');
  const textEl = document.getElementById('syncStatusText');
  const btnSync = document.getElementById('btnSyncNow');

  if (!pill || !textEl) return;

  const { status, pendingCount } = statusInfo || { status: 'synced', pendingCount: 0 };

  pill.classList.remove('is-synced', 'is-pending', 'is-offline', 'is-syncing');
  pill.classList.add(`is-${status}`);

  if (status === 'syncing') {
    textEl.textContent = 'Syncing...';
    if (btnSync) btnSync.style.display = 'none';
  } else if (status === 'offline') {
    textEl.textContent = pendingCount > 0 ? `Offline (${pendingCount} pending)` : 'Offline';
    if (btnSync) btnSync.style.display = 'none';
  } else if (status === 'pending') {
    textEl.textContent = `${pendingCount} Unsynced`;
    if (btnSync) btnSync.style.display = 'inline-flex';
  } else {
    textEl.textContent = 'Synced';
    if (btnSync) btnSync.style.display = 'none';
  }
}

export function updateDbBanner(state) {
  const banner = document.getElementById('dbBanner');
  if (!banner) return;

  if (state.currentRole !== 'owner') {
    banner.style.display = 'none';
    return;
  }

  if (state.dbMode === 'localStorage' && !state.settings?.googleSheetsUrl) {
    banner.style.display = 'flex';
    banner.innerHTML = `
      <div class="db-banner-content">
        <span>💾 <strong>Local Storage Mode:</strong> Records are saved offline in this browser. To enable Google Sheets cloud sync, configure your Apps Script URL in <a href="#" id="bannerOpenSettings">Settings (⚙️)</a>.</span>
      </div>
      <button class="db-banner-close" title="Dismiss banner">&times;</button>
    `;

    banner.querySelector('#bannerOpenSettings')?.addEventListener('click', (e) => {
      e.preventDefault();
      openSettings(state);
    });

    banner.querySelector('.db-banner-close')?.addEventListener('click', () => {
      banner.style.display = 'none';
    });
  } else {
    banner.style.display = 'none';
  }
}
