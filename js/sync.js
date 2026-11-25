import { STORAGE_PREFIX } from './config.js';
import { showToast } from './ui/toast.js';

const KEY_QUEUE = `${STORAGE_PREFIX}:sync_queue`;

let statusListeners = [];
let isSyncing = false;
let appDb = null;

function getLocalQueue() {
  try {
    const raw = localStorage.getItem(KEY_QUEUE);
    return raw ? JSON.parse(raw) : [];
  } catch (e) {
    console.error('Error reading sync queue:', e);
    return [];
  }
}

function setLocalQueue(items) {
  try {
    localStorage.setItem(KEY_QUEUE, JSON.stringify(items));
  } catch (e) {
    console.error('Error writing sync queue:', e);
  }
}

function notifyStatus() {
  const currentStatus = syncManager.getStatus();
  statusListeners.forEach((fn) => {
    try {
      fn(currentStatus);
    } catch (e) {
      console.warn('Sync status listener error:', e);
    }
  });
}

export const syncManager = {
  /**
   * Initialize the sync manager, register online/offline & visibility hooks
   * @param {Object} dbInstance
   * @param {Function} [onStatusChange]
   */
  init(dbInstance, onStatusChange) {
    appDb = dbInstance;
    if (typeof onStatusChange === 'function') {
      statusListeners.push(onStatusChange);
    }

    // Network connection restored: auto-sync immediately
    window.addEventListener('online', () => {
      this.updateStatus();
      this.syncNow({ silent: true });
    });

    // Network lost: update pill state to offline
    window.addEventListener('offline', () => {
      this.updateStatus();
    });

    // App tab refocused: check and sync if online
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        this.syncNow({ silent: true });
      }
    });

    // Periodic 60-second heartbeat to flush any pending queue
    setInterval(() => {
      if (navigator.onLine && this.getPendingCount() > 0 && !isSyncing) {
        this.syncNow({ silent: true });
      }
    }, 60000);

    this.updateStatus();
    return this;
  },

  subscribe(listener) {
    if (typeof listener === 'function' && !statusListeners.includes(listener)) {
      statusListeners.push(listener);
    }
  },

  getQueue() {
    return getLocalQueue();
  },

  getPendingCount() {
    return getLocalQueue().length;
  },

  enqueue(type, payload) {
    const queue = getLocalQueue();
    const entry = {
      id: 'op_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      type,
      payload,
      queuedAt: Date.now()
    };
    queue.push(entry);
    setLocalQueue(queue);
    this.updateStatus();
    return entry;
  },

  clearQueue() {
    setLocalQueue([]);
    this.updateStatus();
  },

  getStatus() {
    const pendingCount = this.getPendingCount();
    const online = typeof navigator.onLine === 'boolean' ? navigator.onLine : true;

    if (isSyncing) {
      return { status: 'syncing', pendingCount, isOnline: online };
    }
    if (!online) {
      return { status: 'offline', pendingCount, isOnline: false };
    }
    if (pendingCount > 0) {
      return { status: 'pending', pendingCount, isOnline: true };
    }
    return { status: 'synced', pendingCount: 0, isOnline: true };
  },

  updateStatus() {
    notifyStatus();
  },

  /**
   * Flushes all queued operations to Google Sheets Web App
   * @param {Object} [options={}]
   * @param {boolean} [options.silent=false]
   * @param {boolean} [options.interactive=false]
   */
  async syncNow(options = {}) {
    const { silent = false, interactive = false } = options;

    if (isSyncing) return;

    const online = typeof navigator.onLine === 'boolean' ? navigator.onLine : true;
    if (!online) {
      this.updateStatus();
      if (interactive) {
        showToast('You are currently offline. Changes are saved locally and will automatically sync once internet returns.', 'warning');
      }
      return;
    }

    if (!appDb) return;

    const webAppUrl = appDb.getWebAppUrl();
    const queue = getLocalQueue();

    if (!webAppUrl || webAppUrl === 'REPLACE_ME_WITH_APPS_SCRIPT_WEBAPP_URL') {
      this.updateStatus();
      if (interactive) {
        showToast('Please set your Google Sheets Apps Script Web App URL in Settings first.', 'info');
      }
      return;
    }

    if (queue.length === 0) {
      this.updateStatus();
      if (interactive) {
        showToast('All transactions and records are currently up to date.', 'info');
      }
      return;
    }

    isSyncing = true;
    notifyStatus();

    try {
      const response = await appDb.batchSync(queue);
      const processedCount = (response && response.result && response.result.processed) || queue.length;

      // Queue successfully pushed: clear outbox
      this.clearQueue();
      isSyncing = false;
      this.updateStatus();

      if (!silent || interactive) {
        showToast(`Successfully synced ${processedCount} pending record(s) to Google Sheets!`, 'success');
      }
    } catch (err) {
      console.warn('Batch sync failed, retaining items in queue:', err);
      isSyncing = false;
      this.updateStatus();

      if (!silent || interactive) {
        showToast(`Sync failed: ${err.message || 'Network error'}. Changes are safely stored offline.`, 'warning');
      }
    }
  }
};
