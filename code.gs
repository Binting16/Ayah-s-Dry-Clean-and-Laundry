/**
 * Ayah's Dry Clean and Laundry Shop — Google Apps Script Backend (code.gs)
 * Version: 3.0 (Role-Based Hidden Auth + Yearly Column-Per-Day Color-Coded Cashflow)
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
        responseData = { success: true, cashflow: getCashflow(params.limit || postData.limit || 100, params.year || postData.year) };
        break;

      case "addCashflow":
        responseData = { success: true, entry: addCashflow(postData.entry || {}) };
        break;

      case "getAuthHashes":
        responseData = { success: true, hashes: getAuthHashes() };
        break;

      case "verifyPassword":
        responseData = { success: true, valid: verifyPassword(postData.role, postData.passwordHash) };
        break;

      case "updatePasswords":
        responseData = updatePasswords(postData.ownerCurrentHash, postData.newEmployeeHash, postData.newOwnerHash);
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
      } else if (type === "purgeTransaction") {
        purgeTransaction(payload.code, payload.year);
        count++;
      } else if (type === "clearTestData") {
        clearTestData(payload.year);
        count++;
      } else if (type === "addCashflow") {
        addCashflow(payload.entry || payload);
        count++;
      } else if (type === "updatePasswords") {
        updatePasswords(payload.ownerCurrentHash, payload.newEmployeeHash, payload.newOwnerHash);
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

function getOrCreateCashflowSheet(year) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const targetYear = year || new Date().getFullYear();
  const sheetName = "Money In-Out " + targetYear;
  let sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.setFrozenRows(1);
  }

  return sheet;
}

// -----------------------------------------------------------------------------
// Hidden Auth Sheet (_Auth) & Password Verification
// -----------------------------------------------------------------------------

function sha256Hex(str) {
  const rawHash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(str || ""), Utilities.Charset.UTF_8);
  return rawHash.map(function(b) {
    const v = (b < 0 ? b + 256 : b).toString(16);
    return v.length === 1 ? "0" + v : v;
  }).join("");
}

function getOrCreateAuthSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName("_Auth");

  if (!sheet) {
    sheet = ss.insertSheet("_Auth");
    sheet.getRange(1, 1, 1, 2).setValues([["Key", "Hash"]]);
    sheet.getRange(2, 1, 2, 2).setValues([
      ["employeeHash", sha256Hex("1234")],
      ["ownerHash", sha256Hex("admin123")]
    ]);
  }

  if (!sheet.isSheetHidden()) {
    sheet.hideSheet();
  }

  return sheet;
}

function getAuthHashes() {
  const sheet = getOrCreateAuthSheet();
  const data = sheet.getDataRange().getValues();
  const hashes = {
    employeeHash: sha256Hex("1234"),
    ownerHash: sha256Hex("admin123")
  };

  for (let i = 1; i < data.length; i++) {
    const key = String(data[i][0] || "").trim();
    const val = String(data[i][1] || "").trim();
    if (key === "employeeHash" && val) hashes.employeeHash = val;
    if (key === "ownerHash" && val) hashes.ownerHash = val;
  }

  return hashes;
}

function verifyPassword(role, passwordHash) {
  const hashes = getAuthHashes();
  if (role === "owner") {
    return passwordHash === hashes.ownerHash;
  }
  if (role === "worker") {
    return passwordHash === hashes.employeeHash || passwordHash === hashes.ownerHash;
  }
  return false;
}

function updatePasswords(ownerCurrentHash, newEmployeeHash, newOwnerHash) {
  const hashes = getAuthHashes();
  if (ownerCurrentHash !== hashes.ownerHash) {
    return { success: false, error: "Current owner password is incorrect." };
  }

  const sheet = getOrCreateAuthSheet();
  const data = sheet.getDataRange().getValues();

  const updates = {};
  if (newEmployeeHash) updates.employeeHash = String(newEmployeeHash).trim();
  if (newOwnerHash) updates.ownerHash = String(newOwnerHash).trim();

  const keys = Object.keys(updates);
  for (let k = 0; k < keys.length; k++) {
    const key = keys[k];
    const val = updates[key];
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

  return { success: true, hashes: getAuthHashes() };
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

function getCounterFromCode(code) {
  if (!code || typeof code !== "string") return 0;
  const parts = code.split("-");
  if (parts.length < 2) return 0;
  const match = parts[1].match(/^([A-Z]+)(\d+)$/);
  if (!match) return 0;
  const letters = match[1];
  const num = parseInt(match[2], 10) || 0;
  let block = 0;
  for (let i = 0; i < letters.length; i++) {
    block = block * 26 + (letters.charCodeAt(i) - 64);
  }
  return (block - 1) * 999 + num;
}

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

  // Use code generated while offline if provided, otherwise generate fresh
  const code = tx.code || generateYearCode(currentYear, nextCounter);
  const sheet = getOrCreateYearSheet(currentYear);

  const dateStr = tx.date || Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd");
  const timeStr = tx.time || Utilities.formatDate(now, TIMEZONE, "HH:mm:ss");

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
  const codeCounter = getCounterFromCode(code);
  updateSettings({ counter: Math.max(nextCounter, codeCounter), counterYear: currentYear });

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
// Cashflow Functions (Yearly Sheet, One Column Per Day, Color-Coded)
// -----------------------------------------------------------------------------

function formatSheetDateHeader(val) {
  if (!val) return "";
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, "yyyy-MM-dd");
  }
  return String(val).trim();
}

function addCashflow(entry) {
  const now = entry.createdAt ? new Date(entry.createdAt) : new Date();
  const dateStr = entry.date || Utilities.formatDate(now, TIMEZONE, "yyyy-MM-dd");
  const timeStr = entry.time || Utilities.formatDate(now, TIMEZONE, "HH:mm:ss");
  const entryId = entry.entryId || ("CF-" + now.getTime().toString(36).toUpperCase());
  const yr = Number(dateStr.substring(0, 4)) || now.getFullYear();

  const sheet = getOrCreateCashflowSheet(yr);
  const lastCol = sheet.getLastColumn();
  let colIndex = -1;

  if (lastCol >= 1) {
    const headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
    for (let c = 0; c < headerRow.length; c++) {
      if (formatSheetDateHeader(headerRow[c]) === dateStr) {
        colIndex = c + 1;
        break;
      }
    }
  }

  if (colIndex === -1) {
    colIndex = lastCol + 1;
    const headerCell = sheet.getRange(1, colIndex);
    headerCell.setNumberFormat("@");
    headerCell.setValue(dateStr);
    headerCell.setBackground("#164F56").setFontColor("#FFFFFF").setFontWeight("bold").setHorizontalAlignment("center");
    sheet.setColumnWidth(colIndex, 240);
  }

  // Scan existing rows in this day's column
  const lastRow = sheet.getLastRow();
  let insertRow = 2;
  let runningTotal = 0;

  if (lastRow >= 2) {
    const colVals = sheet.getRange(2, colIndex, lastRow - 1, 1).getValues();
    for (let r = 0; r < colVals.length; r++) {
      const txt = String(colVals[r][0] || "").trim();
      if (!txt || txt.indexOf("Total:") === 0) {
        break;
      }
      const m = txt.match(/^([+-]?\d+(?:\.\d+)?)/);
      if (m) {
        runningTotal += Number(m[1]) || 0;
      }
      insertRow = 2 + r + 1;
    }
  }

  const rawType = (entry.type || "OUT").toUpperCase();
  const isOut = rawType === "OUT";
  const amount = Math.round((Number(entry.amount) || 0) * 100) / 100;
  const signedAmount = isOut ? -amount : amount;
  const sign = isOut ? "-" : "+";
  const label = rawType === "BUDGET" ? "Initial Budget" : (entry.category || "General");
  const notePart = entry.notes ? (label + " - " + entry.notes) : label;
  const cellText = sign + amount + " (" + notePart + ")";

  const entryCell = sheet.getRange(insertRow, colIndex);
  entryCell.setValue(cellText);
  entryCell.setFontWeight("bold");
  if (rawType === "OUT") {
    entryCell.setBackground("#FEE2E2").setFontColor("#991B1B");
  } else if (rawType === "BUDGET") {
    entryCell.setBackground("#DBEAFE").setFontColor("#1E40AF");
  } else {
    entryCell.setBackground("#DCFCE7").setFontColor("#166534");
  }

  runningTotal = Math.round((runningTotal + signedAmount) * 100) / 100;
  const totalCell = sheet.getRange(insertRow + 1, colIndex);
  totalCell.setValue("Total: " + (runningTotal >= 0 ? "+" : "") + runningTotal);
  totalCell.setFontWeight("bold");
  if (runningTotal < 0) {
    totalCell.setBackground("#FEE2E2").setFontColor("#991B1B");
  } else {
    totalCell.setBackground("#E6F4F1").setFontColor("#164F56");
  }

  return {
    entryId,
    createdAt: now.getTime(),
    date: dateStr,
    time: timeStr,
    type: rawType,
    amount: amount,
    category: label,
    notes: entry.notes || ""
  };
}

function getCashflow(limit, year) {
  const targetYear = year || new Date().getFullYear();
  const sheet = getOrCreateCashflowSheet(targetYear);
  const lastRow = sheet.getLastRow();
  const lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol < 1) return [];

  const data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  const results = [];

  for (let c = lastCol - 1; c >= 0; c--) {
    const dateStr = formatSheetDateHeader(data[0][c]);
    if (!dateStr) continue;

    for (let r = lastRow - 1; r >= 1; r--) {
      const txt = String(data[r][c] || "").trim();
      if (!txt || txt.indexOf("Total:") === 0) continue;

      const m = txt.match(/^([+-]?\d+(?:\.\d+)?)\s*\((.*)\)$/);
      if (!m) continue;

      const signed = Number(m[1]) || 0;
      const inside = m[2] || "";
      const sepIdx = inside.indexOf(" - ");
      const category = sepIdx !== -1 ? inside.substring(0, sepIdx).trim() : inside.trim();
      const notes = sepIdx !== -1 ? inside.substring(sepIdx + 3).trim() : "";

      let type = signed < 0 ? "OUT" : "IN";
      if (category === "Initial Budget") type = "BUDGET";

      results.push({
        entryId: "CF-" + dateStr + "-" + r + "-" + c,
        createdAt: new Date(dateStr + "T12:00:00+08:00").getTime(),
        date: dateStr,
        time: "",
        type: type,
        amount: Math.abs(signed),
        category: category || "General",
        notes: notes
      });
    }
  }

  return results.slice(0, Number(limit) || 100);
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
