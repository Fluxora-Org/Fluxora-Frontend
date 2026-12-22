/**
 * csvParser.ts — Pure CSV parsing and row validation logic.
 *
 * All functions are pure (no side effects, no React) so they are fully
 * unit-testable without a DOM or component tree.
 */

import { isValidStellarAddress } from '../../lib/stellar';
import {
  multiplyAmountStrings,
  compareAmountStrings,
  formatAmountString,
} from '../../lib/amountPrecision';
import type {
  CanonicalHeader,
  ColumnMapping,
  CsvRow,
  CsvParseError,
  ParseResult,
} from './types';
import { CANONICAL_HEADERS } from './types';
import { formatCsvParseError } from './csvParseErrors';

export const MAX_CSV_ROWS = 500;

/**
 * Max upload size checked in CsvDropZone before `file.text()` and in `prepareCsvParse`.
 * Sized generously for {@link MAX_CSV_ROWS} short rows (~20× a typical 500-row export).
 */
export const MAX_CSV_FILE_SIZE_BYTES = 1_048_576; // 1 MiB (1,048,576 bytes)
/** Human-readable label for {@link MAX_CSV_FILE_SIZE_BYTES} used in rejection copy. */
export const MAX_CSV_FILE_SIZE_LABEL = '1 MB';
/** Alias for {@link MAX_CSV_FILE_SIZE_BYTES}. */
export const MAX_CSV_BYTES = MAX_CSV_FILE_SIZE_BYTES;
export const MAX_DEPOSIT_AMOUNT = 10_000_000;

/**
 * Maximum number of columns in a single data row. This bounds the width of
 * the preview table and prevents parsing work from exploding on pathological
 * CSV files.
 */
export const MAX_CSV_COLUMNS = 20;

/**
 * Maximum length (in characters) of a single CSV cell. This bounds the size of
 * strings rendered in the preview and stops a single cell from dominating the
 * main thread when parsing.
 */
export const MAX_CSV_CELL_LENGTH = 1000;

/**
 * Aggregate ceiling on total cells in one import, derived from the two bounds
 * that are actually enforced before parsing begins: a file can never contain
 * more than {@link MAX_CSV_ROWS} rows of more than {@link MAX_CSV_COLUMNS}
 * cells, so the product bounds total parsing work. Exported for tests and UI
 * copy; there is no separate cell-count check.
 */
export const MAX_CSV_CELLS = MAX_CSV_ROWS * MAX_CSV_COLUMNS;

// ─── Internal helpers ────────────────────────────────────────────────────────

/**
 * Normalises a string for fuzzy header matching: lower-case, strip spaces,
 * underscores, dashes, parentheses content, and slash-terminated suffixes.
 */
function normalise(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\s_-]/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/\/.*/g, '');
}

/**
 * Fuzzy-matches a CSV header against the canonical set.
 * Returns the canonical key if found, or undefined.
 */
function fuzzyMatch(header: string): CanonicalHeader | undefined {
  const n = normalise(header);
  // Exact canonical name first
  const exact = CANONICAL_HEADERS.find((c) => c === n || normalise(c) === n);
  if (exact) return exact;

  // Common aliases
  const aliases: Record<string, CanonicalHeader> = {
    address: 'recipient',
    recipientaddress: 'recipient',
    wallet: 'recipient',
    deposit: 'deposit_amount',
    amount: 'deposit_amount',
    depositamount: 'deposit_amount',
    usdc: 'deposit_amount',
    depositusdc: 'deposit_amount',
    rate: 'accrual_rate_per_day',
    accrualrate: 'accrual_rate_per_day',
    rateperday: 'accrual_rate_per_day',
    dailyrate: 'accrual_rate_per_day',
    duration: 'duration_days',
    days: 'duration_days',
    durationdays: 'duration_days',
    length: 'duration_days',
  };
  return aliases[n];
}

class UnclosedCsvQuoteError extends Error {
  constructor(readonly column: number) {
    super('unclosed quote');
  }
}

