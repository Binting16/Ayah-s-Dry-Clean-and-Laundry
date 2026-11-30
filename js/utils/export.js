import { formatISO, formatTime } from './dates.js';

/**
 * Escapes CSV field value according to RFC 4180
 * @param {*} val
 * @returns {string}
 */
function escapeCSVField(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Triggers a browser CSV file download with UTF-8 BOM for Excel compatibility
 * @param {Array<string>} headers
 * @param {Array<Array<*>>} rows
 * @param {string} filename
 */
function downloadCSV(headers, rows, filename) {
  const csvContent = [
    headers.map(escapeCSVField).join(','),
    ...rows.map(row => row.map(escapeCSVField).join(','))
  ].join('\r\n');

  // Prefix with UTF-8 BOM so Excel opens with proper character encoding
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');

  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Exports customer laundry sales transactions to a BIR-auditable CSV file.
 * Strictly excludes petty cash / money in-out entries.
 * @param {Array<Object>} transactions
 * @param {string} [filename]
 */
export function exportToCSV(transactions = [], filename) {
  const headers = [
    'Code',
    'Date',
    'Time',
    'Customer Name',
    'Phone',
    'Service Type',
    'Weight (kg)',
    'Price (PHP)',
    'Payment Status',
    'Date Paid',
    'Order Status',
    'Record Status',
    'Delete / Void Reason',
    'Delete / Void Date',
    'Notes'
  ];

  // Strictly include only customer drop-off sales transactions (never cashflow entries)
  const salesOnly = transactions.filter(t => t && t.code && !t.entryId);

  const rows = salesOnly.map(t => {
    const isDeleted = String(t.recordStatus).toUpperCase() === 'DELETED' || Boolean(t.voided);
    const isPaid = Boolean(t.paid);
    const reason = t.deleteReason || t.voidReason || '';
    const delTimestamp = t.deletedAt || t.voidedAt || null;

    return [
      t.code || '',
      t.date || formatISO(t.createdAt),
      t.time || formatTime(t.createdAt),
      t.name || '',
      t.phone || '',
      t.type === 'express' ? 'Express' : 'Regular',
      t.weight !== undefined ? t.weight : '',
      t.price !== undefined ? Math.round(Number(t.price)) : 0,
      isPaid ? 'PAID' : 'UNPAID',
      isPaid && t.paidAt ? (formatISO(t.paidAt) + ' ' + formatTime(t.paidAt)).trim() : '',
      t.status || '',
      isDeleted ? 'DELETED' : 'ACTIVE',
      isDeleted ? reason : '',
      isDeleted && delTimestamp ? (formatISO(delTimestamp) + ' ' + formatTime(delTimestamp)).trim() : '',
      t.notes || ''
    ];
  });

  const yr = new Date().getFullYear();
  const defaultFilename = `ayah-laundry-BIR-sales-${yr}.csv`;
  downloadCSV(headers, rows, filename || defaultFilename);
}

/**
 * Exports Money In / Money Out (petty cash, deliveries, expenses) to a separate CSV file.
 * Completely independent from BIR sales exports.
 * @param {Array<Object>} cashflows
 * @param {string} [filename]
 */
export function exportCashflowToCSV(cashflows = [], filename) {
  const headers = [
    'Entry ID',
    'Date',
    'Time',
    'Type',
    'Amount (PHP)',
    'Category',
    'Notes'
  ];

  const rows = cashflows.map(c => [
    c.entryId || '',
    c.date || formatISO(c.createdAt),
    c.time || formatTime(c.createdAt),
    (c.type || 'OUT').toUpperCase(),
    Number(c.amount) || 0,
    c.category || 'General',
    c.notes || ''
  ]);

  const yr = new Date().getFullYear();
  const defaultFilename = `ayah-laundry-cashflow-${yr}.csv`;
  downloadCSV(headers, rows, filename || defaultFilename);
}
