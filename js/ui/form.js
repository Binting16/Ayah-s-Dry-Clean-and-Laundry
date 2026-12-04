import { computePrice, formatPHP } from '../utils/currency.js';
import { validateDropOff } from '../utils/validation.js';
import { showToast } from './toast.js';
import { printReceipt } from './receipt.js';
import { escapeHtml } from '../utils/sanitize.js';

let appState = null;
let appDb = null;
let autocompleteDebounceTimer = null;

export function initForm(state, db) {
  appState = state;
  appDb = db;

  const form = document.getElementById('addForm');
  if (!form) return;

  const minWeight = state.settings.minWeight || 5;

  form.innerHTML = `
    <!-- Customer-Facing Live Total Banner -->
    <div class="customer-total-banner" id="customerTotalBanner">
      <div class="total-headline">
        <span class="total-tag">Customer Total</span>
        <span class="total-amount-display" id="liveTotalAmount">₱0</span>
      </div>
      <div class="total-calc-breakdown" id="liveTotalBreakdown">
        Enter weight to calculate price
      </div>
    </div>

    <div class="form-group" style="position:relative;">
      <label for="fName">Customer Name *</label>
      <input required id="fName" type="text" placeholder="e.g. Juan Dela Cruz" autocomplete="off">
      <ul class="autocomplete-list" id="nameSuggestions" style="display:none;"></ul>
    </div>

    <div class="form-group">
      <label for="fPhone">Cellphone (Optional)</label>
      <input id="fPhone" type="tel" placeholder="09xx xxx xxxx">
    </div>

    <div class="form-group">
      <label for="fWeight">Weight (kg) *</label>
      <input required id="fWeight" type="number" min="${minWeight}" step="0.5" placeholder="${minWeight}">
    </div>

    <div class="form-group">
      <label for="fType">Service Type *</label>
      <select id="fType">
        <option value="regular">Regular</option>
        <option value="express">Express</option>
      </select>
    </div>

    <div class="form-group">
      <label for="fPrice">Price (₱) *</label>
      <input required id="fPrice" type="number" min="0" step="1" placeholder="0">
    </div>

    <div class="form-group">
      <label for="fPaid">Payment Status *</label>
      <select id="fPaid">
        <option value="unpaid">Unpaid</option>
        <option value="paid">Paid (Timestamped)</option>
      </select>
    </div>

    <div class="btn-submit-wrap">
      <button type="submit" class="btn-primary" id="btnSubmitTx">
        <span>+ Add Transaction</span>
      </button>
    </div>
  `;

  const nameInput = document.getElementById('fName');
  const phoneInput = document.getElementById('fPhone');
  const weightInput = document.getElementById('fWeight');
  const typeSelect = document.getElementById('fType');
  const priceInput = document.getElementById('fPrice');
  const liveTotalAmount = document.getElementById('liveTotalAmount');
  const liveTotalBreakdown = document.getElementById('liveTotalBreakdown');
  const suggestionsList = document.getElementById('nameSuggestions');
  const hintEl = document.getElementById('formHint');

  function updatePriceDisplay() {
    const w = parseFloat(weightInput.value) || 0;
    const t = typeSelect.value;
    const rate = t === 'express' ? (appState.settings.rateExpress || 35) : (appState.settings.rateRegular || 20);
    const serviceLabel = t === 'express' ? 'Express Service' : 'Regular Service';

    if (w > 0) {
      const calculated = computePrice(w, t, {
        regular: appState.settings.rateRegular,
        express: appState.settings.rateExpress
      });

      // Update price input if it matches or is newly typed
      priceInput.value = calculated;

      if (liveTotalAmount) liveTotalAmount.textContent = formatPHP(calculated);
      if (liveTotalBreakdown) {
        liveTotalBreakdown.innerHTML = `${w} kg × ₱${rate}/kg · ${serviceLabel}`;
      }
    } else {
      if (liveTotalAmount) liveTotalAmount.textContent = '₱0';
      if (liveTotalBreakdown) liveTotalBreakdown.textContent = 'Enter weight to calculate price';
    }
  }

  // If staff manually modifies the price input (discounts/special adjustments)
  priceInput.addEventListener('input', () => {
    const customVal = parseFloat(priceInput.value) || 0;
    if (liveTotalAmount) liveTotalAmount.textContent = formatPHP(customVal);
    if (liveTotalBreakdown) {
      liveTotalBreakdown.innerHTML = `Custom Adjusted Price <span class="total-custom-badge">Discount/Special</span>`;
    }
  });

  weightInput.addEventListener('input', updatePriceDisplay);
  typeSelect.addEventListener('change', updatePriceDisplay);

  // Autocomplete typeahead for returning customers
  nameInput.addEventListener('input', () => {
    const q = nameInput.value.trim();
    if (autocompleteDebounceTimer) clearTimeout(autocompleteDebounceTimer);

    if (q.length < 2) {
      suggestionsList.style.display = 'none';
      suggestionsList.innerHTML = '';
      return;
    }

    autocompleteDebounceTimer = setTimeout(async () => {
      const matches = await appDb.searchCustomers(q);
      if (matches.length > 0) {
        suggestionsList.innerHTML = matches.map(c => `
          <li class="autocomplete-item" data-name="${escapeHtml(c.name)}" data-phone="${escapeHtml(c.phone || '')}">
            <span class="cust-name">${escapeHtml(c.name)}</span>
            ${c.phone ? `<span class="cust-phone">${escapeHtml(c.phone)}</span>` : ''}
          </li>
        `).join('');
        suggestionsList.style.display = 'block';

        suggestionsList.querySelectorAll('.autocomplete-item').forEach(item => {
          item.addEventListener('click', () => {
            nameInput.value = item.dataset.name;
            if (item.dataset.phone) phoneInput.value = item.dataset.phone;
            suggestionsList.style.display = 'none';
            weightInput.focus();
          });
        });
      } else {
        suggestionsList.style.display = 'none';
        suggestionsList.innerHTML = '';
      }
    }, 250);
  });

  // Hide suggestions if user clicks away
  document.addEventListener('click', (e) => {
    if (!nameInput.contains(e.target) && !suggestionsList.contains(e.target)) {
      suggestionsList.style.display = 'none';
    }
  });

  // Form submission — Date & Time are fully automatic!
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (hintEl) hintEl.textContent = '';

    const name = nameInput.value.trim();
    const phone = phoneInput.value.trim();
    const weight = parseFloat(weightInput.value);
    const type = typeSelect.value;
    const price = parseFloat(priceInput.value);
    const isPaid = document.getElementById('fPaid').value === 'paid';
    const currentMinWeight = appState.settings.minWeight || 5;

    const validation = validateDropOff({ name, phone, weight, price }, currentMinWeight);
    if (!validation.isValid) {
      if (hintEl) hintEl.textContent = validation.error;
      showToast(validation.error, 'error');
      return;
    }

    try {
      const newTx = await appDb.addTransaction({
        name,
        phone,
        weight,
        type,
        price,
        paid: isPaid,
        status: 'Received'
      });

      // Reset form & customer price banner
      form.reset();
      priceInput.value = '';
      weightInput.min = appState.settings.minWeight || 5;
      weightInput.placeholder = appState.settings.minWeight || 5;
      suggestionsList.style.display = 'none';

      if (liveTotalAmount) liveTotalAmount.textContent = '₱0';
      if (liveTotalBreakdown) liveTotalBreakdown.textContent = 'Enter weight to calculate price';

      // Refresh in-memory lists
      appState.allActive.unshift(newTx);
      appState.notify();

      if (appState.currentRole === 'customer') {
        showCustomerConfirmationModal(newTx, appState.settings);
      } else {
        // Toast with instant receipt print action for Worker/Owner
        showToast(`Order ${newTx.code} added successfully!`, 'success', 6000, [
          {
            label: '🖨️ Print Receipt',
            onClick: () => printReceipt(newTx, appState.settings)
          }
        ]);
      }
    } catch (err) {
      console.error('Failed to add transaction:', err);
      showToast('Could not save transaction. Please check connection.', 'error');
    }
  });
}

