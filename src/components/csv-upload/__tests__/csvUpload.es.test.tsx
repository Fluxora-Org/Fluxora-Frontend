import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { ReactElement } from 'react';

vi.unmock('../../../i18n');
vi.unmock('../../../i18n/index');

import { I18nProvider, LOCALE_STORAGE_KEY } from '../../../i18n';
import ColumnMappingStep from '../ColumnMappingStep';
import { CsvDropZone } from '../CsvDropZone';
import {
  MAX_CSV_FILE_SIZE_BYTES,
  MAX_CSV_FILE_SIZE_LABEL,
  MAX_CSV_ROWS,
} from '../csvParser';
import type { CanonicalHeader, ColumnMapping } from '../types';

const FIELD_LABELS_ES: Record<CanonicalHeader, string> = {
  recipient: 'Dirección del destinatario',
  deposit_amount: 'Cantidad del depósito (USDC)',
  accrual_rate_per_day: 'Tasa (USDC/día)',
  duration_days: 'Duración (días)',
};

const HEADER = 'recipient,deposit_amount,accrual_rate_per_day,duration_days\n';
const ONE_ROW_CSV =
  HEADER + 'GTESTRECIPIENT000000000000000000000000000000000,100,10,30\n';

function makeFile(content: string, name = 'streams.csv', type = 'text/csv'): File {
  return new File([content], name, { type });
}

function renderEs(ui: ReactElement) {
  return render(
    <I18nProvider defaultLocale="es">{ui}</I18nProvider>,
  );
}

function getSelect(field: CanonicalHeader) {
  return screen.getByRole('combobox', { name: FIELD_LABELS_ES[field] });
}

function renderMapping(
  initialMapping: Partial<ColumnMapping> = {},
  onMappingConfirmed = vi.fn(),
) {
  renderEs(
    <ColumnMappingStep
      detectedHeaders={['Wallet', 'Amount', 'Rate', 'Days']}
      initialMapping={initialMapping}
      onMappingConfirmed={onMappingConfirmed}
    />,
  );
  return { onMappingConfirmed };
}

beforeEach(() => {
  window.localStorage.setItem(LOCALE_STORAGE_KEY, 'es');
});

afterEach(() => {
  window.localStorage.clear();
});

describe('ColumnMappingStep — Spanish catalog', () => {
  it('renders translated field labels, placeholder, and apply button', () => {
    renderMapping();

    (Object.keys(FIELD_LABELS_ES) as CanonicalHeader[]).forEach((field) => {
      const select = getSelect(field);
      const options = within(select).getAllByRole('option');
      expect(options[0]).toHaveTextContent('-- Seleccione columna --');
    });

    expect(
      screen.getByRole('button', { name: 'Aplicar asignación' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Campo')).toBeInTheDocument();
    expect(screen.getByText('Su columna CSV')).toBeInTheDocument();
  });

  it('renders translated required and duplicate errors', async () => {
    const user = userEvent.setup();
    renderMapping();

    getSelect('recipient').focus();
    await user.tab();
    expect(
      screen.getByText('Dirección del destinatario es obligatorio'),
    ).toBeInTheDocument();

    await user.selectOptions(getSelect('recipient'), 'Wallet');
    await user.selectOptions(getSelect('deposit_amount'), 'Wallet');
    expect(
      screen.getAllByText('Cada columna solo se puede usar una vez.'),
    ).toHaveLength(2);
  });
});

describe('CsvDropZone — Spanish catalog', () => {
  it('renders translated empty-state copy and MAX_CSV_ROWS-derived hint', () => {
    renderEs(<CsvDropZone onParsed={vi.fn()} />);

    expect(
      screen.getByText('Arrastre y suelte su CSV aquí'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('o haga clic para buscar archivos'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        `Acepta .csv · máx. ${MAX_CSV_ROWS} filas · ${MAX_CSV_FILE_SIZE_LABEL}`,
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Descargar plantilla CSV')).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Descargar archivo de plantilla CSV',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        `Cargar archivo CSV. Acepta formato .csv, máximo ${MAX_CSV_ROWS} filas.`,
      ),
    ).toBeInTheDocument();
  });

  it('renders translated status and validation errors', async () => {
    renderEs(<CsvDropZone onParsed={vi.fn()} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;

    fireEvent.dragOver(zone);
    expect(screen.getByRole('status')).toHaveTextContent('Suelte para cargar');

    const nonCsv = makeFile('not a csv', 'notes.pdf', 'application/pdf');
    fireEvent.drop(zone, { dataTransfer: { files: [nonCsv] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        'Solo se aceptan archivos .csv.',
      );
    });

    const oversized = new File(
      [new Uint8Array(MAX_CSV_FILE_SIZE_BYTES + 1)],
      'huge.csv',
      { type: 'text/csv' },
    );
    fireEvent.drop(zone, { dataTransfer: { files: [oversized] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        `El archivo es demasiado grande. El tamaño máximo es ${MAX_CSV_FILE_SIZE_LABEL}.`,
      );
    });

    const multiple = [
      makeFile(ONE_ROW_CSV, 'one.csv'),
      makeFile(ONE_ROW_CSV, 'two.csv'),
    ];
    fireEvent.drop(zone, { dataTransfer: { files: multiple } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        'Solo se puede cargar un archivo a la vez.',
      );
    });
  });

  it('renders translated empty-file and row-limit errors using {max}', async () => {
    renderEs(<CsvDropZone onParsed={vi.fn()} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;

    fireEvent.drop(zone, {
      dataTransfer: { files: [makeFile('', 'empty.csv')] },
    });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        'El archivo CSV no tiene filas de datos.',
      );
    });

    const rows: string[] = [];
    for (let i = 0; i <= MAX_CSV_ROWS; i++) {
      rows.push(`GTESTRECIPIENT${String(i).padStart(4, '0')},100,10,30`);
    }
    const tooManyRows = makeFile(HEADER + rows.join('\n') + '\n', 'many.csv');
    fireEvent.drop(zone, { dataTransfer: { files: [tooManyRows] } });

    await waitFor(() => {
      expect(document.getElementById('csv-upload-error')).toHaveTextContent(
        `Este CSV tiene ${MAX_CSV_ROWS + 1} filas. El máximo es ${MAX_CSV_ROWS}.`,
      );
    });
  });

  it('renders the translated success message with pluralized row count', async () => {
    const onParsed = vi.fn();
    renderEs(<CsvDropZone onParsed={onParsed} />);
    const zone = document.querySelector('.csv-drop-zone') as HTMLElement;

    fireEvent.drop(zone, {
      dataTransfer: { files: [makeFile(ONE_ROW_CSV)] },
    });

    await waitFor(() => expect(onParsed).toHaveBeenCalledTimes(1));
    expect(document.getElementById('csv-upload-success')).toHaveTextContent(
      'streams.csv — 1 fila detectada',
    );
  });
});
