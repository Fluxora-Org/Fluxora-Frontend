import React, { useCallback, useEffect, useRef, useState } from "react";
import "./CsvDropZone.css";
import type { UploadZoneState } from "./types";
import {
  buildTemplateCsv,
  MAX_CSV_FILE_SIZE_LABEL,
  MAX_CSV_ROWS,
} from './csvParser';

import { validateCsvFile } from './csvFileValidation';
import { CsvParseCancelledError, parseCsvAsync } from './csvParseClient';
import type { CsvParseTask, CsvProgressPayload } from './csvParseClient';
import type { ParseResult } from './types';
import { ValidationMessage } from '../ValidationMessage';
import { useI18n } from '../../i18n';

export interface CsvDropZoneProps {
  /** Called when a file has been successfully read. */
  onParsed: (result: ParseResult, fileName: string, rawText: string) => void;
}

/**
 * CsvDropZone — drag-and-drop / click-to-browse CSV upload zone.
 *
 * Accessibility:
 * - The zone is a `<label>` wrapping a visually-hidden `<input type="file">`.
 *   This gives it a native visible label and means keyboard users can press
 *   Enter/Space to open the file picker without any extra JS.
 * - An `aria-live="polite"` region announces parse status to screen readers.
 * - The drop zone itself exposes `role="button"` so AT treats it as interactive.
 */