/**
 * Splits a CSV record into cells, respecting double-quoted fields.
 * Handles escaped quotes ("") inside quoted fields.
 */
export function splitCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        // Escaped quote
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }

  if (inQuotes) {
    throw new UnclosedCsvQuoteError(cells.length + 1);
  }

  cells.push(current.trim());
  return cells;
}

/**
 * Strips a UTF-8 BOM character from the start of a string, if present.
 */
export function stripBom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

const CSV_NUMBER_PATTERN = /^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?$/;

/**
 * Parses a numeric CSV value by stripping thousands-separator commas first.
 * Returns NaN for empty, whitespace-only, or non-numeric input.
 *
 * Only accepts well-formed decimal numbers (optional thousands separators in
 * the right places). Trailing characters, multiple dots, and misplaced commas
 * are rejected so malformed CSV cells don't silently coerce to a number.
 */
export function parseCsvNumber(value: string): number {
  const trimmed = value.trim();
  if (trimmed === '') return NaN;
  // Accept plain decimals or properly grouped thousands with optional decimal.
  const strictNumberPattern = /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
  if (!strictNumberPattern.test(trimmed)) return NaN;
 * Parses a numeric CSV value, accepting only well-formed decimals with
 * optional correctly placed thousands-separator commas.
 * Returns NaN for empty, whitespace-only, malformed, or non-numeric input.
 */
export function parseCsvNumber(value: string): number {
  const trimmed = value.trim();
  if (!CSV_NUMBER_PATTERN.test(trimmed)) return NaN;
  return Number(trimmed.replace(/,/g, ''));
}

/**
 * Normalises line endings to `\n` so we can split on a single character.
 */
export function normaliseLineEndings(text: string): string {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/** Splits LF-normalized CSV text into records without decoding their fields. */
export function splitCsvRecords(text: string): string[] {
  const records: string[] = [];
  let start = 0;
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === '\n' && !inQuotes) {
      records.push(text.slice(start, i));
      start = i + 1;
    }
  }

  // Keep even an unterminated final record so the cell parser can locate the error.
  records.push(text.slice(start));
  return records;
}

// ─── Row validation ──────────────────────────────────────────────────────────

export interface ValidateRowResult {
  fieldErrors: Partial<Record<CanonicalHeader, string>>;
  isValid: boolean;
}

export function validateRow(row: Omit<CsvRow, 'id' | 'rowNumber' | 'status' | 'fieldErrors' | 'duplicateRows'>): ValidateRowResult {
  const errors: Partial<Record<CanonicalHeader, string>> = {};

  // recipient
  const recipient = row.recipient.trim();
  if (!recipient) {
    errors.recipient = 'Recipient is required';
  } else if (!isValidStellarAddress(recipient)) {
    errors.recipient = 'Invalid Stellar address';
  }

  // deposit_amount
  const deposit = parseCsvNumber(row.depositAmount);
  if (!row.depositAmount.trim() || isNaN(deposit) || deposit <= 0) {
    errors.deposit_amount = 'Deposit must be a positive number';
  } else if (deposit > MAX_DEPOSIT_AMOUNT) {
    errors.deposit_amount = `Deposit may not exceed ${MAX_DEPOSIT_AMOUNT.toLocaleString()} USDC`;
  } else {
    // Max 7 decimal places
    const parts = row.depositAmount.split('.');
    if (parts[1] && parts[1].length > 7) {
      errors.deposit_amount = 'Deposit may have at most 7 decimal places';
    }
  }

  // accrual_rate_per_day
  const rate = parseCsvNumber(row.accrualRatePerDay);
  if (!row.accrualRatePerDay.trim() || isNaN(rate) || rate <= 0) {
    errors.accrual_rate_per_day = 'Rate must be a positive number';
  } else if (rate > 100_000) {
    errors.accrual_rate_per_day = 'Rate must be between 0 and 100,000 USDC/day';
  }

  // duration_days
  const duration = parseCsvNumber(row.durationDays);
  if (!row.durationDays.trim() || isNaN(duration) || !Number.isInteger(duration) || duration < 1) {
    errors.duration_days = 'Duration must be 1–3,650 days';
  } else if (duration > 3_650) {
    errors.duration_days = 'Duration must be 1–3,650 days';
  }

  // Cross-field: deposit must be >= rate × duration.
  // Only run when all three individual fields individually pass validation so
  // the error message can safely reference the required amount. A deposit above
  // the requirement is allowed (the stream simply has a buffer).
  if (
    !errors.deposit_amount &&
    !errors.accrual_rate_per_day &&
    !errors.duration_days
  ) {
    const requiredDeposit = multiplyAmountStrings(
      row.accrualRatePerDay.replace(/,/g, ''),
      row.durationDays.replace(/,/g, ''),
      2,
    );
    const depositNorm = row.depositAmount.replace(/,/g, '');
    if (compareAmountStrings(depositNorm, requiredDeposit) < 0) {
      // Format with thousands separators for readability in the error message.
      const formatted = formatAmountString(requiredDeposit, 2);
      const [intPart, fracPart] = formatted.split('.');
      const intWithCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      const displayAmount = `${intWithCommas}.${fracPart}`;
      errors.deposit_amount =
        `Deposit must be at least ${displayAmount} USDC (rate × duration)`;
    }
  }

  return {
    fieldErrors: errors,
    isValid: Object.keys(errors).length === 0,
  };
}

