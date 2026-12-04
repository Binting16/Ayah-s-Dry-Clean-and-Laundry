# Ayah's Dry Clean & Laundry — Full Architecture & Implementation Spec (v3.0)

> **Purpose**: This document is a self-contained, complete blueprint for an AI model or software engineer to implement. It covers every file, schema, Google Apps Script backend (`code.gs`), frontend UI component, and state transition. No external context is required.

---

## 1. Executive Summary & Key Architectural Updates (v3.0)

### What Changed in v3.0:

1. **Three-Tier Role-Based Interface Separation (`customer` | `worker` | `owner`)**:
   - **👤 Customer Mode (`customer` — Default Kiosk View)**:
     - Displays **only** the New Drop-off intake form (Customer Name, Phone, Weight, Service Type, Live Price Banner `TOTAL TO PAY: ₱XXX`).
     - Submitting an order in Customer Mode displays a clean **Order Confirmation Modal** (Receipt Code, Total to Pay, GCash/Maya payment details) and resets the form for the next customer.
     - Completely hides the Active/Released orders table, Petty Cash logger, Daily Shift totals, BIR records, and Settings.
   - **👷 Worker / Employee Mode (`worker` — Employee Password)**:
     - Unlocks the **Counter Orders Table** (mark Paid/Unpaid, advance status Received → Ongoing → Finished → Released, Print Receipt, Delete/Void with reason).
     - Unlocks the **Worker Cashflow Drawer** for logging **Money In / Money Out** (petty cash, rider deliveries, supplies) and viewing the **recent 5 cash movements** they logged.
     - Keeps **Total Collected Today / Net Drawer Cash**, **BIR & Financial Records**, **Pricing & Minimums**, **Google Sheets Cloud Sync**, **Maintenance Tools**, and **Password Settings** hidden from employees.
   - **👑 Manager / Owner Mode (`owner` — Owner Password)**:
     - Full administrative access: **Private Daily Shift & Cash Drawer**, **BIR & Financial Records**, **Pricing & Minimums**, **Business Details**, **Google Sheets Cloud Sync & `code.gs`**, **Password Management**, and **System Maintenance**.

2. **Hidden Password Storage in Google Sheets (`_Auth` Sheet) & Offline Verification**:
   - `code.gs` provisions a hidden sheet tab named `_Auth` using `sheet.hideSheet()`, keeping it out of sight in normal Google Sheets usage.
   - Stores **SHA-256 hashes** (`employeeHash`, `ownerHash`) rather than plaintext passwords.
   - **Default Passwords on First Setup**: Employee = `1234`, Owner = `admin123` (changeable anytime by Owner in Settings → 🔐 Security & Passwords).
   - Supports **offline authentication** via a local hash cache (`ayah-laundry:auth_cache`) so staff and the owner can unlock modes even without internet.
   - Manager/Owner can update both the **Employee Password** and **Owner Password** directly from the **🔐 Security & Passwords** dropdown in Owner Settings (with offline `batchSync` support).

3. **Header Role Badge & Manual 1-Tap Lock**:
   - Top header displays the current mode (`👤 Customer`, `👷 Worker`, `👑 Owner`) with a 1-tap **Switch / Unlock** trigger and a manual **🔒 Lock** button to immediately return to Customer Mode (no automatic inactivity lock).

