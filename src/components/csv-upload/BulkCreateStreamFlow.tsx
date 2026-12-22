import { useState, useRef, useEffect, useCallback } from 'react';
import { useWallet } from '../wallet-connect/Walletcontext';
import { useToast } from '../toast/ToastProvider';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import { createStream } from '../../lib/stellar/tx';
import { useI18n } from '../../i18n';
import { CsvDropZone } from './CsvDropZone';
import ColumnMappingStep from './ColumnMappingStep';
import PreviewValidateStep from './PreviewValidateStep';
import { parseCsvNumber } from './csvParser';
import { CsvParseCancelledError, parseCsvAsync } from './csvParseClient';
import type { CsvParseTask } from './csvParseClient';
import type { CsvRow, ParseResult, ColumnMapping, BulkStep } from './types';

export interface BulkCreateStreamFlowProps {
  /** Called after every valid row has been submitted successfully. */
  onDone?: () => void;
  /** Returns to the mode chooser from the upload step. */
  onCancel: () => void;
  /** Closes the modal after a successful batch. */
  onClose: () => void;
  /** Injectable stream submitter for tests; defaults to the Stellar createStream call. */
  submitStream?: (
    sender: string,
    recipient: string,
    amount: string,
    start: number,
    end: number,
  ) => Promise<unknown>;
}

