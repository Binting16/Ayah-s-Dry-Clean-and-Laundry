import { STORAGE_PREFIX } from './config.js';

const KEY_AUTH_CACHE = `${STORAGE_PREFIX}:auth_cache`;

/**
 * Computes lowercase hex SHA-256 hash using Web Crypto API
 * @param {string} str
 * @returns {Promise<string>}
 */
export async function sha256Hex(str) {
  const data = new TextEncoder().encode(String(str || ''));
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

async function getDefaultHashes() {
  return {
    employeeHash: await sha256Hex('1234'),
    ownerHash: await sha256Hex('admin123')
  };
}

function getCachedHashes() {
  try {
    const raw = localStorage.getItem(KEY_AUTH_CACHE);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function setCachedHashes(hashes) {
  try {
    localStorage.setItem(KEY_AUTH_CACHE, JSON.stringify(hashes));
  } catch (e) {
    console.warn('Could not save auth cache:', e);
  }
}

export const authManager = {
  async init(db, state) {
    // Ensure default hashes exist locally
    let cached = getCachedHashes();
    if (!cached) {
      cached = await getDefaultHashes();
      setCachedHashes(cached);
    }

    // Pull latest hashes from Google Sheets if online
    await this.refreshFromServer(db);

    // Always boot safely in Customer Mode
    this.applyRole(state, 'customer');
  },

  async refreshFromServer(db) {
    if (!db || db.getMode() !== 'google-sheets' || !navigator.onLine) return;
    try {
      const hashes = await db.getAuthHashes();
      if (hashes && hashes.employeeHash && hashes.ownerHash) {
        setCachedHashes(hashes);
      }
    } catch (e) {
      console.warn('Could not refresh auth hashes from server:', e);
    }
  },

  applyRole(state, role) {
    const safeRole = (role === 'owner' || role === 'worker') ? role : 'customer';
    state.currentRole = safeRole;
    document.body.dataset.role = safeRole;

    // Show/hide counter table section strictly for worker/owner
    const tableSection = document.getElementById('tableSection');
    if (tableSection) {
      tableSection.style.display = safeRole === 'customer' ? 'none' : '';
    }

    // Hide BIR overlay and Settings drawer if locking down
    if (safeRole === 'customer') {
      const birOverlay = document.getElementById('viewBirRecords');
      if (birOverlay) birOverlay.style.display = 'none';
      const settingsSidebar = document.getElementById('settingsSidebar');
      if (settingsSidebar) settingsSidebar.style.display = 'none';
    }

    state.notify();
  },

  lockToCustomer(state) {
    this.applyRole(state, 'customer');
  },

  async unlockRole(targetRole, plainPassword, db, state) {
    if (!plainPassword) {
      return { success: false, error: 'Please enter a password.' };
    }

    const inputHash = await sha256Hex(plainPassword);
    let cached = getCachedHashes();
    if (!cached) {
      cached = await getDefaultHashes();
      setCachedHashes(cached);
    }

    // Try server verification first if online & connected, else use local SHA-256 cache
    let valid = false;
    if (db && db.getMode() === 'google-sheets' && navigator.onLine) {
      try {
        valid = await db.verifyPassword(targetRole, inputHash);
        // Sync cache in background
        this.refreshFromServer(db);
      } catch (e) {
        // Fallback to local cache
        valid = this._verifyLocal(targetRole, inputHash, cached);
      }
    } else {
      valid = this._verifyLocal(targetRole, inputHash, cached);
    }

    if (!valid) {
      return { success: false, error: 'Incorrect password. Please try again.' };
    }

    this.applyRole(state, targetRole);
    return { success: true };
  },

  _verifyLocal(targetRole, inputHash, cached) {
    if (targetRole === 'owner') {
      return inputHash === cached.ownerHash;
    }
    if (targetRole === 'worker') {
      return inputHash === cached.employeeHash || inputHash === cached.ownerHash;
    }
    return false;
  },

  async changePasswords(ownerCurrentPlain, newEmployeePlain, newOwnerPlain, db) {
    if (!ownerCurrentPlain) {
      return { success: false, error: 'Enter your current Owner password to save changes.' };
    }
    if (!newEmployeePlain && !newOwnerPlain) {
      return { success: false, error: 'Enter at least one new password to update.' };
    }

    const ownerCurrentHash = await sha256Hex(ownerCurrentPlain);
    let cached = getCachedHashes() || await getDefaultHashes();

    if (ownerCurrentHash !== cached.ownerHash) {
      return { success: false, error: 'Current Owner password is incorrect.' };
    }

    const newEmployeeHash = newEmployeePlain ? await sha256Hex(newEmployeePlain) : null;
    const newOwnerHash = newOwnerPlain ? await sha256Hex(newOwnerPlain) : null;

    // Update local cache immediately
    const updatedCache = {
      employeeHash: newEmployeeHash || cached.employeeHash,
      ownerHash: newOwnerHash || cached.ownerHash
    };
    setCachedHashes(updatedCache);

    // Persist to Google Sheets (or queue offline)
    if (db) {
      await db.updatePasswords(ownerCurrentHash, newEmployeeHash, newOwnerHash);
    }

    return { success: true };
  }
};
