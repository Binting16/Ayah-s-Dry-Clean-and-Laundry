import { openSettings } from './settings.js';
import { syncManager } from '../sync.js';

let appState = null;

export function initHeader(state) {
  appState = state;

  const settingsBtn = document.getElementById('settingsBtn');
  if (settingsBtn) {
    settingsBtn.addEventListener('click', () => {
      openSettings(state);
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
  renderSyncPill(syncManager.getStatus());
  updateDbBanner(state);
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
    // Synced
    textEl.textContent = 'Synced';
    if (btnSync) btnSync.style.display = 'none';
  }
}

export function updateDbBanner(state) {
  const banner = document.getElementById('dbBanner');
  if (!banner) return;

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