/**
 * Marks rows whose recipient address appears in more than one active row.
 * Modifies the rows array in place (status and duplicateRows).
 *
 * Excludes skipped rows from duplicate grouping and dynamically resets
 * resolved duplicates back to 'valid' with duplicateRows cleared.
 */
export function markDuplicates(rows: CsvRow[]): void {
  // Reset previous duplicate markers for active rows before re-evaluation
  for (const row of rows) {
    if (row.status === 'duplicate-recipient') {
      row.status = 'valid';
      row.duplicateRows = undefined;
    } else if (row.status !== 'skipped') {
      row.duplicateRows = undefined;
    }
  }

  // Group active (non-skipped) rows with non-empty recipients by normalized address
  const recipientRows: Record<string, number[]> = {};

  for (const row of rows) {
    if (row.status === 'skipped') continue;
    const addr = row.recipient.trim().toLowerCase();
    if (!addr) continue;
    if (!recipientRows[addr]) recipientRows[addr] = [];
    recipientRows[addr].push(row.rowNumber);
  }

  for (const row of rows) {
    if (row.status === 'skipped') continue;
    const addr = row.recipient.trim().toLowerCase();
    if (!addr) continue;
    const group = recipientRows[addr];
    if (group && group.length > 1) {
      if (row.status === 'valid') {
        row.status = 'duplicate-recipient';
      }
      row.duplicateRows = group.filter((n) => n !== row.rowNumber);
    }
  }
}

// ─── Main parser ─────────────────────────────────────────────────────────────

/**
 * Shared, pure preparation step for a CSV parse: normalises the raw text,
 * detects headers, builds the auto-mapping, and resolves the effective column
 * mapping. Returns the pieces both the synchronous {@link parseAndValidateCsv}
 * and the off-main-thread worker pipeline need, so the two can never drift
 * apart.
 *
 * When `parseError` is set, `autoMapping` stays `{}` to match the historical
 * return shape.
 */
export interface PreparedCsvParse {
  detectedHeaders: string[];
  dataLines: string[];
  autoMapping: Partial<ColumnMapping>;
  effectiveMapping: Partial<ColumnMapping>;
  headersMatch: boolean;
  parseError?: string;
  parseErrors?: CsvParseError[];
}

