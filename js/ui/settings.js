import { showToast } from './toast.js';
import { showModal } from './modal.js';
import { escapeHtml } from '../utils/sanitize.js';
import { formatPHP } from '../utils/currency.js';
import { formatISO, formatDateTime } from '../utils/dates.js';
import { openBirView } from './bir.js';
import { CASHFLOW_CATEGORIES } from '../config.js';
import { syncManager } from '../sync.js';
import { exportCashflowToCSV } from '../utils/export.js';
import { authManager } from '../auth.js';
import { openRoleSwitchModal } from './header.js';

let appState = null;
let appDb = null;
let saveDebounceTimer = null;
const openAccordions = new Set();
let cachedCodeGs = '';

async function loadCodeGsText() {
  if (cachedCodeGs) return cachedCodeGs;
  const res = await fetch('./code.gs');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  cachedCodeGs = await res.text();
  return cachedCodeGs;
}

export function initSettings(state, db) {
  appState = state;
  appDb = db;

  updateBodyPrintClass(state.settings.printMode || 'a4');
}

function updateBodyPrintClass(mode) {
  document.body.classList.remove('print-mode-a4', 'print-mode-thermal-80', 'print-mode-thermal-58');
  document.body.classList.add(`print-mode-${mode || 'a4'}`);
}

