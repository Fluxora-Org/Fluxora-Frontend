import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { axe } from 'vitest-axe';
import { toHaveNoViolations } from 'vitest-axe/matchers';

expect.extend({ toHaveNoViolations });
import userEvent from '@testing-library/user-event';

import { CsvDropZone } from '../CsvDropZone';
import * as csvParser from '../csvParser';
import * as csvParseClient from '../csvParseClient';
import {
  MAX_CSV_FILE_SIZE_BYTES,
  MAX_CSV_FILE_SIZE_LABEL,
  MAX_CSV_ROWS,
  MAX_CSV_COLUMNS,
  MAX_CSV_CELL_LENGTH,
} from '../csvParser';
import type { ParseResult } from '../types';

function makeFile(content: string, name = 'streams.csv', type = 'text/csv'): File {
  return new File([content], name, { type });
}

const HEADER = 'recipient,deposit_amount,accrual_rate_per_day,duration_days\n';
// Row-level validity (Stellar address, amounts) doesn't affect CsvDropZone's
// own behavior -- it only inspects the top-level parseError / row count -- so
// a structurally valid but not-necessarily-checksum-valid recipient is fine.
const ONE_ROW_CSV = HEADER + 'GTESTRECIPIENT000000000000000000000000000000000,100,10,30\n';
const TWO_ROW_CSV =
  HEADER +
  'GTESTRECIPIENT000000000000000000000000000000000,100,10,30\n' +
  'GTESTRECIPIENT1111111111111111111111111111111111,200,5,60\n';

