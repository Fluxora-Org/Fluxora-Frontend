/**
 * Formula-injection-safe CSV escaping and Blob download utilities.
 *
 * Extracted from reportExporter so both client-side treasury reports and
 * streaming operator exports share a single, well-tested CSV sanitizer.
 */

const FORMULA_LEADING_PATTERN = /^(?:[=+\-@\t\r]|[ \t\r\n]+[=+\-@])/;
const CSV_NEEDS_QUOTING_PATTERN = /[",\n\r]/;

/**
 * Escapes a single CSV cell per RFC 4180 while neutralizing spreadsheet
 * formula injection (`=`, `+`, `-`, `@`, leading tab/CR, or whitespace-padded
 * formula triggers).
 */
export function escapeCsvCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  const safeValue = FORMULA_LEADING_PATTERN.test(text) ? `'${text}` : text;
  if (CSV_NEEDS_QUOTING_PATTERN.test(safeValue)) {
    return `"${safeValue.replace(/"/g, '""')}"`;
  }
  return safeValue;
}

/** Formats an array of cell values as a single formula-safe CSV row. */
export function formatCsvRow(cells: readonly unknown[]): string {
  return cells.map(escapeCsvCell).join(",");
}

/** Triggers a browser download for a Blob and schedules URL revocation. */
export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