function showCustomerConfirmationModal(tx, settings) {
  const overlay = document.getElementById('modalOverlay');
  if (!overlay) return;

  const gcashInfo = settings?.gcashNumber
    ? `<div class="cust-confirm-pay"><strong>GCash:</strong> ${escapeHtml(settings.gcashNumber)} ${settings.gcashName ? `(${escapeHtml(settings.gcashName)})` : ''}</div>`
    : '';
  const mayaInfo = settings?.mayaNumber
    ? `<div class="cust-confirm-pay"><strong>Maya:</strong> ${escapeHtml(settings.mayaNumber)}</div>`
    : '';

  overlay.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" style="max-width:400px; text-align:center;">
      <div style="font-size:2.4rem; margin-bottom:6px;">🧺✅</div>
      <h3 class="modal-title" style="margin-bottom:6px;">Drop-off Received!</h3>
      <p class="modal-message" style="margin-bottom:14px;">
        Thank you, <strong>${escapeHtml(tx.name)}</strong>. Please keep your receipt code:
      </p>

      <div class="cust-confirm-box">
        <div class="cust-confirm-code">${escapeHtml(tx.code)}</div>
        <div class="cust-confirm-meta">${tx.weight} kg · ${tx.type === 'express' ? 'Express' : 'Regular'} · ${tx.paid ? 'PAID' : 'UNPAID'}</div>
        <div class="cust-confirm-total">Total: ${formatPHP(tx.price)}</div>
        ${gcashInfo}
        ${mayaInfo}
      </div>

      <div class="modal-actions" style="justify-content:center; margin-top:16px;">
        <button type="button" class="btn-primary" id="btnCloseCustomerConfirm" style="min-width:160px;">Done</button>
      </div>
    </div>
  `;

  overlay.style.display = 'flex';
  const closeFn = () => {
    overlay.style.display = 'none';
    overlay.innerHTML = '';
  };

  overlay.querySelector('#btnCloseCustomerConfirm')?.addEventListener('click', closeFn);
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) closeFn();
  });
}