describe('CsvDropZone', () => {
  let onParsed: ReturnType<typeof vi.fn> & ((result: ParseResult, fileName: string, rawText: string) => void);

  beforeEach(() => {
    onParsed = vi.fn() as unknown as ReturnType<typeof vi.fn> & ((result: ParseResult, fileName: string, rawText: string) => void);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  // Documented resource limits enforced by the CSV upload pipeline (see
  // csvParser.ts): these tests assert behaviour at and beyond each bound.

  it('renders the empty-state instructions initially', () => {
    render(<CsvDropZone onParsed={onParsed} />);
    expect(screen.getByText('Drag & drop your CSV here')).toBeInTheDocument();
    expect(screen.getByText('or click to browse files')).toBeInTheDocument();
    expect(
      document.querySelector('.csv-drop-zone') as HTMLElement,
    ).toBeInTheDocument();
  });

  it('shows a dragging-over state while a file is dragged over the zone', () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;

    fireEvent.dragOver(zone);
    expect(zone.className).toContain('csv-drop-zone--dragging-over');
    // "Drop to upload" legitimately appears twice (visible heading + the
    // aria-live status region for screen readers), so scope to the status
    // region rather than using a plain getByText.
    expect(screen.getByRole('status')).toHaveTextContent('Drop to upload');

    fireEvent.dragLeave(zone);
    expect(zone.className).toContain('csv-drop-zone--empty');
  });

  it('rejects a non-CSV file selected via the file input', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const input = screen.getByLabelText(/accepts \.csv format/i) as HTMLInputElement;
    const badFile = makeFile('not a csv', 'notes.pdf', 'application/pdf');

    fireEvent.change(input, { target: { files: [badFile] } });

    // "Only .csv files are accepted." renders in both the aria-live status
    // region and the visible ValidationMessage -- scope to the latter by id.
    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        'Only .csv files are accepted.',
      );
    });
    expect(onParsed).not.toHaveBeenCalled();
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    expect(zone.className).toContain('csv-drop-zone--parse-error');
  });

  it('accepts a file whose type is empty string as long as its extension is .csv', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const input = screen.getByLabelText(/accepts \.csv format/i) as HTMLInputElement;
    const file = makeFile(ONE_ROW_CSV, 'streams.csv', '');

    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(onParsed).toHaveBeenCalledTimes(1));
  });

  it('rejects a file with an empty MIME type and non-.csv extension', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const input = screen.getByLabelText(/accepts \.csv format/i) as HTMLInputElement;
    const badFile = makeFile('not a csv', 'notes.pdf', '');

    fireEvent.change(input, { target: { files: [badFile] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        'Only .csv files are accepted.',
      );
    });
    expect(onParsed).not.toHaveBeenCalled();
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    expect(zone.className).toContain('csv-drop-zone--parse-error');
  });

  it('parses a valid CSV dropped onto the zone and calls onParsed', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const file = makeFile(ONE_ROW_CSV);

    fireEvent.drop(zone, { dataTransfer: { files: [file] } });

    await waitFor(() => expect(onParsed).toHaveBeenCalledTimes(1));
    const [result, fileName, rawText] = onParsed.mock.calls[0] as [ParseResult, string, string];
    expect(fileName).toBe('streams.csv');
    expect(result.rows).toHaveLength(1);
    expect(rawText).toBe(ONE_ROW_CSV);

    // Success text renders in both the live-region and the ValidationMessage
    // -- scope to the visible success message by id to avoid ambiguity.
    expect(document.getElementById('csv-upload-success')).toHaveTextContent(
      'streams.csv',
    );
    expect(document.getElementById('csv-upload-success')).toHaveTextContent(
      '1 row detected',
    );
  });

  it('pluralizes the row count for multiple rows', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const file = makeFile(TWO_ROW_CSV);

    fireEvent.drop(zone, { dataTransfer: { files: [file] } });

    await waitFor(() => expect(onParsed).toHaveBeenCalledTimes(1));
    expect(document.getElementById('csv-upload-success')).toHaveTextContent(
      '2 rows detected',
    );
  });

  it('refuses a CSV file larger than the maximum allowed size before reading it', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const oversizedFile = new File(
      [new Uint8Array(MAX_CSV_FILE_SIZE_BYTES + 1)],
      'huge.csv',
      { type: 'text/csv' },
    );

    fireEvent.drop(zone, { dataTransfer: { files: [oversizedFile] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        `File is too large. Maximum size is ${MAX_CSV_FILE_SIZE_LABEL}.`,
      );
    });
    expect(onParsed).not.toHaveBeenCalled();
  });

  it('refuses a CSV file with more rows than the maximum allowed', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const rows: string[] = [];
    for (let i = 0; i <= MAX_CSV_ROWS; i++) {
      rows.push(`GTESTRECIPIENT${String(i).padStart(4, '0')},100,10,30`);
    }
    const tooManyRowsCsv = HEADER + rows.join('\n') + '\n';
    const file = makeFile(tooManyRowsCsv, 'too-many-rows.csv');

    fireEvent.drop(zone, { dataTransfer: { files: [file] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        `This CSV has ${MAX_CSV_ROWS + 1} rows. Maximum is ${MAX_CSV_ROWS}.`,
      );
    });
    expect(onParsed).not.toHaveBeenCalled();
  });

  it('rejects a CSV file with more columns than the maximum allowed', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const columnCount = MAX_CSV_COLUMNS + 1;
    const columns = Array.from({ length: columnCount }, (_, i) => `col${i}`);
    const header = columns.join(',') + '\n';
    const values = columns.map((_, i) => `value${i}`);
    const row = values.join(',') + '\n';
    const tooManyColumnsCsv = header + row;
    const file = makeFile(tooManyColumnsCsv, 'too-many-columns.csv');

    fireEvent.drop(zone, { dataTransfer: { files: [file] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        `Row 1: expected at most ${MAX_CSV_COLUMNS} columns, got ${MAX_CSV_COLUMNS + 1}`,
      );
    });
    expect(onParsed).not.toHaveBeenCalled();
  });

  it('rejects a CSV file with a cell longer than the maximum allowed', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const longCell = 'x'.repeat(MAX_CSV_CELL_LENGTH + 1);
    const longCellCsv = `recipient,deposit_amount\n${longCell},100\n`;
    const file = makeFile(longCellCsv, 'long-cell.csv');

    fireEvent.drop(zone, { dataTransfer: { files: [file] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        `Row 1: expected at most ${MAX_CSV_CELL_LENGTH} characters in a cell, got ${MAX_CSV_CELL_LENGTH + 1}`,
      );
    });
    expect(onParsed).not.toHaveBeenCalled();
  });

  it('tolerates ragged rows: short rows parse with field errors, not a top-level rejection', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const malformedCsv = HEADER + 'recipient1,100,10,30\nrecipient2,200\n';
    const file = makeFile(malformedCsv, 'malformed.csv');

    fireEvent.drop(zone, { dataTransfer: { files: [file] } });

    // Missing cells resolve to empty strings and surface as per-row field
    // errors in the preview; there is no top-level "inconsistent columns"
    // rejection, so the caller still receives the parsed rows.
    await waitFor(() => expect(onParsed).toHaveBeenCalledTimes(1));
    const [result] = onParsed.mock.calls[0] as [ParseResult, string, string];
    expect(result.parseError).toBeUndefined();
    expect(result.rows).toHaveLength(2);
    expect(result.rows[1]!.status).toBe('needs-fix');
  });

  it('accepts a large CSV file that is within the limits', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    // Generate rows just under the row limit; each row is short so the file
    // stays well under the 1 MB size bound too.
    const rowCount = MAX_CSV_ROWS - 100;
    const rows: string[] = [];
    for (let i = 0; i < rowCount; i++) {
      rows.push(`GTESTRECIPIENT${String(i).padStart(4, '0')},100,10,30`);
    }
    const largeCsv = HEADER + rows.join('\n') + '\n';
    const file = makeFile(largeCsv, 'large-but-valid.csv');

    fireEvent.drop(zone, { dataTransfer: { files: [file] } });

    await waitFor(() => expect(onParsed).toHaveBeenCalledTimes(1));
    const [result] = onParsed.mock.calls[0] as [ParseResult, string, string];
    expect(result.rows).toHaveLength(rowCount);
    expect(document.getElementById('csv-upload-success')).toHaveTextContent(
      `${rowCount} rows detected`,
    );
  });

  it('resets to empty state when a drag ends without a dropped file', () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;

    fireEvent.dragOver(zone);
    expect(zone.className).toContain('csv-drop-zone--dragging-over');

    fireEvent.drop(zone, { dataTransfer: { files: [] } });
    expect(zone.className).toContain('csv-drop-zone--empty');
    expect(onParsed).not.toHaveBeenCalled();
  });

  it('surfaces a top-level parse error (e.g. empty file) without calling onParsed', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const file = makeFile('');

    fireEvent.drop(zone, { dataTransfer: { files: [file] } });

    await waitFor(() =>
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        'The CSV file has no data rows.',
      ),
    );
    expect(onParsed).not.toHaveBeenCalled();
  });

  it('shows a generic failure message when reading the file throws', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const input = screen.getByLabelText(/accepts \.csv format/i) as HTMLInputElement;
    // Duck-typed "file" whose text() rejects -- CsvDropZone only calls
    // .name, .type, and .text() on the object, so this is enough to
    // exercise the catch branch without depending on real File internals.
    const brokenFile = {
      name: 'streams.csv',
      type: 'text/csv',
      text: () => Promise.reject(new Error('read failed')),
    } as unknown as File;

    fireEvent.change(input, { target: { files: [brokenFile] } });

    await waitFor(() =>
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        'Failed to read the file. Please try again.',
      ),
    );
    expect(onParsed).not.toHaveBeenCalled();
  });

  it('opens the file picker when Enter is pressed on the zone', () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

    fireEvent.keyDown(zone, { key: 'Enter' });

    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('opens the file picker when Space is pressed on the zone', () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

    fireEvent.keyDown(zone, { key: ' ' });

    expect(clickSpy).toHaveBeenCalledTimes(1);
  });

  it('does not open the file picker for unrelated key presses', () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

    fireEvent.keyDown(zone, { key: 'a' });

    expect(clickSpy).not.toHaveBeenCalled();
  });

  it('rejects a drop of multiple files with an explicit message', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const first = makeFile(ONE_ROW_CSV, 'one.csv');
    const second = makeFile(ONE_ROW_CSV, 'two.csv');

    fireEvent.drop(zone, { dataTransfer: { files: [first, second] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        'Only one file can be uploaded at a time.',
      );
    });
    expect(onParsed).not.toHaveBeenCalled();
    expect(zone.className).toContain('csv-drop-zone--parse-error');
  });

  it('rejects multiple files selected through the file input', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const input = screen.getByLabelText(/accepts \.csv format/i) as HTMLInputElement;
    const first = makeFile(ONE_ROW_CSV, 'one.csv');
    const second = makeFile(ONE_ROW_CSV, 'two.csv');

    fireEvent.change(input, { target: { files: [first, second] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        'Only one file can be uploaded at a time.',
      );
    });
    expect(onParsed).not.toHaveBeenCalled();
  });

  it('restores focus to the drop zone after a rejected file', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const badFile = makeFile('not a csv', 'notes.pdf', 'application/pdf');

    fireEvent.drop(zone, { dataTransfer: { files: [badFile] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        'Only .csv files are accepted.',
      );
    });

    // Focus is returned to the drop zone so keyboard/screen-reader users can
    // retry without hunting for the control.
    await waitFor(() => expect(zone).toHaveFocus());
  });

  it('restores focus to the drop zone when the file picker is cancelled', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const input = screen.getByLabelText(/accepts \.csv format/i) as HTMLInputElement;

    // Cancel: fire change with no files (dialog dismissed without selection).
    fireEvent.change(input, { target: { files: [] } });

    expect(onParsed).not.toHaveBeenCalled();
    expect(zone.className).toContain('csv-drop-zone--empty');
    await waitFor(() => expect(zone).toHaveFocus());
  });

  it('keeps focus on the drop zone after a keyboard-open with no selection', () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});

    zone.focus();
    fireEvent.keyDown(zone, { key: 'Enter' });

    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(zone).toHaveFocus();
  });

  it('downloads the CSV template and defers object URL revocation', () => {
    vi.useFakeTimers();
    render(<CsvDropZone onParsed={onParsed} />);

    const createObjectURL = vi.fn().mockReturnValue('blob:mock-url');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...URL, createObjectURL, revokeObjectURL });

    let capturedAnchor: HTMLAnchorElement | null = null;
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = realCreateElement(tag);
      if (tag === 'a') {
        capturedAnchor = el as HTMLAnchorElement;
        el.click = vi.fn();
      }
      return el;
    });

    const button = screen.getByRole('button', { name: /download csv template/i });
    fireEvent.click(button);

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(capturedAnchor).not.toBeNull();
    expect(capturedAnchor!.download).toBe('fluxora-streams-template.csv');
    expect(capturedAnchor!.click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
  });
});
describe('CsvDropZone — Accessibility', () => {
  let onParsed: any;

  beforeEach(() => {
    onParsed = vi.fn();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('has no axe violations on initial render', async () => {
    const { container } = render(<CsvDropZone onParsed={onParsed} />);
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });

  it('every interactive element is reachable by Tab in a sensible order', async () => {
    const user = userEvent.setup();
    render(<CsvDropZone onParsed={onParsed} />);

    // Body gets initial focus
    expect(document.body).toHaveFocus();

    // Tab 1: Drop Zone
    await user.tab();
    const dropZone = document.querySelector('.csv-drop-zone') as HTMLElement;
    expect(dropZone).toHaveFocus();

    // Tab 2: Download CSV template button
    await user.tab();
    const downloadButton = screen.getByRole('button', { name: /download csv template/i });
    expect(downloadButton).toHaveFocus();

    // Tab 3: loops back or moves outside (depending on document scope), but we care about the order here
  });

  it('any state change that matters is announced via aria-live', async () => {
    render(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;
    const liveRegion = document.getElementById('csv-upload-status');

    expect(liveRegion).toHaveTextContent('');

    // Drag over
    fireEvent.dragOver(zone);
    expect(liveRegion).toHaveTextContent('Drop to upload');

    // Parse error
    const badFile = makeFile('not a csv', 'notes.pdf', 'application/pdf');
    fireEvent.drop(zone, { dataTransfer: { files: [badFile] } });

    await waitFor(() => {
      expect(liveRegion).toHaveTextContent('Only .csv files are accepted.');
    });
  });

  describe('CsvDropZone — file size guard (#928)', () => {
    let textSpy: ReturnType<typeof vi.spyOn>;
    let parseSpy: ReturnType<typeof vi.spyOn>;
    let csvParserSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      textSpy = vi.spyOn(File.prototype, 'text');
      parseSpy = vi.spyOn(csvParseClient, 'parseCsvAsync');
      csvParserSpy = vi.spyOn(csvParser, 'parseAndValidateCsv');
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('rejects an oversized File before reading contents or parsing', async () => {
      const user = userEvent.setup();
      const onParsed = vi.fn();
      render(<CsvDropZone onParsed={onParsed} />);

      const oversized = new File(
        [new Uint8Array(MAX_CSV_FILE_SIZE_BYTES + 1)],
        'huge.csv',
        { type: 'text/csv' },
      );

      const input = document.getElementById('csv-file-input') as HTMLInputElement;
      expect(input).toBeTruthy();
      await user.upload(input, oversized);

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(
          /file is too large\. maximum size is 1 mb\./i,
        );
      });

      expect(textSpy).not.toHaveBeenCalled();
      expect(parseSpy).not.toHaveBeenCalled();
      expect(csvParserSpy).not.toHaveBeenCalled();
      expect(onParsed).not.toHaveBeenCalled();
    });

    it('allows a file exactly at MAX_CSV_FILE_SIZE_BYTES through to parsing', async () => {
      const user = userEvent.setup();
      const onParsed = vi.fn();
      render(<CsvDropZone onParsed={onParsed} />);

      const bytes = new Uint8Array(MAX_CSV_FILE_SIZE_BYTES);
      bytes.set(new TextEncoder().encode('recipient\n'));
      const file = new File([bytes], 'exact.csv', { type: 'text/csv' });
      expect(file.size).toBe(MAX_CSV_FILE_SIZE_BYTES);

      const input = document.getElementById('csv-file-input') as HTMLInputElement;
      await user.upload(input, file);

      await waitFor(() => {
        expect(textSpy).toHaveBeenCalled();
        expect(parseSpy).toHaveBeenCalled();
      });
    });

    it('still applies the MAX_CSV_ROWS limit for under-cap files', async () => {
      const user = userEvent.setup();
      const onParsed = vi.fn();
      render(<CsvDropZone onParsed={onParsed} />);

      const header = 'recipient,amount,start_date,end_date,cliff_date';
      const rows = Array.from({ length: MAX_CSV_ROWS + 1 }, (_, i) =>
        `GPLACEHOLDER${String(i).padStart(44, '0')},1,2026-01-01,2026-12-31,`,
      );
      const csv = [header, ...rows].join('\n');
      expect(new TextEncoder().encode(csv).byteLength).toBeLessThanOrEqual(
        MAX_CSV_FILE_SIZE_BYTES,
      );

      const file = new File([csv], 'many-rows.csv', { type: 'text/csv' });
      const input = document.getElementById('csv-file-input') as HTMLInputElement;
      await user.upload(input, file);

      await waitFor(() => {
        expect(screen.getByRole('alert')).toHaveTextContent(
          new RegExp(`maximum is ${MAX_CSV_ROWS}`, 'i'),
        );
      });

      expect(textSpy).toHaveBeenCalled();
      expect(parseSpy).toHaveBeenCalled();
      expect(onParsed).not.toHaveBeenCalled();
    });

    it('accepts a small valid CSV past the size guard', async () => {
      const user = userEvent.setup();
      const onParsed = vi.fn();
      render(<CsvDropZone onParsed={onParsed} />);

      const csv = csvParser.buildTemplateCsv();
      const file = new File([csv], 'template.csv', { type: 'text/csv' });
      expect(file.size).toBeLessThanOrEqual(MAX_CSV_FILE_SIZE_BYTES);

      const input = document.getElementById('csv-file-input') as HTMLInputElement;
      await user.upload(input, file);

      await waitFor(() => {
        expect(onParsed).toHaveBeenCalledTimes(1);
      });
      expect(textSpy).toHaveBeenCalled();
    });
  });

  describe('csvParser size / row constants (#928)', () => {
    it('exports MAX_CSV_FILE_SIZE_BYTES alongside MAX_CSV_ROWS', () => {
      expect(MAX_CSV_ROWS).toBe(500);
      expect(MAX_CSV_FILE_SIZE_BYTES).toBe(1_048_576);
    });

    it('parseAndValidateCsv still rejects more than MAX_CSV_ROWS', () => {
      const header = 'recipient,amount,start_date,end_date,cliff_date';
      const rows = Array.from({ length: MAX_CSV_ROWS + 1 }, () => 'a,b,c,d,e');
      const result = csvParser.parseAndValidateCsv([header, ...rows].join('\n'));
      expect(result.parseError).toMatch(new RegExp(`Maximum is ${MAX_CSV_ROWS}`));
    });
  });
});