export async function openSettings(state) {
  if (!state || state.currentRole === 'customer') return;
  const isOwner = state.currentRole === 'owner';

  const sidebar = document.getElementById('settingsSidebar');
  if (!sidebar) return;

  const s = state.settings || {};
  const todayStr = formatISO(new Date());

  // 1. Calculate private daily collections (Owner only)
  const allOrders = [...(state.allActive || []), ...(state.allReleased || [])];
  const paidToday = allOrders.filter(t => {
    if (!t.paid) return false;
    if (String(t.recordStatus).toUpperCase() === 'DELETED') return false;
    const pDate = t.paidAt ? formatISO(t.paidAt) : null;
    const cDate = t.date || (t.createdAt ? formatISO(t.createdAt) : null);
    return pDate === todayStr || cDate === todayStr;
  });
  const collectedToday = paidToday.reduce((sum, t) => sum + (Number(t.price) || 0), 0);

  // 2. Calculate today's cashflow movements
  const cashflows = await appDb.getCashflow(50);
  const todayCashflows = cashflows.filter(c => c.date === todayStr);
  const expensesToday = todayCashflows
    .filter(c => c.type === 'OUT')
    .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  const cashInToday = todayCashflows
    .filter(c => c.type === 'IN')
    .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  const budgetToday = todayCashflows
    .filter(c => c.type === 'BUDGET')
    .reduce((sum, c) => sum + (Number(c.amount) || 0), 0);
  const netDrawerToday = collectedToday + budgetToday + cashInToday - expensesToday;

  const renderCashflowRow = (c) => {
    const t = (c.type || 'OUT').toUpperCase();
    const badgeClass = t === 'OUT' ? 'cf-badge-out' : (t === 'BUDGET' ? 'cf-badge-budget' : 'cf-badge-in');
    const sign = t === 'OUT' ? '-' : '+';
    const label = t === 'BUDGET' ? 'Initial Budget' : c.category;
    return `
      <div class="cf-recent-row">
        <span class="cf-recent-label">
          <span class="cf-badge ${badgeClass}">${t === 'BUDGET' ? 'BUDGET' : t}</span>
          ${escapeHtml(label)}${c.notes ? `: ${escapeHtml(c.notes)}` : ''}
        </span>
        <strong class="cf-amount-${t.toLowerCase()}">${sign}${formatPHP(c.amount)}</strong>
      </div>
    `;
  };

  sidebar.innerHTML = `
    <div class="settings-header">
      <h2>${isOwner ? '👑 Manager & Settings' : '👷 Worker Cashflow'}</h2>
      <button class="icon-btn" id="closeSettingsBtn" title="Close">✕</button>
    </div>

    ${isOwner ? `
      <!-- Private Daily Shift & Cash Drawer Summary (Owner Only) -->
      <div class="settings-group" style="background:var(--surface-subtle); padding:14px; border-radius:var(--radius-md); border:1px solid var(--border);">
        <h3 style="margin-top:0; color:var(--primary-dark);">💰 Daily Shift & Cash Drawer (Private)</h3>
        <div style="display:flex; justify-content:space-between; margin:6px 0; font-size:0.9rem;">
          <span>Laundry Collected Today:</span>
          <strong style="color:var(--success-dark);">${formatPHP(collectedToday)} (${paidToday.length} orders)</strong>
        </div>
        ${budgetToday > 0 ? `
          <div style="display:flex; justify-content:space-between; margin:6px 0; font-size:0.9rem;">
            <span>Initial Budget Today:</span>
            <strong style="color:#1E40AF;">+${formatPHP(budgetToday)}</strong>
          </div>
        ` : ''}
        ${cashInToday > 0 ? `
          <div style="display:flex; justify-content:space-between; margin:6px 0; font-size:0.9rem;">
            <span>Cash IN (Top-up):</span>
            <strong style="color:var(--success-dark);">+${formatPHP(cashInToday)}</strong>
          </div>
        ` : ''}
        <div style="display:flex; justify-content:space-between; margin:6px 0; font-size:0.9rem;">
          <span>Petty Cash / Delivery Out:</span>
          <strong style="color:var(--danger);">-${formatPHP(expensesToday)}</strong>
        </div>
        <hr style="border:none; border-top:1px dashed var(--border); margin:10px 0;">
        <div style="display:flex; justify-content:space-between; font-size:1rem;">
          <span><strong>Net Drawer Cash:</strong></span>
          <strong style="color:var(--primary-dark); font-family:var(--font-display); font-size:1.25rem;">${formatPHP(netDrawerToday)}</strong>
        </div>
      </div>
    ` : ''}

    <!-- Cash In & Out / Petty Cash Logger (Worker & Owner) -->
    <div class="settings-group">
      <h3>🛵 Money In / Money Out & Initial Budget</h3>
      <p style="font-size:0.78rem; color:var(--ink-secondary); margin:0 0 6px;">
        Log starting cash budget, parcel rider fees, deliveries, gas refills, or supplies.
      </p>

      <form id="cashflowQuickForm" style="display:flex; flex-direction:column; gap:8px;">
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:8px;">
          <select id="cfType" style="padding:8px; border:1px solid var(--border); border-radius:var(--radius-sm); font-size:0.85rem; background:#fff;">
            <option value="OUT">Cash OUT (Expense)</option>
            <option value="IN">Cash IN (Top-up)</option>
            <option value="BUDGET">Initial Budget (Opening Cash)</option>
          </select>
          <input type="number" id="cfAmount" placeholder="Amount (₱)" min="1" step="1" required style="padding:8px; border:1px solid var(--border); border-radius:var(--radius-sm); font-size:0.85rem;">
        </div>

        <select id="cfCategory" style="padding:8px; border:1px solid var(--border); border-radius:var(--radius-sm); font-size:0.85rem; background:#fff;">
          ${CASHFLOW_CATEGORIES.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
        </select>

        <input type="text" id="cfNotes" placeholder="Notes (e.g. Shopee parcel, Rider tip, Gas)" style="padding:8px; border:1px solid var(--border); border-radius:var(--radius-sm); font-size:0.85rem;">

        <button type="submit" class="btn-secondary" style="min-height:36px; padding:6px 12px; font-size:0.85rem;">
          + Log Cash Movement
        </button>
      </form>

      <div id="cashflowRecentList" style="margin-top:8px; max-height:160px; overflow-y:auto; font-size:0.8rem; border:1px solid var(--border); border-radius:var(--radius-sm); padding:6px;">
        ${cashflows.slice(0, 5).map(renderCashflowRow).join('') || '<div style="color:var(--ink-secondary); text-align:center; padding:6px;">No recent cash movements.</div>'}
      </div>

      ${isOwner ? `
        <button type="button" class="btn-secondary" id="btnExportCashflowCsv" style="width:100%; margin-top:4px; min-height:36px; font-size:0.85rem;">
          📥 Download Cashflow CSV (Separate from BIR)
        </button>
      ` : ''}
    </div>

    ${!isOwner ? `
      <div class="settings-group" style="border-top:1px dashed var(--border); padding-top:14px;">
        <button type="button" class="btn-primary" id="btnWorkerToOwner" style="width:100%; min-height:40px;">
          👑 Switch to Owner Mode
        </button>
        <span class="help-text">Owner password required to access BIR records, pricing, and cloud sync settings.</span>
      </div>
    ` : ''}

    ${isOwner ? `
    <!-- Owner / Accounting Records Link -->
    <div class="settings-group">
      <h3>Tax & Accounting Records</h3>
      <button class="btn-primary" id="btnOpenBirFromSettings" style="width:100%; min-height:44px;">
        📋 Open BIR & Financial Records
      </button>
      <span class="help-text">Access annual business reports, master ledgers, and official CSV exports away from customer view.</span>
    </div>

    <!-- Digital Payments (Collapsible) -->
    <div class="settings-accordion ${openAccordions.has('payments') ? 'is-open' : ''}" data-accordion-id="payments">
      <button type="button" class="settings-accordion-summary" aria-expanded="${openAccordions.has('payments') ? 'true' : 'false'}">
        <span class="settings-accordion-title">Digital Payments on Receipts (GCash / Maya)</span>
        <span class="settings-accordion-meta">
          <span class="settings-accordion-hint">${s.gcashNumber || s.mayaNumber ? 'Configured' : 'Not set'}</span>
          <span class="settings-accordion-chevron">▾</span>
        </span>
      </button>
      <div class="settings-accordion-body">
        <div class="settings-field">
          <label for="setGcashNum">GCash Mobile Number</label>
          <input type="text" id="setGcashNum" placeholder="e.g. 0917 123 4567" value="${escapeHtml(s.gcashNumber || '')}">
        </div>
        <div class="settings-field">
          <label for="setGcashName">GCash Account Name</label>
          <input type="text" id="setGcashName" placeholder="e.g. Ayah L." value="${escapeHtml(s.gcashName || '')}">
        </div>
        <div class="settings-field">
          <label for="setMayaNum">Maya Mobile Number (Optional)</label>
          <input type="text" id="setMayaNum" placeholder="e.g. 0918 765 4321" value="${escapeHtml(s.mayaNumber || '')}">
        </div>
      </div>
    </div>

    <!-- Pricing & Minimums (Collapsible) -->
    <div class="settings-accordion ${openAccordions.has('pricing') ? 'is-open' : ''}" data-accordion-id="pricing">
      <button type="button" class="settings-accordion-summary" aria-expanded="${openAccordions.has('pricing') ? 'true' : 'false'}">
        <span class="settings-accordion-title">Pricing & Minimums</span>
        <span class="settings-accordion-meta">
          <span class="settings-accordion-hint">₱${s.rateRegular || 20} / ₱${s.rateExpress || 35}</span>
          <span class="settings-accordion-chevron">▾</span>
        </span>
      </button>
      <div class="settings-accordion-body">
        <div class="settings-field">
          <label for="setRateReg">Regular Rate (₱/kg)</label>
          <input type="number" id="setRateReg" min="0" step="1" value="${s.rateRegular || 20}">
        </div>

        <div class="settings-field">
          <label for="setRateExp">Express Rate (₱/kg)</label>
          <input type="number" id="setRateExp" min="0" step="1" value="${s.rateExpress || 35}">
        </div>

        <div class="settings-field">
          <label for="setMinWeight">Minimum Weight (kg)</label>
          <input type="number" id="setMinWeight" min="0.5" step="0.5" value="${s.minWeight || 5}">
        </div>
      </div>
    </div>

    <!-- Business Details (Collapsible) -->
    <div class="settings-accordion ${openAccordions.has('business') ? 'is-open' : ''}" data-accordion-id="business">
      <button type="button" class="settings-accordion-summary" aria-expanded="${openAccordions.has('business') ? 'true' : 'false'}">
        <span class="settings-accordion-title">Business Details (Printed on Receipts)</span>
        <span class="settings-accordion-meta">
          <span class="settings-accordion-hint">${escapeHtml((s.printMode || 'a4').toUpperCase())}</span>
          <span class="settings-accordion-chevron">▾</span>
        </span>
      </button>
      <div class="settings-accordion-body">
        <div class="settings-field">
          <label for="setBizName">Business Name</label>
          <input type="text" id="setBizName" value="${escapeHtml(s.businessName || "Ayah's Dry Clean and Laundry Shop")}">
        </div>
        <div class="settings-field">
          <label for="setBizAddress">Business Address</label>
          <input type="text" id="setBizAddress" value="${escapeHtml(s.businessAddress || 'Your Address Here')}">
        </div>
        <div class="settings-field">
          <label for="setBizTIN">TIN Number</label>
          <input type="text" id="setBizTIN" value="${escapeHtml(s.businessTIN || '000-000-000-000')}">
        </div>
        <div class="settings-field">
          <label for="setBizPhone">Contact Phone</label>
          <input type="text" id="setBizPhone" value="${escapeHtml(s.businessPhone || '0900 000 0000')}">
        </div>
        <div class="settings-field">
          <label for="setPrintMode">Printer Format</label>
          <select id="setPrintMode">
            <option value="a4" ${s.printMode === 'a4' ? 'selected' : ''}>Standard A4 / Letter Paper</option>
            <option value="thermal-80" ${s.printMode === 'thermal-80' ? 'selected' : ''}>Thermal POS (80mm width)</option>
            <option value="thermal-58" ${s.printMode === 'thermal-58' ? 'selected' : ''}>Thermal POS (58mm width)</option>
          </select>
        </div>
      </div>
    </div>

    <!-- Google Sheets Cloud Sync & code.gs (Collapsible) -->
    <div class="settings-accordion ${openAccordions.has('sync') ? 'is-open' : ''}" data-accordion-id="sync">
      <button type="button" class="settings-accordion-summary" aria-expanded="${openAccordions.has('sync') ? 'true' : 'false'}">
        <span class="settings-accordion-title">☁️ Google Sheets Cloud Sync</span>
        <span class="settings-accordion-meta">
          <span class="settings-accordion-hint">${syncManager.getPendingCount()} pending</span>
          <span class="settings-accordion-chevron">▾</span>
        </span>
      </button>
      <div class="settings-accordion-body">
        <div class="settings-field">
          <label for="setSheetsUrl">Apps Script Web App URL</label>
          <input type="url" id="setSheetsUrl" placeholder="https://script.google.com/macros/s/.../exec" value="${escapeHtml(s.googleSheetsUrl || '')}">
        </div>
        <div style="display:flex; justify-content:space-between; align-items:center; font-size:0.85rem;">
          <span>Offline Outbox Queue:</span>
          <strong id="settingsPendingCount">${syncManager.getPendingCount()} pending changes</strong>
        </div>
        <div style="display:grid; grid-template-columns: 1fr 1fr; gap:8px;">
          <button type="button" class="btn-primary" id="btnSettingsSyncNow" style="min-height:38px; font-size:0.85rem;">
            🔄 Sync Now
          </button>
          <button type="button" class="btn-secondary" id="btnTestSheetsConn" style="min-height:38px; font-size:0.85rem;">
            ⚡ Test Connection
          </button>
        </div>
        <span class="help-text">Drop-offs work 100% offline. Records are queued locally and automatically sync to Google Sheets whenever internet is connected.</span>

        <!-- In-App code.gs Copy & Viewer -->
        <div class="code-gs-box">
          <div class="code-gs-header">
            <span>📜 Apps Script Backend (code.gs)</span>
          </div>
          <div style="display:grid; grid-template-columns: 1fr 1fr; gap:8px;">
            <button type="button" class="btn-secondary" id="btnCopyCodeGs" style="min-height:36px; font-size:0.82rem;">
              📋 Copy code.gs
            </button>
            <button type="button" class="btn-secondary" id="btnToggleCodeGs" style="min-height:36px; font-size:0.82rem;">
              👁️ View Code
            </button>
          </div>
          <div id="codeGsViewer" style="display:none; margin-top:4px;">
            <textarea id="codeGsPreview" class="code-gs-preview" readonly spellcheck="false" placeholder="Loading code.gs..."></textarea>
          </div>
          <span class="help-text">In Google Sheets: <strong>Extensions → Apps Script</strong> → paste → <strong>Deploy → Manage deployments → Edit → New version</strong> (keeps your same URL).</span>
        </div>
      </div>
    </div>

    <!-- System Maintenance & Testing Tools (Collapsible) -->
    <div class="settings-accordion ${openAccordions.has('maintenance') ? 'is-open' : ''}" data-accordion-id="maintenance">
      <button type="button" class="settings-accordion-summary" aria-expanded="${openAccordions.has('maintenance') ? 'true' : 'false'}">
        <span class="settings-accordion-title">System Maintenance & Testing Tools</span>
        <span class="settings-accordion-meta">
          <span class="settings-accordion-hint">#${s.counter || 0}</span>
          <span class="settings-accordion-chevron">▾</span>
        </span>
      </button>
      <div class="settings-accordion-body">
        <div class="settings-field">
          <label for="setCounterVal">Current Code Counter</label>
          <div style="display:flex; gap:8px;">
            <input type="number" id="setCounterVal" min="0" value="${s.counter || 0}" style="flex:1;">
            <button class="btn-secondary" id="btnResetCounter" style="min-height:40px; padding:4px 12px; font-size:0.85rem;">Reset to 0</button>
          </div>
          <span class="help-text">Next order code will use this number + 1.</span>
        </div>

        <button class="btn-danger" id="btnClearTestData" style="width:100%;">
          ⚠️ Clear All Test Records
        </button>
        <span class="help-text">Erases all test transactions for ${s.counterYear || new Date().getFullYear()} and resets code counter.</span>
      </div>
    </div>

    <!-- Security & Passwords (Collapsible) -->
    <div class="settings-accordion ${openAccordions.has('security') ? 'is-open' : ''}" data-accordion-id="security">
      <button type="button" class="settings-accordion-summary" aria-expanded="${openAccordions.has('security') ? 'true' : 'false'}">
        <span class="settings-accordion-title">🔐 Security & Passwords</span>
        <span class="settings-accordion-meta">
          <span class="settings-accordion-hint">Hidden in Sheet</span>
          <span class="settings-accordion-chevron">▾</span>
        </span>
      </button>
      <div class="settings-accordion-body">
        <form id="passwordChangeForm" style="display:flex; flex-direction:column; gap:10px;">
          <div class="settings-field">
            <label for="pwdCurrentOwner">Current Owner Password (Required)</label>
            <input type="password" id="pwdCurrentOwner" placeholder="Enter current owner password" required>
          </div>
          <div class="settings-field">
            <label for="pwdNewEmployee">New Employee Password (Optional)</label>
            <input type="password" id="pwdNewEmployee" placeholder="Leave blank to keep unchanged">
          </div>
          <div class="settings-field">
            <label for="pwdNewOwner">New Owner Password (Optional)</label>
            <input type="password" id="pwdNewOwner" placeholder="Leave blank to keep unchanged">
          </div>
          <button type="submit" class="btn-primary" style="min-height:38px; font-size:0.85rem;">
            🔑 Update Passwords
          </button>
        </form>
        <span class="help-text">Passwords are stored as SHA-256 hashes inside a hidden <code>_Auth</code> tab in Google Sheets.</span>
      </div>
    </div>
    ` : ''}
  `;

  sidebar.style.display = 'flex';

  // Wire Close Button
  sidebar.querySelector('#closeSettingsBtn')?.addEventListener('click', () => {
    sidebar.style.display = 'none';
  });

  // Wire Worker -> Owner Switch Button
  sidebar.querySelector('#btnWorkerToOwner')?.addEventListener('click', () => {
    sidebar.style.display = 'none';
    openRoleSwitchModal(appState, appDb);
  });

  // Wire Open BIR Button
  sidebar.querySelector('#btnOpenBirFromSettings')?.addEventListener('click', () => {
    sidebar.style.display = 'none';
    openBirView();
  });

  // Toggle category visibility when Initial Budget is selected
  const cfTypeEl = sidebar.querySelector('#cfType');
  const cfCatEl = sidebar.querySelector('#cfCategory');
  const cfNotesEl = sidebar.querySelector('#cfNotes');
  cfTypeEl?.addEventListener('change', () => {
    if (cfTypeEl.value === 'BUDGET') {
      if (cfCatEl) cfCatEl.style.display = 'none';
      if (cfNotesEl) cfNotesEl.placeholder = 'Notes (e.g. Morning opening change fund)';
    } else {
      if (cfCatEl) cfCatEl.style.display = 'block';
      if (cfNotesEl) cfNotesEl.placeholder = 'Notes (e.g. Shopee parcel, Rider tip, Gas)';
    }
  });

  // Wire Cashflow Quick Form
  const cfForm = sidebar.querySelector('#cashflowQuickForm');
  cfForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const type = document.getElementById('cfType').value;
    const amount = parseFloat(document.getElementById('cfAmount').value) || 0;
    const category = type === 'BUDGET' ? 'Initial Budget' : document.getElementById('cfCategory').value;
    const notes = document.getElementById('cfNotes').value.trim();

    if (amount <= 0) return;

    await appDb.addCashflow({ type, amount, category, notes });
    const toastLabel = type === 'BUDGET' ? 'Initial Budget' : (type === 'IN' ? 'Cash IN' : 'Expense');
    showToast(`Logged ${toastLabel}: ${formatPHP(amount)}`, 'success');
    openSettings(appState); // refresh drawer
  });

  // Wire Password Change Form
  sidebar.querySelector('#passwordChangeForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentOwner = document.getElementById('pwdCurrentOwner')?.value || '';
    const newEmp = document.getElementById('pwdNewEmployee')?.value || '';
    const newOwner = document.getElementById('pwdNewOwner')?.value || '';

    const res = await authManager.changePasswords(currentOwner, newEmp, newOwner, appDb);
    if (!res.success) {
      showToast(res.error || 'Could not update passwords.', 'error');
      return;
    }

    document.getElementById('pwdCurrentOwner').value = '';
    document.getElementById('pwdNewEmployee').value = '';
    document.getElementById('pwdNewOwner').value = '';
    showToast('Passwords updated and synced securely!', 'success', 4000);
  });

  // Wire Export Cashflow CSV Button
  sidebar.querySelector('#btnExportCashflowCsv')?.addEventListener('click', async () => {
    const entries = await appDb.getCashflow(1000);
    if (!entries || entries.length === 0) {
      showToast('No cashflow entries available to export.', 'info');
      return;
    }
    const yr = new Date().getFullYear();
    exportCashflowToCSV(entries, `ayah-laundry-cashflow-${yr}.csv`);
    showToast(`Exported ${entries.length} cashflow entries to CSV.`, 'success');
  });

  // Wire Reset Counter Button
  sidebar.querySelector('#btnResetCounter')?.addEventListener('click', async () => {
    await appDb.updateSettings({ counter: 0 });
    document.getElementById('setCounterVal').value = 0;
    appState.settings.counter = 0;
    showToast('Code counter reset to 0.', 'info');
  });

  // Wire Clear Test Data Button
  sidebar.querySelector('#btnClearTestData')?.addEventListener('click', () => {
    const yr = appState.settings.counterYear || new Date().getFullYear();
    showModal({
      title: `Clear All Test Data for ${yr}?`,
      message: `This will erase all transactions for ${yr} from Google Sheets and local storage, and reset the counter back to 0. Are you sure?`,
      confirmLabel: 'Clear All Data',
      confirmStyle: 'danger',
      onConfirm: async () => {
        await appDb.clearTestData(yr);
        appState.allActive = [];
        appState.allReleased = [];
        appState.allDeleted = [];
        appState.settings.counter = 0;
        appState.notify();
        showToast('All test records cleared. Slate is clean!', 'success');
        openSettings(appState);
      }
    });
  });

  // Wire Sync Now Button in Settings
  sidebar.querySelector('#btnSettingsSyncNow')?.addEventListener('click', async () => {
    await syncManager.syncNow({ interactive: true });
    const countEl = document.getElementById('settingsPendingCount');
    if (countEl) countEl.textContent = `${syncManager.getPendingCount()} pending changes`;
  });

  // Wire Test Connection Button
  sidebar.querySelector('#btnTestSheetsConn')?.addEventListener('click', async () => {
    showToast('Testing Google Sheets connection...', 'info', 2000);
    const result = await appDb.testConnection();
    if (result.success) {
      showToast('Google Sheets connection verified!', 'success');
    } else {
      showToast(`Connection failed: ${result.message}`, 'error', 5000);
    }
  });

  // Preserve multi-open accordion state across drawer refreshes
  sidebar.querySelectorAll('.settings-accordion').forEach(acc => {
    const btn = acc.querySelector('.settings-accordion-summary');
    const id = acc.dataset.accordionId;
    btn?.addEventListener('click', () => {
      const isOpen = acc.classList.toggle('is-open');
      btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      if (id) {
        if (isOpen) openAccordions.add(id);
        else openAccordions.delete(id);
      }
    });
  });

  // Wire Copy code.gs Button
  sidebar.querySelector('#btnCopyCodeGs')?.addEventListener('click', async () => {
    try {
      const codeText = await loadCodeGsText();
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(codeText);
        showToast('Copied latest code.gs! In Apps Script: Deploy → Manage deployments → Edit → New version.', 'success', 5000);
      } else {
        throw new Error('Clipboard API unavailable');
      }
    } catch (err) {
      // Fallback: open viewer and select text for manual copy
      const viewer = document.getElementById('codeGsViewer');
      const preview = document.getElementById('codeGsPreview');
      if (viewer && preview) {
        try {
          preview.value = await loadCodeGsText();
          viewer.style.display = 'block';
          preview.focus();
          preview.select();
          showToast('Opened code.gs below — press Ctrl+C / Copy to copy.', 'info', 4000);
        } catch (fetchErr) {
          showToast('Could not load code.gs file.', 'error');
        }
      }
    }
  });

  // Wire View / Hide code.gs Toggle
  sidebar.querySelector('#btnToggleCodeGs')?.addEventListener('click', async () => {
    const viewer = document.getElementById('codeGsViewer');
    const preview = document.getElementById('codeGsPreview');
    const btn = document.getElementById('btnToggleCodeGs');
    if (!viewer || !preview) return;

    const isHidden = viewer.style.display === 'none';
    if (isHidden) {
      viewer.style.display = 'block';
      if (btn) btn.textContent = '🙈 Hide Code';
      if (!preview.value) {
        preview.value = 'Loading code.gs...';
        try {
          preview.value = await loadCodeGsText();
        } catch (err) {
          preview.value = 'Error loading code.gs. Please check your connection.';
        }
      }
    } else {
      viewer.style.display = 'none';
      if (btn) btn.textContent = '👁️ View Code';
    }
  });

  // Attach change listeners to standard inputs
  const inputs = sidebar.querySelectorAll('input:not(#cfAmount):not(#cfNotes):not(#pwdCurrentOwner):not(#pwdNewEmployee):not(#pwdNewOwner), select:not(#cfType):not(#cfCategory)');
  inputs.forEach(inp => {
    inp.addEventListener('input', scheduleSave);
    inp.addEventListener('change', scheduleSave);
  });
}