export function prepareCsvParse(
  rawText: string,
  mapping?: Partial<ColumnMapping>,
): PreparedCsvParse {
  const byteLength =
    rawText.length > MAX_CSV_FILE_SIZE_BYTES
      ? rawText.length
      : typeof Blob !== 'undefined'
        ? new Blob([rawText]).size
        : new TextEncoder().encode(rawText).length;

  if (byteLength > MAX_CSV_FILE_SIZE_BYTES) {
    return {
      detectedHeaders: [],
      dataLines: [],
      autoMapping: {},
      effectiveMapping: {},
      headersMatch: false,
      parseError: `File is too large. Maximum size is ${MAX_CSV_FILE_SIZE_LABEL}.`,
    };
  }

  const text = normaliseLineEndings(stripBom(rawText));
  const records = splitCsvRecords(text).filter((record) => record.trim().length > 0);

  if (records.length === 0) {
    return {
      detectedHeaders: [],
      dataLines: [],
      autoMapping: {},
      effectiveMapping: {},
      headersMatch: false,
      parseError: 'The CSV file has no data rows.',
    };
  }

  const detectedHeaders = splitCsvLine(lines[0]).map((h) => h.trim());

  const seenHeaders = new Set<string>();
  for (const header of detectedHeaders) {
    const normalised = header.toLowerCase();
    if (seenHeaders.has(normalised)) {
      return {
        detectedHeaders,
        dataLines: [],
        autoMapping: {},
        effectiveMapping: {},
        headersMatch: false,
        parseError: `Column "${header}" appears more than once in the header row.`,
      };
    }
    seenHeaders.add(normalised);
  }

  const dataLines = lines.slice(1);
  let detectedHeaders: string[];
  try {
    detectedHeaders = splitCsvLine(records[0]);
  } catch (e) {
    if (!(e instanceof UnclosedCsvQuoteError)) throw e;
    return {
      detectedHeaders: [],
      dataLines: [],
      autoMapping: {},
      effectiveMapping: {},
      headersMatch: false,
      parseError: `Header: column ${e.column}: ${e.message}`,
    };
  }
  const dataLines = records.slice(1);

  if (dataLines.length === 0) {
    return {
      detectedHeaders,
      dataLines: [],
      autoMapping: {},
      effectiveMapping: {},
      headersMatch: false,
      parseError: 'The CSV file has no data rows.',
    };
  }

  if (dataLines.length > MAX_CSV_ROWS) {
    return {
      detectedHeaders,
      dataLines,
      autoMapping: {},
      effectiveMapping: {},
      headersMatch: false,
      parseError: `This CSV has ${dataLines.length} rows. Maximum is ${MAX_CSV_ROWS}.`,
    };
  }

   // Bound per-row complexity before any row is parsed: refuse files whose
  // rows exceed the column or cell-length limits before parsing begins, so
  // pathological input can never reach the row-parsing loops. Every
  // violating row is collected — not just the first — so all offending
  // rows are reported together (#1746).
  const boundErrors: CsvParseError[] = [];
  for (let i = 0; i < dataLines.length; i++) {
    const rowNumber = i + 1;
    let cells: string[];
    try {
      cells = splitCsvLine(dataLines[i]);
    } catch (e) {
      if (e instanceof UnclosedCsvQuoteError) {
        boundErrors.push({
          row: rowNumber,
          // `column` is a canonical header name; a malformed row only knows a
          // positional index, so it is reported in the message instead.
          message: `column ${e.column}: ${e.message}`,
        });
        continue;
      }
      throw e;
    }
    if (cells.length > MAX_CSV_COLUMNS) {
      boundErrors.push({
        row: rowNumber,
        message: `expected at most ${MAX_CSV_COLUMNS} columns, got ${cells.length}`,
      });
      continue;
    }
    for (const cell of cells) {
      if (cell.length > MAX_CSV_CELL_LENGTH) {
        boundErrors.push({
          row: rowNumber,
          message: `expected at most ${MAX_CSV_CELL_LENGTH} characters in a cell, got ${cell.length}`,
        });
        break;
      }
    }
  }

  if (boundErrors.length > 0) {
    return {
      detectedHeaders,
      dataLines,
      autoMapping: {},
      effectiveMapping: {},
      headersMatch: false,
      parseError:
        boundErrors.length === 1
          ? formatCsvParseError(boundErrors[0])
          : `${boundErrors.length} rows have parsing errors: ${boundErrors.map(formatCsvParseError).join('; ')}`,
      parseErrors: boundErrors,
    };
  }

  // Build auto mapping from detected headers
  const autoMapping: Partial<ColumnMapping> = {};
  for (const header of detectedHeaders) {
    const canonical = fuzzyMatch(header);
    if (canonical && !autoMapping[canonical]) {
      autoMapping[canonical] = header;
    }
  }

  // Determine if headers match exactly (all 4 canonical columns present)
  const effectiveMapping: Partial<ColumnMapping> = mapping ?? autoMapping;
  const headersMatch = CANONICAL_HEADERS.every((c) => Boolean(effectiveMapping[c]));

  return {
    detectedHeaders,
    dataLines,
    autoMapping,
    effectiveMapping,
    headersMatch,
  };
}

