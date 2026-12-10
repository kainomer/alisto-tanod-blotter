// CSV builder for report exports. Escapes quotes, commas and new lines, and
// neutralises values that start with = + - @ so spreadsheet apps do not run
// them as formulas (CSV injection).

export function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
  return text;
}

/**
 * @param {object[]} rows
 * @param {{key: string, header: string}[]} columns
 */
export function toCsv(rows, columns) {
  const header = columns.map((c) => csvCell(c.header)).join(',');
  const lines = rows.map((row) => columns.map((c) => csvCell(row[c.key])).join(','));
  return [header, ...lines].join('\r\n') + '\r\n';
}