function scheduleSave() {
  if (saveDebounceTimer) clearTimeout(saveDebounceTimer);
  saveDebounceTimer = setTimeout(async () => {
    const sheetsUrl = document.getElementById('setSheetsUrl')?.value?.trim() || '';
    const reg = parseFloat(document.getElementById('setRateReg')?.value) || 20;
    const exp = parseFloat(document.getElementById('setRateExp')?.value) || 35;
    const minW = parseFloat(document.getElementById('setMinWeight')?.value) || 5;
    const bName = document.getElementById('setBizName')?.value || '';
    const bAddr = document.getElementById('setBizAddress')?.value || '';
    const bTIN = document.getElementById('setBizTIN')?.value || '';
    const bPhone = document.getElementById('setBizPhone')?.value || '';
    const gNum = document.getElementById('setGcashNum')?.value || '';
    const gName = document.getElementById('setGcashName')?.value || '';
    const mNum = document.getElementById('setMayaNum')?.value || '';
    const mName = document.getElementById('setMayaName')?.value || '';
    const pMode = document.getElementById('setPrintMode')?.value || 'a4';
    const counterVal = parseInt(document.getElementById('setCounterVal')?.value, 10) || 0;

    const updates = {
      googleSheetsUrl: sheetsUrl,
      rateRegular: reg,
      rateExpress: exp,
      minWeight: minW,
      businessName: bName,
      businessAddress: bAddr,
      businessTIN: bTIN,
      businessPhone: bPhone,
      gcashNumber: gNum,
      gcashName: gName,
      mayaNumber: mNum,
      mayaName: mName,
      printMode: pMode,
      counter: counterVal
    };

    appState.settings = { ...appState.settings, ...updates };
    updateBodyPrintClass(pMode);

    const fWeight = document.getElementById('fWeight');
    if (fWeight) {
      fWeight.min = minW;
      fWeight.placeholder = minW;
    }

    await appDb.updateSettings(updates);
    showToast('Settings saved.', 'info', 2000);
  }, 400);
}