4. **Yearly Column-Per-Day Cashflow Sheet (`Money In-Out YYYY`)**:
   - Provisions one cashflow tab per calendar year (`"Money In-Out 2026"`, `"Money In-Out 2027"`, etc.).
   - Uses **one column per day** with **color-coded entries**:
     - Row 1 (`A1`, `B1`, ...): Date (`YYYY-MM-DD`).
     - Rows `2..N`: Signed entries with note, color-coded in both Google Sheets and the app UI:
       - **Cash IN** (Green `#DCFCE7` / `#166534`): e.g., `+100 (Delivery / Parcel - Top-up)`
       - **Initial Budget / Opening Cash** (Blue `#DBEAFE` / `#1E40AF`): e.g., `+500 (Initial Budget - Morning change fund)`
       - **Cash OUT** (Red `#FEE2E2` / `#991B1B`): e.g., `-200 (Gas & Electricity - LPG refill)`
     - Bottom Cell (`Ax`): Bold daily net total, e.g., `Total: -100` (automatically pushed down and recalculated whenever a new entry is added to that day's column).
   - Completely excluded from BIR sales sheets and BIR CSV exports.

---

### Previous Updates (v2.5):

### What Changed in v2.5:

1. **Collapsible Settings Groups (Decluttered Manager Drawer)**:
   - Daily operational sections remain open by default at the top of the **Manager & Settings** drawer (`Daily Shift & Cash Drawer`, `Petty Cash, Parcels & Expenses`, and `Tax & Accounting Records`).
   - The 5 configuration and maintenance sections are wrapped in toggleable `<details class="settings-accordion">` dropdowns (collapsed by default) to minimize scrolling and clutter:
     - `Digital Payments on Receipts (GCash / Maya)`
     - `Pricing & Minimums`
     - `Business Details (Printed on Receipts)`
     - `☁️ Google Sheets Cloud Sync`
     - `System Maintenance & Testing Tools`
   - Open/closed state is preserved in-memory during the active session when the drawer refreshes.

2. **In-App `code.gs` Access for Easy Backend Updates**:
   - Inside the `☁️ Google Sheets Cloud Sync` dropdown, managers have direct access to the latest `code.gs` script:
     - **`📋 Copy code.gs` Button**: Fetches `./code.gs` and copies the entire Apps Script source to the clipboard in 1 click.
     - **`👁️ View Code` Toggle**: Expands a read-only monospace preview (`<textarea readonly>`) for manual inspection or copy fallback.
     - **`sw.js` Offline Cache**: Includes `./code.gs` in `PRECACHE_ASSETS` so the script remains accessible even offline.

---

### Previous Updates (v2.4):

### What Changed in v2.4:

1. **Strict Google Sheets Tab Isolation for Money In & Out**:
   - Customer orders and sales strictly populate year-based tabs (`2026`, `2027`).
   - All cash movements (petty cash, expenses, delivery rider fees, detergent/supplies, top-ups) are routed to a completely separate, dedicated sheet tab named `"Money In-Out"` (or `"Cashflow"`).
   - The `"Money In-Out"` tab features an automatic KPI summary header calculating live totals:
     - `Total Money IN`: `=SUMIF(E5:E, "IN", F5:F)`
     - `Total Money OUT`: `=SUMIF(E5:E, "OUT", F5:F)`
     - `Net Drawer Balance`: `=Total IN - Total OUT`
   - Customer sales rows are never mixed with store expenses in the cloud database.

2. **Guaranteed BIR CSV Export Purity**:
   - The official BIR CSV export (`exportToCSV`) strictly extracts customer drop-off transactions only.
   - Money In/Out records are 100% excluded from BIR records, BIR annual metrics, and BIR CSV exports.
   - Output filename formatted as `ayah-laundry-BIR-sales-[YEAR].csv`.

3. **Dedicated Cashflow / Expense CSV Exporter**:
   - Added a separate `"📥 Export Cashflow CSV"` action inside the private Settings drawer under Petty Cash & Deliveries.
   - Allows shop managers to download expense ledgers (`ayah-laundry-cashflow-[YEAR].csv`) separately for internal bookkeeping without contaminating tax sales records.

---

### Previous Updates (v2.3):

1. **True Offline-First Architecture (Zero-Internet Intakes)**
   - The app can be used 100% offline without an active internet connection.
   - Staff can continue to create drop-offs (`26-A1`, `26-A2`), mark paid, release orders, soft-delete, and log cashflow.
   - All mutations are saved immediately to local storage and queued in an **Outbox Sync Queue** (`ayah-laundry:sync_queue`).

2. **Automated & Manual Synchronization**
   - **Auto-Sync on Reconnect**: Automatically listens to browser network events (`window.addEventListener('online')`) and uploads all pending changes to Google Sheets when connection is restored.
   - **Background Heartbeat**: Background check every 60 seconds if online.
   - **Manual "Sync Now" Option**: Trigger immediate sync on demand.
   - **Batch Sync in `code.gs`**: `batchSync` endpoint in Google Apps Script receives all queued offline actions in a single network request.

3. **Subtle Sync Status Pill in Header**
   - `☁️ Synced` (green), `🟡 N Unsynced [Sync Now]` (yellow), `🔴 Offline (N pending)` (red), `🔄 Syncing...` (blue).

4. **Progressive Web App (PWA) Offline Installation**
   - Service Worker (`sw.js`) and Web App Manifest (`manifest.json`) pre-cache assets for zero-internet launching.

5. **Customer Privacy & Shift Management (from v2.2)**
   - Brand Tagline: `Wash, dry, fold.`
   - Watermark at footer: `Made by Jan Vincent "Binting" Aningat`.
   - Daily collection total is kept private inside the Settings drawer (`Daily Shift & Cash Drawer`).
   - Petty cash flow tracker (for Shopee/Lazada parcel fees, rider deliveries, gas, detergent).
   - GCash & Maya cashless payment numbers printed on customer receipts.
   - Customer Live Total Banner on drop-off form (`TOTAL TO PAY: ₱150 · 7.5 kg × ₱20/kg`).
   - Year-prefixed codes (`26-A1`) with automatic New Year rollover and reset tools.

---

## 2. Technology Stack & Deployment

| Component | Technology | Rationale |
|---|---|---|
| Frontend Host | **GitHub Pages** (`https://binting16.github.io/`) | Static hosting, free, fast, zero build step |
| Offline Engine | **Service Worker (`sw.js`) + Cache API** | Enables opening and running the web app without internet |
| App Manifest | **Web App Manifest (`manifest.json`)** | PWA installable on Android, iPad/iOS, Windows, Mac |
| Local Storage & Outbox | **`localStorage` Outbox Queue** | Immediate UI responsiveness and offline persistence |
| Primary Cloud Database | **Google Sheets + Google Apps Script (`code.gs`)** | Free cloud storage, accountant-friendly, no credit card required |
| Synchronization | **Batch Web App API (`fetch` POST)** | Bulk transactional replay with CORS compliance |
| Receipt Printing | CSS `@media print` + Thermal Mode | Standard A4 and POS 58mm/80mm thermal rolls |

---

## 3. Google Apps Script Backend (`code.gs`)

### 3.1 New Endpoint: `batchSync`
The backend accepts a `batchSync` action containing an array of pending operations executed while offline:

```json
{
  "action": "batchSync",
  "year": 2026,
  "operations": [
    { "type": "addTransaction", "payload": { "transaction": { ... } } },
    { "type": "updateTransaction", "payload": { "code": "26-A1", "updates": { "paid": true, "paidAt": 1732525400000 } } },
    { "type": "deleteTransaction", "payload": { "code": "26-A2", "reason": "Staff mistake" } },
    { "type": "addCashflow", "payload": { "entry": { ... } } }
  ]
}
```

Apps Script processes the array inside a single lock, appends rows or updates cells, and returns:
```json
{
  "success": true,
  "processedCount": 4,
  "serverTime": 1732525405000
}
```

---

### 3.2 Complete `code.gs` Source Code (v2.3)

```javascript
/**
 * Ayah's Dry Clean and Laundry Shop — Google Apps Script Backend (code.gs)
 * Version: 2.3 (Batch Sync & Offline Resilience)
 */

const TIMEZONE = "Asia/Manila";

function doGet(e) { return handleRequest(e); }
function doPost(e) { return handleRequest(e); }

function handleRequest(e) {
  const lock = LockService.getScriptLock();
  lock.tryLock(30000);

  try {
    const params = (e && e.parameter) || {};
    let postData = {};

    if (e && e.postData && e.postData.contents) {
      try { postData = JSON.parse(e.postData.contents); } catch (err) { postData = {}; }
    }

    const action = params.action || postData.action;
    let responseData = { success: false, error: "Invalid action" };

    switch (action) {
      case "ping":
        responseData = { success: true, message: "Ayah Laundry API is online", time: new Date() };
        break;

      case "getSettings":
        responseData = { success: true, settings: getSettings() };
        break;

      case "updateSettings":
        responseData = { success: true, settings: updateSettings(postData.settings || {}) };
        break;

      case "getTransactions":
        const year = params.year || postData.year || new Date().getFullYear();
        const includeDeleted = params.includeDeleted === "true" || postData.includeDeleted === true;
        responseData = { success: true, transactions: getTransactions(year, includeDeleted) };
        break;

      case "addTransaction":
        responseData = { success: true, transaction: addTransaction(postData.transaction || {}) };
        break;

      case "updateTransaction":
        responseData = { success: true, updated: updateTransaction(postData.code, postData.updates || {}) };
        break;

      case "deleteTransaction":
        responseData = { success: true, deleted: deleteTransaction(postData.code, postData.reason || "Staff deleted") };
        break;

      case "purgeTransaction":
        responseData = { success: true, purged: purgeTransaction(postData.code, postData.year) };
        break;

      case "clearTestData":
        responseData = { success: true, cleared: clearTestData(postData.year || new Date().getFullYear()) };
        break;

      case "getCashflow":
        responseData = { success: true, cashflow: getCashflow(params.limit || 100) };
        break;

      case "addCashflow":
        responseData = { success: true, entry: addCashflow(postData.entry || {}) };
        break;

      case "batchSync":
        // Process bulk offline changes in a single request
        responseData = { success: true, result: processBatchSync(postData.operations || []) };
        break;

      case "getRecap":
        const recapYear = params.year || postData.year || new Date().getFullYear();
        responseData = { success: true, recap: calculateRecap(recapYear) };
        break;

      default:
        responseData = { success: false, error: "Action not recognized: " + action };
    }

    return ContentService
      .createTextOutput(JSON.stringify(responseData))
      .setMimeType(ContentService.MimeType.JSON);

  } catch (error) {
    return ContentService
      .createTextOutput(JSON.stringify({ success: false, error: error.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

// -----------------------------------------------------------------------------
// Batch Sync Processor
// -----------------------------------------------------------------------------

function processBatchSync(operations) {
  let count = 0;
  for (let i = 0; i < operations.length; i++) {
    const op = operations[i];
    const type = op.type;
    const payload = op.payload || {};

    try {
      if (type === "addTransaction") {
        addTransaction(payload.transaction || payload);
        count++;
      } else if (type === "updateTransaction") {
        updateTransaction(payload.code, payload.updates || {});
        count++;
      } else if (type === "deleteTransaction") {
        deleteTransaction(payload.code, payload.reason || "Staff deleted");
        count++;
      } else if (type === "addCashflow") {
        addCashflow(payload.entry || payload);
        count++;
      }
    } catch (err) {
      console.warn("Error processing batch op:", err);
    }
  }
  return { processed: count, total: operations.length };
}

// -----------------------------------------------------------------------------
// Sheet Provisioning & Settings
// -----------------------------------------------------------------------------

function getOrCreateYearSheet(year) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetName = String(year);
  let sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    const headers = [
      "Code", "Timestamp", "Date", "Time", "Customer Name", "Phone",
      "Service", "Weight (kg)", "Rate (PHP)", "Price (PHP)",
      "Payment Status", "Paid At", "Order Status", "Record Status",
      "Delete Reason", "Deleted At", "Notes"
    ];

    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length)
      .setBackground("#1F6F78")
      .setFontColor("#FFFFFF")
      .setFontWeight("bold");

    sheet.setFrozenRows(1);
    for (let i = 1; i <= headers.length; i++) {
      sheet.setColumnWidth(i, 130);
    }
  }

  return sheet;
}

function getSettingsSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("Settings");

  if (!sheet) {
    sheet = ss.insertSheet("Settings");
    sheet.getRange(1, 1, 1, 2).setValues([["Key", "Value"]]);
    sheet.getRange(1, 1, 1, 2).setBackground("#1F6F78").setFontColor("#FFFFFF").setFontWeight("bold");

    const defaultSettings = [
      ["rateRegular", 20],
      ["rateExpress", 35],
      ["minWeight", 5],
      ["counter", 0],
      ["counterYear", new Date().getFullYear()],
      ["businessName", "Ayah's Dry Clean and Laundry Shop"],
      ["businessAddress", "Your Address Here"],
      ["businessTIN", "000-000-000-000"],
      ["businessPhone", "0900 000 0000"],
      ["gcashName", ""],
      ["gcashNumber", ""],
      ["mayaName", ""],
      ["mayaNumber", ""],
      ["printMode", "a4"]
    ];

    sheet.getRange(2, 1, defaultSettings.length, 2).setValues(defaultSettings);
  }

  return sheet;
}

function getOrCreateCashflowSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  // Support either 'Money In-Out' or legacy 'Cashflow'
  let sheet = ss.getSheetByName("Money In-Out") || ss.getSheetByName("Cashflow");

  if (!sheet) {
    sheet = ss.insertSheet("Money In-Out");
    const headers = ["EntryID", "Timestamp", "Date", "Time", "Type", "Amount (PHP)", "Category", "Notes"];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.getRange(1, 1, 1, headers.length).setBackground("#164F56").setFontColor("#FFFFFF").setFontWeight("bold");
    sheet.setFrozenRows(1);
    for (let i = 1; i <= headers.length; i++) {
      sheet.setColumnWidth(i, 140);
    }
  }

  return sheet;
}

function getSettings() {
  const sheet = getSettingsSheet();
  const data = sheet.getDataRange().getValues();
  const settings = {};

  for (let i = 1; i < data.length; i++) {
    const key = String(data[i][0]).trim();
    let val = data[i][1];
    if (key === "counter" || key === "counterYear" || key === "rateRegular" || key === "rateExpress" || key === "minWeight") {
      val = Number(val) || 0;
    }
    settings[key] = val;
  }

  return settings;
}

function updateSettings(newSettings) {
  const sheet = getSettingsSheet();
  const data = sheet.getDataRange().getValues();
  const keys = Object.keys(newSettings);

  for (let k = 0; k < keys.length; k++) {
    const key = keys[k];
    const val = newSettings[key];
    let found = false;

    for (let i = 1; i < data.length; i++) {
      if (String(data[i][0]).trim() === key) {
        sheet.getRange(i + 1, 2).setValue(val);
        found = true;
        break;
      }
    }

    if (!found) {
      sheet.appendRow([key, val]);
    }
  }

  return getSettings();
}

// -----------------------------------------------------------------------------
// Transaction Functions
// -----------------------------------------------------------------------------

function generateYearCode(year, counter) {
  const yy = String(year).slice(-2);
  const safeCounter = Math.max(1, parseInt(counter, 10) || 1);
  const block = Math.floor((safeCounter - 1) / 999) + 1;
  const number = ((safeCounter - 1) % 999) + 1;

  let s = '';
  let n = block;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }

  return yy + '-' + s + number;
}

function addTransaction(tx) {
  const settings = getSettings();
  const now = tx.createdAt ? new Date(tx.createdAt) : new Date();
  const currentYear = now.getFullYear();

  let nextCounter = Number(settings.counter) || 0;
  if (Number(settings.counterYear) !== currentYear) {
    nextCounter = 0;
  }
  nextCounter += 1;

  const code = tx.code || generateYearCode(currentYear, nextCounter);
  const sheet = getOrCreateYearSheet(currentYear);

  const dateStr = Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd");
  const timeStr = Utilities.formatDate(now, TIMEZONE, "HH:mm:ss");

  const isPaid = Boolean(tx.paid);
  const paidAtStr = isPaid
    ? (tx.paidAt ? Utilities.formatDate(new Date(tx.paidAt), TIMEZONE, "yyyy-MM-dd HH:mm:ss") : (dateStr + " " + timeStr))
    : "";

  const row = [
    code,
    now.getTime(),
    dateStr,
    timeStr,
    tx.name || "",
    tx.phone || "",
    tx.type === "express" ? "Express" : "Regular",
    Number(tx.weight) || 0,
    tx.type === "express" ? (settings.rateExpress || 35) : (settings.rateRegular || 20),
    Math.round(Number(tx.price)) || 0,
    isPaid ? "PAID" : "UNPAID",
    paidAtStr,
    tx.status || "Received",
    tx.recordStatus || "ACTIVE",
    tx.deleteReason || "",
    tx.deletedAt ? Utilities.formatDate(new Date(tx.deletedAt), TIMEZONE, "yyyy-MM-dd HH:mm:ss") : "",
    tx.notes || ""
  ];

  sheet.appendRow(row);
  updateSettings({ counter: nextCounter, counterYear: currentYear });

  return {
    code: code,
    createdAt: now.getTime(),
    date: dateStr,
    time: timeStr,
    name: tx.name,
    phone: tx.phone,
    type: tx.type,
    weight: tx.weight,
    price: tx.price,
    paid: isPaid,
    paidAt: isPaid ? (tx.paidAt || now.getTime()) : null,
    status: tx.status || "Received",
    recordStatus: tx.recordStatus || "ACTIVE"
  };
}

function getTransactions(year, includeDeleted) {
  const sheet = getOrCreateYearSheet(year);
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];

  const results = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const recordStatus = String(row[13] || "ACTIVE").toUpperCase();

    if (!includeDeleted && recordStatus === "DELETED") continue;

    results.push({
      rowIndex: i + 1,
      code: String(row[0]),
      createdAt: Number(row[1]) || new Date(row[2] + " " + row[3]).getTime(),
      date: String(row[2]),
      time: String(row[3]),
      name: String(row[4]),
      phone: String(row[5]),
      type: String(row[6]).toLowerCase() === "express" ? "express" : "regular",
      weight: Number(row[7]),
      rate: Number(row[8]),
      price: Number(row[9]),
      paid: String(row[10]).toUpperCase() === "PAID",
      paidAt: row[11] ? new Date(row[11]).getTime() : null,
      status: String(row[12] || "Received"),
      recordStatus: recordStatus,
      deleteReason: String(row[14] || ""),
      deletedAt: row[15] ? new Date(row[15]).getTime() : null,
      notes: String(row[16] || "")
    });
  }

  return results.reverse();
}

function updateTransaction(identifier, updates) {
  const now = new Date();
  const year = now.getFullYear();
  const sheet = getOrCreateYearSheet(year);
  const data = sheet.getDataRange().getValues();

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(identifier)) {
      const rowIndex = i + 1;

      if (updates.status !== undefined) {
        sheet.getRange(rowIndex, 13).setValue(updates.status);
      }
      if (updates.paid !== undefined) {
        const isPaid = Boolean(updates.paid);
        sheet.getRange(rowIndex, 11).setValue(isPaid ? "PAID" : "UNPAID");
        const paidStr = isPaid ? Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd HH:mm:ss") : "";
        sheet.getRange(rowIndex, 12).setValue(paidStr);
      }
      if (updates.notes !== undefined) {
        sheet.getRange(rowIndex, 17).setValue(updates.notes);
      }

      return true;
    }
  }

  return false;
}

function deleteTransaction(identifier, reason) {
  const now = new Date();
  const year = now.getFullYear();
  const sheet = getOrCreateYearSheet(year);
  const data = sheet.getDataRange().getValues();

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(identifier)) {
      const rowIndex = i + 1;
      sheet.getRange(rowIndex, 14).setValue("DELETED");
      sheet.getRange(rowIndex, 15).setValue(reason || "Staff deleted");
      sheet.getRange(rowIndex, 16).setValue(Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd HH:mm:ss"));
      return true;
    }
  }

  return false;
}

function purgeTransaction(code, year) {
  const targetYear = year || new Date().getFullYear();
  const sheet = getOrCreateYearSheet(targetYear);
  const data = sheet.getDataRange().getValues();

  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]) === String(code)) {
      sheet.deleteRow(i + 1);
      return true;
    }
  }

  return false;
}

function clearTestData(year) {
  const sheet = getOrCreateYearSheet(year);
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.deleteRows(2, lastRow - 1);
  }
  updateSettings({ counter: 0, counterYear: year });
  return true;
}

// -----------------------------------------------------------------------------
// Cashflow Functions
// -----------------------------------------------------------------------------

function addCashflow(entry) {
  const sheet = getOrCreateCashflowSheet();
  const now = entry.createdAt ? new Date(entry.createdAt) : new Date();
  const dateStr = Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd");
  const timeStr = Utilities.formatDate(now, TIMEZONE, "HH:mm:ss");
  const entryId = entry.entryId || ("CF-" + now.getTime().toString(36).toUpperCase());

  const row = [
    entryId,
    now.getTime(),
    dateStr,
    timeStr,
    (entry.type || "OUT").toUpperCase(),
    Number(entry.amount) || 0,
    entry.category || "General",
    entry.notes || ""
  ];

  sheet.appendRow(row);

  return {
    entryId,
    createdAt: now.getTime(),
    date: dateStr,
    time: timeStr,
    type: (entry.type || "OUT").toUpperCase(),
    amount: Number(entry.amount) || 0,
    category: entry.category || "General",
    notes: entry.notes || ""
  };
}

function getCashflow(limit) {
  const sheet = getOrCreateCashflowSheet();
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) return [];

  const results = [];
  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    results.push({
      entryId: String(row[0]),
      createdAt: Number(row[1]),
      date: String(row[2]),
      time: String(row[3]),
      type: String(row[4]).toUpperCase(),
      amount: Number(row[5]) || 0,
      category: String(row[6]),
      notes: String(row[7])
    });
  }

  return results.reverse().slice(0, Number(limit) || 100);
}

// -----------------------------------------------------------------------------
// Recap Engine: Daily, Weekly, Monthly, and Annual Totals
// -----------------------------------------------------------------------------

function calculateRecap(year) {
  const sheet = getOrCreateYearSheet(year);
  const data = sheet.getDataRange().getValues();
  if (data.length <= 1) {
    return {
      daily: {},
      weekly: {},
      monthly: {},
      annual: { totalOrders: 0, totalWeight: 0, grossSales: 0, collected: 0, unpaid: 0, deleted: 0 }
    };
  }

  const annual = { totalOrders: 0, totalWeight: 0, grossSales: 0, collected: 0, unpaid: 0, deleted: 0 };
  const daily = {};
  const monthly = {};

  for (let i = 1; i < data.length; i++) {
    const row = data[i];
    const dateStr = String(row[2]);
    const monthStr = dateStr.substring(0, 7);
    const weight = Number(row[7]) || 0;
    const price = Number(row[9]) || 0;
    const isPaid = String(row[10]).toUpperCase() === "PAID";
    const isDeleted = String(row[13]).toUpperCase() === "DELETED";

    if (isDeleted) {
      annual.deleted++;
      continue;
    }

    annual.totalOrders++;
    annual.totalWeight += weight;
    annual.grossSales += price;
    if (isPaid) annual.collected += price;
    else annual.unpaid += price;

    if (!daily[dateStr]) daily[dateStr] = { orders: 0, weight: 0, sales: 0, collected: 0, unpaid: 0 };
    daily[dateStr].orders++;
    daily[dateStr].weight += weight;
    daily[dateStr].sales += price;
    if (isPaid) daily[dateStr].collected += price;
    else daily[dateStr].unpaid += price;

    if (!monthly[monthStr]) monthly[monthStr] = { orders: 0, weight: 0, sales: 0, collected: 0, unpaid: 0 };
    monthly[monthStr].orders++;
    monthly[monthStr].weight += weight;
    monthly[monthStr].sales += price;
    if (isPaid) monthly[monthStr].collected += price;
    else monthly[monthStr].unpaid += price;
  }

  return { daily, monthly, annual };
}
```

---

## 4. Frontend Offline Engine & Outbox Sync Pattern

### 4.1 Sync Outbox Mechanism (`js/sync.js` / `js/db.js`)
Whenever an action occurs:
1. It is applied **immediately to local storage** (`ayah-laundry:transactions` or `ayah-laundry:cashflow`) so the UI updates instantly with zero latency.
2. The mutation is pushed to the persistent **Outbox Queue** (`ayah-laundry:sync_queue`):
   ```javascript
   {
     id: "mut_" + Date.now() + "_" + Math.random().toString(36).substr(2, 5),
     type: "addTransaction" | "updateTransaction" | "deleteTransaction" | "addCashflow",
     payload: { ... },
     createdAt: Date.now()
   }
   ```
3. If `navigator.onLine` is true and a Google Sheets URL is configured, a background sync is scheduled immediately.
4. If offline, the queue remains safely stored in `localStorage` until internet connectivity is restored.

### 4.2 Auto-Sync Triggers
- **Network Event**: `window.addEventListener('online', () => triggerSync())`
- **Visibility Event**: `document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') triggerSync(); })`
- **Periodic Timer**: Checks every 60 seconds if `syncQueue.length > 0` and `navigator.onLine`.

### 4.3 Header Sync Status Pill
Positioned in the header next to the Settings (⚙️) button:

```html
<div class="sync-status-pill" id="syncStatusPill">
  <span class="sync-dot"></span>
  <span class="sync-text" id="syncStatusText">Synced</span>
  <button class="sync-now-btn" id="btnSyncNow" style="display:none;">Sync Now</button>
</div>
```

**States:**
- **Synced** (`.is-synced`): Subtle green dot, text: `☁️ Synced`.
- **Pending Sync** (`.is-pending`): Yellow dot, text: `🟡 3 Unsynced`, displays `[Sync Now]` button. Clicking triggers immediate sync.
- **Offline** (`.is-offline`): Red dot, text: `🔴 Offline (3 saved)`.
- **Syncing** (`.is-syncing`): Blue spinning indicator, text: `🔄 Syncing...`.

---

## 5. PWA (Progressive Web App) Implementation

### 5.1 Web App Manifest (`manifest.json`)
```json
{
  "name": "Ayah's Dry Clean & Laundry",
  "short_name": "Ayah Laundry",
  "start_url": "./index.html",
  "display": "standalone",
  "background_color": "#F4F6F8",
  "theme_color": "#1F6F78",
  "icons": [
    {
      "src": "assets/favicon.svg",
      "sizes": "any",
      "type": "image/svg+xml",
      "purpose": "any maskable"
    }
  ]
}
```

### 5.2 Service Worker (`sw.js`)
- Caches all application core assets on install:
  - `index.html`
  - `css/*.css`
  - `js/*.js` (and submodules)
  - `assets/*`
  - Google Fonts CSS
- Strategy: **Stale-While-Revalidate** for app files, **Network-Only with fallback** for API fetch calls to Google Sheets.
- Allows staff to open and operate the app on a tablet with zero internet connection or during mobile network outages.

---

## 6. Implementation Checklist for v3.0 (Awaiting User "Implement" Signal)

When user issues the signal **"implement"**:
1. Update `code.gs` to provision a hidden `_Auth` sheet (`sheet.hideSheet()`) storing SHA-256 hashes for `employeeHash` and `ownerHash`, plus `verifyPassword`, `updatePasswords`, and `getAuthHashes` endpoints (and `batchSync` support).
2. Create `js/auth.js` for client-side SHA-256 hashing, offline hash caching (`ayah-laundry:auth_cache`), role login, password updates, and locking back to Customer Mode.
3. Update `js/state.js` and `js/app.js` to default to `currentRole: 'customer'` and apply role-based UI visibility.
4. Update `js/ui/header.js` with the Role Badge (`👤 Customer` / `👷 Worker` / `👑 Owner`), Role Switch / Password Modal, and 1-tap Lock button.
5. Update `js/ui/form.js` to show a friendly Customer Order Confirmation modal (Receipt Code + Total to Pay + GCash/Maya info) when submitting in Customer Mode.
6. Update `js/ui/settings.js` so **Worker Mode** only shows the Petty Cash / Money In-Out Logger, while **Owner Mode** shows Daily Shift Totals, BIR Records, Pricing, Business Details, Cloud Sync, Maintenance, and **🔐 Security & Passwords** (to change Employee & Owner passwords).
7. Update `css/layout.css`, `css/components.css`, and `sw.js` (add `./js/auth.js`, bump cache).
8. Run `node --check` on all `.js` files and `code.gs`, and commit all changes to Git.