export default function BulkCreateStreamFlow({
  onDone,
  onCancel,
  onClose,
  submitStream = createStream,
}: BulkCreateStreamFlowProps) {
  const wallet = useWallet();
  const { addToast } = useToast();
  const { t } = useI18n();
  const isOnline = useOnlineStatus();

  // ── Bulk CSV state ────────────────────────────────────────────────────────
  const [bulkStep, setBulkStep] = useState<BulkStep>('upload');
  const [bulkParseResult, setBulkParseResult] = useState<ParseResult | null>(null);
  const [bulkRawText, setBulkRawText] = useState('');
  const [bulkRows, setBulkRows] = useState<CsvRow[]>([]);
  const [bulkMapping, setBulkMapping] = useState<Partial<ColumnMapping>>({});
  const [isBulkSubmitting, setIsBulkSubmitting] = useState(false);
  // True while the worker re-parses the raw CSV after the user confirms a
  // column mapping; PreviewValidateStep renders its loading state meanwhile.
  const [isBulkReparsing, setIsBulkReparsing] = useState(false);
  const [bulkPreviewError, setBulkPreviewError] = useState<string | null>(null);
  const bulkReparseTaskRef = useRef<CsvParseTask | null>(null);
  const [bulkDryRunConfirmed, setBulkDryRunConfirmed] = useState(false);

  // Abort any in-flight worker re-parse when the flow unmounts.
  useEffect(() => {
    return () => {
      bulkReparseTaskRef.current?.cancel();
      bulkReparseTaskRef.current = null;
    };
  }, []);
  const [bulkDryRunTotals, setBulkDryRunTotals] = useState<{
    totalStreams: number;
    totalDeposit: string;
    estimatedFees: string;
  } | null>(null);

  // ── Bulk CSV handlers ─────────────────────────────────────────────────────

  const resetBulkState = () => {
    bulkReparseTaskRef.current?.cancel();
    bulkReparseTaskRef.current = null;
    setBulkStep('upload');
    setBulkParseResult(null);
    setBulkRawText('');
    setBulkRows([]);
    setBulkMapping({});
    setIsBulkSubmitting(false);
    setIsBulkReparsing(false);
    setBulkPreviewError(null);
  };

  const handleBulkParsed = (result: ParseResult, _fileName: string, rawText: string) => {
    setBulkParseResult(result);
    setBulkRawText(rawText);
    setBulkMapping(result.autoMapping);
    if (result.headersMatch) {
      setBulkRows(result.rows);
      setBulkStep('preview');
    } else {
      setBulkStep('mapping');
    }
  };

  const handleBulkMappingConfirmed = (mapping: ColumnMapping) => {
    setBulkMapping(mapping);
    if (!bulkRawText) {
      setBulkStep('preview');
      return;
    }
    // Re-parse the raw CSV with the user's mapping on the worker so the UI
    // stays responsive; PreviewValidateStep shows a loading state meanwhile.
    bulkReparseTaskRef.current?.cancel();
    setBulkPreviewError(null);
    setIsBulkReparsing(true);
    setBulkStep('preview');
    const task = parseCsvAsync(bulkRawText, mapping);
    bulkReparseTaskRef.current = task;
    void task.promise
      .then((result) => {
        setBulkRows(result.rows);
        setIsBulkReparsing(false);
      })
      .catch((err) => {
        if (err instanceof CsvParseCancelledError) return;
        setBulkPreviewError(
          'Failed to re-parse the CSV with the selected mapping. Please try again.',
        );
        setIsBulkReparsing(false);
      });
  };

  const handleBulkReplaceFile = () => {
    resetBulkState();
  };

  const handleBulkBack = () => {
    if (bulkStep === 'dryRun') {
      setBulkStep('preview');
    } else if (bulkStep === 'preview') {
      if (bulkParseResult && !bulkParseResult.headersMatch) {
        setBulkStep('mapping');
      } else {
        setBulkStep('upload');
      }
    } else if (bulkStep === 'mapping') {
      setBulkStep('upload');
    } else {
      resetBulkState();
      onCancel();
    }
  };

  // ── Dry-run review: calculate aggregate totals and transition to dry‑run confirmation ──

  const handleBulkReview = useCallback(() => {
    const validRows = bulkRows.filter((r) => r.status === 'valid');
    if (validRows.length === 0) return;
    const totalDeposit = validRows.reduce((sum, r) => {
      return sum + (parseFloat(r.depositAmount.replace(/,/g, '')) || 0);
    }, 0);
    // Estimate fees as 100 micropoints (0.0001 XLM) per stream operation.
    const estimatedFees = validRows.length * 0.0001;
    setBulkDryRunTotals({
      totalStreams: validRows.length,
      totalDeposit: totalDeposit.toFixed(2),
      estimatedFees: estimatedFees.toFixed(4),
    });
    setBulkStep('dryRun');
  }, [bulkRows]);

  const renderDryRunStep = () => {
    const totals = bulkDryRunTotals;
    const validCount = bulkRows.filter((r) => r.status === 'valid').length;
    const errorCount = bulkRows.filter(
      (r) => r.status === 'needs-fix',
    ).length;
    const dupCount = bulkRows.filter(
      (r) => r.status === 'duplicate-recipient',
    ).length;
    const skippedCount = bulkRows.filter(
      (r) => r.status === 'skipped',
    ).length;

    return (
      <>
        <div className="modal-body-scroll">
          <hr className="divider" />
          <div className="section-header">
            <h3>
              {t("csvUpload.dryRun.title")}
            </h3>
            <p>
              {t("csvUpload.dryRun.subtitle")}
            </p>
          </div>

          {/* ── Aggregate summary card ── */}
          <div
            className="dry-run-summary"
            role="region"
            aria-labelledby="dry-run-summary-title"
          >
            <h4
              id="dry-run-summary-title"
              className="dry-run-summary__title"
            >
              {t("csvUpload.dryRun.outcome")}
            </h4>
            {totals ? (
              <div className="dry-run-summary__cards" aria-live="polite">
                <div className="dry-run-summary__card">
                  <span className="dry-run-summary__label">
                    {t("csvUpload.dryRun.totalStreams")}
                  </span>
                  <span className="dry-run-summary__value">
                    {totals.totalStreams}
                  </span>
                </div>
                <div className="dry-run-summary__card">
                  <span className="dry-run-summary__label">
                    {t("csvUpload.dryRun.totalDeposit")}
                  </span>
                  <span className="dry-run-summary__value">
                    {totals.totalDeposit} USDC
                  </span>
                </div>
                <div className="dry-run-summary__card">
                  <span className="dry-run-summary__label">
                    {t("csvUpload.dryRun.totalEstimatedFees")}
                  </span>
                  <span className="dry-run-summary__value">
                    ~{totals.estimatedFees} XLM
                  </span>
                </div>
              </div>
            ) : (
              <div className="dry-run-summary__calculating">
                {t("csvUpload.dryRun.calculating")}
              </div>
            )}
            <div className="dry-run-summary__counts">
              <span className="csv-preview-badge csv-preview-badge--valid">
                {t("csvUpload.dryRun.validRows")}: {validCount}
              </span>
              {skippedCount > 0 && (
                <span className="csv-preview-badge csv-preview-badge--skipped">
                  {t("csvUpload.dryRun.skippedRows")}: {skippedCount}
                </span>
              )}
              {errorCount > 0 && (
                <span className="csv-preview-badge csv-preview-badge--error">
                  {t("csvUpload.dryRun.errorRows")}: {errorCount}
                </span>
              )}
              {dupCount > 0 && (
                <span className="csv-preview-badge csv-preview-badge--warning">
                  {t("csvUpload.dryRun.duplicateRows")}: {dupCount}
                </span>
              )}
            </div>

            {/* ── Partial-failure risk preview ── */}
            {(errorCount > 0 || dupCount > 0) && (
              <div
                className="dry-run-partial-warning"
                role="alert"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <span>
                  {t("csvUpload.dryRun.partialFailureWarning", {
                    failed: errorCount + dupCount,
                    total: bulkRows.length,
                  })}
                </span>
              </div>
            )}
          </div>

          {/* ── Per-row outcome list ── */}
          <div
            className="csv-preview-scroll"
            role="region"
            aria-label="Dry-run outcome list. Scroll horizontally to see all rows."
            tabIndex={0}
          >
            <table
              className="csv-preview-table"
              role="table"
              aria-label="Dry-run outcome per row"
            >
              <thead>
                <tr>
                  <th scope="col" className="csv-th csv-th--num">
                    #
                  </th>
                  <th scope="col" className="csv-th csv-th--recipient">
                    Recipient
                  </th>
                  <th scope="col" className="csv-th csv-th--amount">
                    Deposit (USDC)
                  </th>
                  <th scope="col" className="csv-th csv-th--status">
                    {t("csvUpload.dryRun.outcome")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {bulkRows.map((row) => {
                  const statusLabel =
                    row.status === 'valid'
                      ? t("csvUpload.dryRun.statusSuccess")
                      : row.status === 'duplicate-recipient'
                        ? t("csvUpload.dryRun.statusWarning")
                        : row.status === 'skipped'
                          ? t("csvUpload.dryRun.skippedRows")
                          : t("csvUpload.dryRun.statusError");
                  return (
                    <tr key={row.id}>
                      <td className="csv-td csv-td--num">
                        {row.rowNumber}
                      </td>
                      <td className="csv-td csv-td--recipient">
                        <span
                          className="csv-address"
                          title={row.recipient}
                        >
                          {row.recipient
                            ? `${row.recipient.slice(0, 8)}…${row.recipient.slice(-6)}`
                            : <span className="csv-empty">—</span>}
                        </span>
                      </td>
                      <td className="csv-td">
                        {row.depositAmount || (
                          <span className="csv-empty">—</span>
                        )}
                      </td>
                      <td className="csv-td csv-td--status">
                        {statusLabel}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* ── Confirmation checkbox & submit ── */}
        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-back"
            onClick={() => setBulkStep('preview')}
            disabled={isBulkSubmitting || bulkDryRunConfirmed}
          >
            {t("csvUpload.dryRun.back")}
          </button>
          <label
            className="dry-run-confirmation-checkbox"
            htmlFor="batch-confirm-checkbox"
          >
            <input
              type="checkbox"
              id="batch-confirm-checkbox"
              className="dry-run-confirmation-checkbox__input"
              checked={bulkDryRunConfirmed}
              onChange={(e) => setBulkDryRunConfirmed(e.target.checked)}
            />
            <span>
              {t("csvUpload.dryRun.confirmationLabel", {
                count: validCount,
              })}
            </span>
          </label>
          <button
            type="button"
            className="btn btn-next dry-run-submit-btn"
            disabled={!isOnline || !bulkDryRunConfirmed || isBulkSubmitting || validCount === 0}
            onClick={() => handleBulkSubmit(bulkRows)}
            aria-busy={isBulkSubmitting}
          >
            {isBulkSubmitting
              ? t("csvUpload.dryRun.submitting")
              : t("csvUpload.dryRun.submitBtn", { count: validCount })}
          </button>
        </div>
      </>
    );
  };

  const handleBulkSubmit = async (rows: CsvRow[]) => {
    if (!isOnline) return;
    const validRows = rows.filter((r) => r.status === 'valid');
    if (validRows.length === 0) return;
    if (!wallet.connected) {
      addToast(t('createStream.validation.walletNotConnected'), 'error');
      return;
    }
    if (wallet.isNetworkMismatch) {
      addToast(
        t('createStream.validation.networkMismatch', {
          expected: wallet.expectedNetwork,
          actual: wallet.network?.toUpperCase() || '',
        }),
        'error',
      );
      return;
    }
    setIsBulkSubmitting(true);
    let successCount = 0;
    let failCount = 0;
    for (let i = 0; i < validRows.length; i++) {
      const row = validRows[i];
      addToast(`Submitting stream ${i + 1} of ${validRows.length}…`, 'info');
      try {
        const sender = wallet.address!;
        const amountStr = Math.floor(
          (parseCsvNumber(row.depositAmount) || 0) * 10_000_000,
        ).toString();
        const start = Math.floor(Date.now() / 1000);
        const end = start + Math.floor(parseCsvNumber(row.durationDays) * 86_400);
        await submitStream(sender, row.recipient.trim(), amountStr, start, end);
        successCount++;
      } catch {
        failCount++;
      }
    }
    setIsBulkSubmitting(false);
    if (failCount === 0) {
      addToast(`${successCount} of ${validRows.length} streams created successfully.`, 'success', {
        persist: { kind: 'stream-created' },
      });
      onDone?.();
      onClose();
    } else {
      addToast(
          `${successCount} of ${validRows.length} streams created. ${failCount} failed.`,
          'error',
          { timeout: 0, persist: { kind: 'transaction-failed' } },
        );
    }
  };

  return (
    <>
      <div className="modal-header">
        <div>
          <h2 id="create-stream-title">{t("createStream.title")}</h2>
          <p id="create-stream-description" className="modal-description">
            {bulkStep === 'upload'
              ? 'Upload a CSV file with recipient addresses and stream details.'
              : bulkStep === 'mapping'
                ? "We couldn't auto-detect all required columns. Map each required field to a column in your file."
                : `Reviewing ${bulkRows.length} stream${bulkRows.length !== 1 ? 's' : ''}`}
          </p>
        </div>
        <button
          type="button"
          className="close-button"
          onClick={onClose}
          disabled={isBulkSubmitting}
          aria-label={t("createStream.accessibility.closeLabel")}
        >
          <svg
            width="24"
            height="24"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M6 18L18 6M6 6l12 12"
            />
          </svg>
        </button>
      </div>

      {/* ── Bulk progress tracker ── */}
      <div className="progress-tracker">
        <div className="progress-line">
          <div
            className="progress-line-fill"
            style={{
              width: bulkStep === 'upload' ? '0%' : bulkStep === 'mapping' ? '50%' : '100%',
            }}
          />
        </div>
        {(['upload', 'mapping', 'preview'] as BulkStep[]).map((step, idx) => {
          const labels = ['Upload', 'Map columns', 'Review'];
          const isActive = bulkStep === step;
          const isPast =
            (step === 'upload' && (bulkStep === 'mapping' || bulkStep === 'preview')) ||
            (step === 'mapping' && bulkStep === 'preview');
          return (
            <div key={step} className={`step-item ${isActive ? 'active' : ''} ${isPast ? 'completed' : ''}`}>
              <div className="step-circle">
                {isPast ? (
                  <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                ) : idx + 1}
              </div>
              <div className="step-label">{labels[idx]}</div>
            </div>
          );
        })}
      </div>

      <div className="modal-body-scroll">
        <hr className="divider" />
        <div className="section-header">
          <h3>
            {bulkStep === 'upload' ? 'Upload recipient CSV'
              : bulkStep === 'mapping' ? 'Map your columns'
              : `Review ${bulkRows.length} stream${bulkRows.length !== 1 ? 's' : ''}`}
          </h3>
        </div>

        {bulkStep === 'upload' && (
          <CsvDropZone onParsed={handleBulkParsed} />
        )}

        {bulkStep === 'mapping' && bulkParseResult && (
          <ColumnMappingStep
            detectedHeaders={bulkParseResult.detectedHeaders}
            initialMapping={bulkMapping}
            onMappingConfirmed={handleBulkMappingConfirmed}
          />
        )}

        {bulkStep === 'preview' && (
          <PreviewValidateStep
            rows={bulkRows}
            onRowsChange={setBulkRows}
            onReview={handleBulkReview}
            onReplaceFile={handleBulkReplaceFile}
            isLoading={isBulkReparsing}
            error={bulkPreviewError}
            onRetry={() => {
              if (bulkMapping && Object.keys(bulkMapping).length > 0) {
                handleBulkMappingConfirmed(bulkMapping as ColumnMapping);
              }
            }}
          />
        )}

        {bulkStep === 'dryRun' && renderDryRunStep()}
      </div>

      {/* Bulk footer — hidden on preview step (PreviewValidateStep has its own) */}
      {bulkStep !== 'preview' && bulkStep !== 'dryRun' && (
        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-back"
            onClick={handleBulkBack}
            disabled={isBulkSubmitting}
          >
            {t("createStream.button.back")}
          </button>
          {bulkStep === 'upload' && (
            <button
              type="button"
              className="btn btn-next"
              disabled={!bulkParseResult || Boolean(bulkParseResult.parseError)}
              onClick={() => {
                if (!bulkParseResult) return;
                if (bulkParseResult.headersMatch) {
                  setBulkRows(bulkParseResult.rows);
                  setBulkStep('preview');
                } else {
                  setBulkStep('mapping');
                }
              }}
            >
              {t("createStream.button.next")}
            </button>
          )}
        </div>
      )}
    </>
  );
}