export const CsvDropZone: React.FC<CsvDropZoneProps> = ({ onParsed }) => {
  const { t } = useI18n();
  const [zoneState, setZoneState] = useState<UploadZoneState>("empty");
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsedFileName, setParsedFileName] = useState<string | null>(null);
  const [parsedRowCount, setParsedRowCount] = useState<number>(0);
  const [parseProgress, setParseProgress] = useState<CsvProgressPayload | null>(
    null,
  );
  const inputRef = useRef<HTMLInputElement>(null);
  // Tracks the in-flight worker parse so a new file selection (or unmount)
  // can abort it cleanly instead of letting it finish and clobber state.
  const inFlightParseRef = useRef<CsvParseTask | null>(null);

  useEffect(() => {
    return () => {
      inFlightParseRef.current?.cancel();
    };
  }, []);
  const zoneRef = useRef<HTMLLabelElement>(null);

  /**
   * Restore keyboard/screen-reader focus to the drop zone after a rejection or
   * after a cancel so the user can retry from a stable, announced control.
   */
  const restoreZoneFocus = useCallback(() => {
    window.requestAnimationFrame(() => zoneRef.current?.focus());
  }, []);

  /**
   * Record a rejection: surface the message in the live region + visible
   * error, and return focus to the drop zone for retryability.
   */
  const reject = useCallback(
    (message: string) => {
      setZoneState("parse-error");
      setParseError(message);
      setParseProgress(null);
      restoreZoneFocus();
    },
    [restoreZoneFocus],
  );

  const translateParseError = useCallback(
    (message: string): string => {
      if (message === "The CSV file has no data rows.") {
        return t("csvUpload.upload.errorEmpty");
      }
      if (message.startsWith("File is too large. Maximum size is ")) {
        return t("csvUpload.upload.errorSize", {
          maxSize: MAX_CSV_FILE_SIZE_LABEL,
        });
      }
      const tooManyRows = /^This CSV has (\d+) rows\. Maximum is \d+\.$/.exec(
        message,
      );
      if (tooManyRows) {
        return t("csvUpload.upload.errorTooLarge", {
          rowCount: tooManyRows[1]!,
          max: MAX_CSV_ROWS,
        });
      }
      return message;
    },
    [t],
  );

  const processFile = useCallback(
    async (file: File) => {
      // Validate type and size from cheap metadata BEFORE reading contents, so
      // an arbitrary large or wrong-type file never gets buffered into memory.
      const validation = validateCsvFile(file);
      if (!validation.ok) {
        const message =
          validation.reason === "unsupported-type"
            ? t("csvUpload.upload.errorType")
            : validation.reason === "too-large"
              ? t("csvUpload.upload.errorSize", {
                  maxSize: MAX_CSV_FILE_SIZE_LABEL,
                })
              : validation.message;
        reject(message);
        return;
      }

      // Abort any parse still in flight before starting a new one.
      inFlightParseRef.current?.cancel();

      setZoneState("parsing");
      setParseError(null);
      setParseProgress(null);

      let task: CsvParseTask | null = null;
      try {
        const text = await file.text();
        // Parsing/validation runs on a dedicated Web Worker so the UI stays
        // responsive while large files are processed.
        task = parseCsvAsync(text, undefined, (progress) => {
          setParseProgress(progress);
        });
        inFlightParseRef.current = task;
        const result = await task.promise;

        if (result.parseError) {
          reject(translateParseError(result.parseError));
          return;
        }

        const rowCount = result.rows.length || 0;
        setParsedFileName(file.name);
        setParsedRowCount(rowCount);
        setZoneState("parsed");
        onParsed(result, file.name, text);
      } catch (err) {
        // A cancelled parse is expected (new file selected / unmount); leave
        // the zone in its current state without surfacing an error.
        if (err instanceof CsvParseCancelledError) return;
        setZoneState("parse-error");
        setParseError(t("csvUpload.upload.errorRead"));
      } finally {
        if (task && inFlightParseRef.current === task) {
          inFlightParseRef.current = null;
        }
      }
    },
    [onParsed, reject, t, translateParseError],
  );

  // ── Drag handlers ──────────────────────────────────────────────────────────
  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setZoneState("dragging-over");
  }, []);

  const onDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setZoneState((prev) => (prev === "dragging-over" ? "empty" : prev));
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const files = e.dataTransfer.files;
      if (!files || files.length === 0) {
        setZoneState("empty");
        return;
      }
      // Explicit single-file contract: reject multi-file drops.
      if (files.length > 1) {
        reject(t("csvUpload.upload.errorMultiple"));
        return;
      }
      void processFile(files[0]!);
    },
    [processFile, reject, t],
  );

  const onFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (files && files.length > 1) {
        reject(t("csvUpload.upload.errorMultiple"));
        e.target.value = "";
        return;
      }
      if (files && files.length === 1) {
        void processFile(files[0]!);
      } else {
        // Cancel (or cleared selection): return focus to the drop zone.
        restoreZoneFocus();
      }
      // Reset so re-selecting the same file triggers onChange
      e.target.value = "";
    },
    [processFile, reject, restoreZoneFocus, t],
  );

  // ── Template download ──────────────────────────────────────────────────────
  const handleTemplateDownload = useCallback(() => {
    const csv = buildTemplateCsv();
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fluxora-streams-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  // ── Derived state ──────────────────────────────────────────────────────────
  const zoneClass = ["csv-drop-zone", `csv-drop-zone--${zoneState}`].join(" ");

  const statusMessage = (() => {
    if (zoneState === "parsing") {
      if (parseProgress && parseProgress.totalRows > 0) {
        return t("csvUpload.upload.parsingProgress", {
          processed: parseProgress.processedRows,
          total: parseProgress.totalRows,
          percent: parseProgress.percent,
        });
      }
      return t("csvUpload.upload.parsing");
    }
    if (zoneState === "parse-error" && parseError) return parseError;
    if (zoneState === "parsed" && parsedFileName) {
      return t("csvUpload.upload.success", {
        count: parsedRowCount,
        fileName: parsedFileName,
        rowCount: parsedRowCount,
      });
    }
    if (zoneState === "dragging-over") return t("csvUpload.upload.dropToUpload");
    return "";
  })();

  return (
    <div className="csv-drop-zone-wrapper">
      {/* ── Drop zone label ── */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <label
        ref={zoneRef}
        htmlFor="csv-file-input"
        className={zoneClass}
        aria-label={t("csvUpload.upload.zoneAriaLabel")}
        tabIndex={0}
        aria-describedby={
          zoneState === "parse-error" && parseError
            ? "csv-upload-status csv-upload-error"
            : "csv-upload-status"
        }
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {/* Upload icon */}
        <span className="csv-drop-zone__icon" aria-hidden="true">
          {zoneState === "parsing" ? (
            <svg
              className="csv-drop-zone__spinner"
              width="32"
              height="32"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="10" strokeOpacity="0.2" />
              <path d="M12 2a10 10 0 0 1 10 10" strokeLinecap="round" />
            </svg>
          ) : zoneState === "parsed" ? (
            <svg
              width="32"
              height="32"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="10" />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 12l2 2 4-4"
              />
            </svg>
          ) : zoneState === "parse-error" ? (
            <svg
              width="32"
              height="32"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2"
            >
              <circle cx="12" cy="12" r="10" />
              <path d="M12 8v4" strokeLinecap="round" />
              <circle cx="12" cy="16" r="1" fill="currentColor" />
            </svg>
          ) : (
            <svg
              width="32"
              height="32"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="1.5"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 16V4m0 0L8 8m4-4l4 4M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2"
              />
            </svg>
          )}
        </span>

        {zoneState !== "parsing" && (
          <span className="csv-drop-zone__heading">
            {zoneState === "dragging-over"
              ? t("csvUpload.upload.dropToUpload")
              : zoneState === "parsed"
                ? t("csvUpload.upload.fileUploaded")
                : t("csvUpload.upload.dropzone")}
          </span>
        )}

        {zoneState === "parsing" && (
          <>
            <span className="csv-drop-zone__heading">
              {parseProgress && parseProgress.totalRows > 0
                ? t("csvUpload.upload.parsingPercent", {
                    percent: parseProgress.percent,
                  })
                : t("csvUpload.upload.parsing")}
            </span>
            <div
              role="progressbar"
              aria-label={t("csvUpload.upload.parsingProgressAria")}
              aria-valuenow={parseProgress ? parseProgress.percent : 0}
              aria-valuemin={0}
              aria-valuemax={100}
              className="csv-drop-zone__progress-bar"
            >
              <div
                className="csv-drop-zone__progress-fill"
                style={{
                  width: `${parseProgress ? parseProgress.percent : 0}%`,
                }}
              />
            </div>
            {parseProgress && parseProgress.totalRows > 0 && (
              <span className="csv-drop-zone__subtext">
                {t("csvUpload.upload.rowsProgress", {
                  processed: parseProgress.processedRows,
                  total: parseProgress.totalRows,
                })}
              </span>
            )}
          </>
        )}

        {zoneState !== "dragging-over" &&
          zoneState !== "parsing" &&
          zoneState !== "parsed" &&
          zoneState !== "parse-error" && (
            <span className="csv-drop-zone__subtext">
              {t("csvUpload.upload.browse")}
            </span>
          )}

        {zoneState !== "parsing" && zoneState !== "dragging-over" && (
          <span className="csv-drop-zone__hint">
            {t("csvUpload.upload.accepts", { max: MAX_CSV_ROWS })} ·{" "}
            {MAX_CSV_FILE_SIZE_LABEL}
          </span>
        )}
      </label>

      {/* Visually hidden file input */}
      <input
        ref={inputRef}
        id="csv-file-input"
        type="file"
        tabIndex={-1}
        accept=".csv,text/csv"
        className="sr-only"
        aria-label={t("csvUpload.upload.inputAriaLabel", { max: MAX_CSV_ROWS })}
        aria-describedby="csv-upload-status"
        onChange={onFileChange}
      />

      {/* ── Live status region (announced to screen readers) ── */}
      <div
        id="csv-upload-status"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="csv-drop-zone__live-region"
      >
        {statusMessage}
      </div>

      {/* Error shown below the zone as a ValidationMessage */}
      {zoneState === "parse-error" && parseError && (
        <ValidationMessage
          id="csv-upload-error"
          message={parseError}
          type="error"
        />
      )}

      {/* Success file info */}
      {zoneState === "parsed" && parsedFileName && (
        <ValidationMessage
          id="csv-upload-success"
          message={t("csvUpload.upload.success", {
            count: parsedRowCount,
            fileName: parsedFileName,
            rowCount: parsedRowCount,
          })}
          type="success"
        />
      )}

      {/* ── Template download link ── */}
      <div className="csv-drop-zone__template">
        <button
          type="button"
          className="csv-template-link"
          onClick={handleTemplateDownload}
          aria-label={t("csvUpload.upload.templateAriaLabel")}
        >
          <svg
            width="14"
            height="14"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 4v12m0 0l-4-4m4 4l4-4M4 20h16"
            />
          </svg>
          {t("csvUpload.upload.templateLink")}
        </button>
      </div>
    </div>
  );
};

export default CsvDropZone;
