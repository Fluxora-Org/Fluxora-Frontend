import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import BulkCreateStreamFlow from '../BulkCreateStreamFlow';

vi.mock('../../wallet-connect/Walletcontext', () => ({
  useWallet: () => ({
    address: 'GAEA6FQ5EQVTEOKAI5HFKXDDNJYXQ74GRWKJXIVJWC335ROM2PNODIMK',
    network: 'TESTNET',
    connected: true,
    expectedNetwork: 'TESTNET',
    expectedNetworkLabel: 'Testnet',
    isNetworkMismatch: false,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }),
  WalletProvider: ({ children }: { children: React.ReactNode }) => children,
}));

vi.mock('../../../hooks/useOnlineStatus', () => ({
  useOnlineStatus: () => true,
}));

const VALID_ADDR_1 = 'GAEA6FQ5EQVTEOKAI5HFKXDDNJYXQ74GRWKJXIVJWC335ROM2PNODIMK';
const VALID_ADDR_2 = 'GAERAFY6EUWDGOSBJBHVMXLENNZHTAEHR2KZZI5KWG4L7RWN2TN6EMHG';
const CANONICAL_CSV =
  'recipient,deposit_amount,accrual_rate_per_day,duration_days\n' +
  `${VALID_ADDR_1},100,10,30\n` +
  `${VALID_ADDR_2},200,5,60\n`;
const MAPPED_CSV =
  'recipient_addr,deposit_amt,rate_day,days\n' +
  `${VALID_ADDR_1},100,10,30\n`;

function makeCsvFile(content: string): File {
  return new File([content], 'streams.csv', { type: 'text/csv' });
}

function renderFlow() {
  const submitStream = vi.fn().mockResolvedValue(undefined);
  const onDone = vi.fn();
  const onCancel = vi.fn();
  const onClose = vi.fn();
  render(
    <BulkCreateStreamFlow
      onDone={onDone}
      onCancel={onCancel}
      onClose={onClose}
      submitStream={submitStream}
    />,
  );
  return { submitStream, onDone, onCancel, onClose };
}

async function uploadCsv(content: string) {
  const fileInput = document.getElementById('csv-file-input') as HTMLInputElement;
  fireEvent.change(fileInput, { target: { files: [makeCsvFile(content)] } });
}

async function advancePreviewToSubmit() {
  const reviewBtn = await screen.findByRole('button', {
    name: /Review batch to dry-run preview/i,
  });
  await waitFor(() => expect(reviewBtn).not.toBeDisabled());
  fireEvent.click(reviewBtn);
  await screen.findByText('Review batch summary');

  const checkbox = screen.getByRole('checkbox', {
    name: /I understand this will create 1 streams/i,
  });
  fireEvent.click(checkbox);
  fireEvent.click(screen.getByRole('button', { name: /Create 1 stream/i }));
}

describe('BulkCreateStreamFlow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('walks upload -> preview -> dry-run -> submit for a canonical CSV', async () => {
    const { submitStream, onDone, onClose } = renderFlow();

    expect(screen.getByText('Upload recipient CSV')).toBeInTheDocument();
    await uploadCsv(CANONICAL_CSV);

    // Header matched: skips mapping and lands on preview.
    const reviewBtn = await screen.findByRole('button', {
      name: /Review batch to dry-run preview/i,
    });
    await waitFor(() => expect(reviewBtn).not.toBeDisabled());
    expect(screen.queryByText('Map your columns')).not.toBeInTheDocument();

    fireEvent.click(reviewBtn);
    await screen.findByText('Review batch summary');
    const checkbox = screen.getByRole('checkbox', {
      name: /I understand this will create 2 streams/i,
    });
    const submitBtn = screen.getByRole('button', { name: /Create 2 stream/i });
    expect(submitBtn).toBeDisabled();
    fireEvent.click(checkbox);
    expect(submitBtn).toBeEnabled();

    fireEvent.click(submitBtn);

    await waitFor(() => expect(submitStream).toHaveBeenCalledTimes(2));
    expect(submitStream).toHaveBeenNthCalledWith(
      1,
      VALID_ADDR_1,
      VALID_ADDR_1,
      '1000000000',
      expect.any(Number),
      expect.any(Number),
    );
    expect(submitStream).toHaveBeenNthCalledWith(
      2,
      VALID_ADDR_1,
      VALID_ADDR_2,
      '2000000000',
      expect.any(Number),
      expect.any(Number),
    );
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('walks upload -> mapping -> preview -> dry-run -> submit when headers need mapping', async () => {
    const { submitStream, onDone, onClose } = renderFlow();

    await uploadCsv(MAPPED_CSV);
    expect(await screen.findByText('Map your columns')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: /Recipient address/i }), {
      target: { value: 'recipient_addr' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: /Deposit amount/i }), {
      target: { value: 'deposit_amt' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: /Rate/i }), {
      target: { value: 'rate_day' },
    });
    fireEvent.change(screen.getByRole('combobox', { name: /Duration/i }), {
      target: { value: 'days' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Apply mapping/i }));

    await advancePreviewToSubmit();

    await waitFor(() => expect(submitStream).toHaveBeenCalledTimes(1));
    expect(submitStream).toHaveBeenCalledWith(
      VALID_ADDR_1,
      VALID_ADDR_1,
      '1000000000',
      expect.any(Number),
      expect.any(Number),
    );
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('goes back to the mode chooser from the upload step', () => {
    const { onCancel, onClose } = renderFlow();

    fireEvent.click(screen.getByRole('button', { name: /Back/i }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });
});