/**
 * Parses a single CSV data line into a validated {@link CsvRow} using the
 * resolved column mapping. Pure per-row work shared by the synchronous parser
 * and the worker pipeline so both produce byte-identical rows.
 */
export function parseRow(
  line: string,
  lineIndex: number,
  effectiveMapping: Partial<ColumnMapping>,
  headerIndex: Record<string, number>,
): CsvRow {
  const cells = splitCsvLine(line);
  const get = (canonical: CanonicalHeader): string => {
    const colName = effectiveMapping[canonical] ?? '';
    const idx = headerIndex[colName];
    return idx !== undefined ? (cells[idx] ?? '').trim() : '';
  };

  const recipient = get('recipient');
  const depositAmount = get('deposit_amount');
  const accrualRatePerDay = get('accrual_rate_per_day');
  const durationDays = get('duration_days');

  const { fieldErrors, isValid } = validateRow({
    recipient,
    depositAmount,
    accrualRatePerDay,
    durationDays,
  });

  return {
    id: `row-${lineIndex + 1}-${Math.random().toString(36).slice(2, 7)}`,
    rowNumber: lineIndex + 1,
    recipient,
    depositAmount,
    accrualRatePerDay,
    durationDays,
    status: isValid ? 'valid' : 'needs-fix',
    fieldErrors,
  };
}

/**
 * Parses raw CSV text and returns a `ParseResult`.
 *
 * When `mapping` is provided the function uses those columns; otherwise it
 * attempts to auto-detect columns and sets `headersMatch` accordingly.
 */
export function parseAndValidateCsv(
  rawText: string,
  mapping?: Partial<ColumnMapping>,
): ParseResult {
  const prep = prepareCsvParse(rawText, mapping);

  if (prep.parseError) {
    return {
      detectedHeaders: prep.detectedHeaders,
      headersMatch: false,
      autoMapping: prep.autoMapping,
      rows: [],
      parseError: prep.parseError,
    };
  }

  if (!prep.headersMatch && !mapping) {
    // Return early without rows; caller will show mapping step. Per-row
    // bounds have already been enforced by `prepareCsvParse`.
    return {
      detectedHeaders: prep.detectedHeaders,
      headersMatch: false,
      autoMapping: prep.autoMapping,
      rows: [],
    };
  }

  // Parse rows using the effective mapping
  const headerIndex: Record<string, number> = {};
  prep.detectedHeaders.forEach((h, i) => {
    headerIndex[h] = i;
  });

  const rows: CsvRow[] = prep.dataLines.map((line, lineIndex) =>
    parseRow(line, lineIndex, prep.effectiveMapping, headerIndex),
  );

  markDuplicates(rows);

  return {
    detectedHeaders: prep.detectedHeaders,
    headersMatch: prep.headersMatch,
    autoMapping: prep.autoMapping,
    rows,
  };
}

// ─── Template CSV ─────────────────────────────────────────────────────────────

/** Returns the contents of the downloadable template CSV as a string. */
export function buildTemplateCsv(): string {
  return (
    'recipient,deposit_amount,accrual_rate_per_day,duration_days\n' +
    'GEXAMPLE1234567890123456789012345678901234567890123456,1000.00,38.62,30\n'
  );
}
