// CSV for accounting exports: UTF-8 with BOM (so spreadsheet apps read Hindi / Marathi text), CRLF rows,
// RFC 4180 quoting, and protection against spreadsheet formula injection in text cells.
const NUMBER = /^-?\d+(\.\d+)?$/;

export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s = String(value);
  // A text cell starting with = + - @ (or a tab / carriage return) could run as a formula when opened.
  if (!NUMBER.test(s) && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: unknown[][]): string {
  return `﻿${[header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}
