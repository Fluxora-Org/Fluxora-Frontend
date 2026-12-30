import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { en } from "../../../i18n/en";
import { adaptBackendStream, type BackendStream } from "../../../lib/api/backendStream";
import {
  exportAllStreams,
  StreamsExportError,
  type ExportAllStreamsOptions,
} from "../../../lib/api/streamsExport";
import { triggerBlobDownload } from "../../../utils/csvEscape";
import { StreamExportPanel } from "../StreamExportPanel";

vi.mock("../../../i18n", () => ({
  useI18n: () => ({
    locale: "en",
    setLocale: vi.fn(),
    t: (key: string, params?: Record<string, string | number>) => {
      const template = (en as Record<string, string>)[key] ?? key;
      if (!params) return template;
      return template.replace(/\{(\w+)\}/g, (_, token: string) =>
        token in params ? String(params[token]) : `{${token}}`,
      );
    },
  }),
}));

vi.mock("../../../lib/api/streamsExport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../lib/api/streamsExport")>();
  return {
    ...actual,
    exportAllStreams: vi.fn(),
  };
});

vi.mock("../../../utils/csvEscape", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../utils/csvEscape")>();
  return {
    ...actual,
    triggerBlobDownload: vi.fn(),
  };
});

const SENDER = "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT";
const RECIPIENT = "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P";

function makeRecord(id: string) {
  const raw: BackendStream = {
    id,
    sender: SENDER,
    recipient: RECIPIENT,
    depositAmount: "1000.0000000",
    streamedAmount: "200.0000000",
    remainingAmount: "800.0000000",
    ratePerSecond: "0.001",
    startTime: 1768435200,
    endTime: 1792022400,
    status: "active",
  };
  const adapted = adaptBackendStream(raw);
  if (!adapted.ok) throw new Error(adapted.issues.join(", "));
  return { record: adapted.record, raw, rawLine: JSON.stringify(raw) };
}

async function readBlobText(blob: Blob): Promise<string> {
  if (typeof blob.text === "function") return blob.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

function renderPanel() {
  return render(<StreamExportPanel />);
}

describe("StreamExportPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders cleanly, keeps session API key out of browser storage, and passes axe", async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const { container } = renderPanel();

    expect(
      screen.getByRole("heading", { name: /full stream export/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /start export/i })).toBeDisabled();

    fireEvent.change(screen.getByLabelText(/export api key/i), {
      target: { value: "session-only-secret-key" },
    });
    expect(screen.getByRole("button", { name: /start export/i })).toBeEnabled();

    expect(setItemSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);

    const results = await axe(container);
    expect(results.violations).toEqual([]);
    setItemSpy.mockRestore();
  });

  it("shows live progress, supports cancellation while keeping cursor, and resumes to assemble a formula-safe CSV Blob", async () => {
    const s1 = makeRecord("=SUM(A1:A2)");
    const s2 = makeRecord("stream-2");
    const s3 = makeRecord("stream-3");

    let callIndex = 0;
    vi.mocked(exportAllStreams).mockImplementation(
      (opts: ExportAllStreamsOptions) => {
        callIndex += 1;
        if (callIndex === 1) {
          return new Promise((_resolve, reject) => {
            opts.onRecord(s1.record, {
              raw: s1.raw,
              rawLine: s1.rawLine,
              lineNumber: 1,
            });
            opts.onCursor?.("cursor-page-1");
            // Uncommitted record from page 2 before user cancels
            opts.onRecord(s2.record, {
              raw: s2.raw,
              rawLine: s2.rawLine,
              lineNumber: 3,
            });

            opts.signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          });
        }

        // Resumed call replays page 2 from cursor-page-1 and completes
        opts.onRecord(s2.record, {
          raw: s2.raw,
          rawLine: s2.rawLine,
          lineNumber: 1,
        });
        opts.onRecord(s3.record, {
          raw: s3.raw,
          rawLine: s3.rawLine,
          lineNumber: 2,
        });
        return Promise.resolve({
          recordCount: 2,
          lastCursor: "cursor-page-1",
          malformedCount: 0,
          completed: true,
        });
      },
    );

    renderPanel();

    // Choose CSV format and paste session API key
    fireEvent.click(screen.getByLabelText(/csv \(spreadsheet-safe\)/i));
    fireEvent.change(screen.getByLabelText(/export api key/i), {
      target: { value: "flx_live_key" },
    });

    fireEvent.click(screen.getByRole("button", { name: /start export/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/2 records processed/i);
    });
    expect(screen.getByRole("status")).toHaveTextContent(/cursor-page-1/);

    // Cancel while exporting
    fireEvent.click(screen.getByRole("button", { name: /cancel export/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        /cancelled at 1 committed records/i,
      );
    });
    expect(
      screen.getByRole("button", { name: /resume from checkpoint/i }),
    ).toBeInTheDocument();

    // Resume from checkpoint
    fireEvent.click(
      screen.getByRole("button", { name: /resume from checkpoint/i }),
    );

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/export complete: 3 records/i);
    });

    expect(exportAllStreams).toHaveBeenCalledTimes(2);
    expect(exportAllStreams).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        resumeFrom: "cursor-page-1",
        auth: { type: "apiKey", apiKey: "flx_live_key" },
      }),
    );

    expect(triggerBlobDownload).toHaveBeenCalledTimes(1);
    const [blob, fileName] = vi.mocked(triggerBlobDownload).mock.calls[0]!;
    expect(fileName).toMatch(/\.csv$/);
    const csv = await readBlobText(blob);
    const rows = csv.trimEnd().split("\n");
    expect(rows).toHaveLength(4); // header + 3 unique records
    expect(rows[1]).toMatch(/^'=SUM\(A1:A2\),/);
    expect(rows[2]).toMatch(/^stream-2,/);
    expect(rows[3]).toMatch(/^stream-3,/);
  });

  it("shows resume button after a mid-stream network failure and completes NDJSON export without restarting", async () => {
    const s1 = makeRecord("str-page-1");
    const s2 = makeRecord("str-page-2");

    vi.mocked(exportAllStreams)
      .mockImplementationOnce(async (opts) => {
        opts.onRecord(s1.record, {
          raw: s1.raw,
          rawLine: s1.rawLine,
          lineNumber: 1,
        });
        opts.onCursor?.("cur-net-1");
        throw new StreamsExportError("Stream interrupted", "network", {
          lastCursor: "cur-net-1",
          recordsProcessed: 1,
        });
      })
      .mockImplementationOnce(async (opts) => {
        opts.onRecord(s2.record, {
          raw: s2.raw,
          rawLine: s2.rawLine,
          lineNumber: 1,
        });
        return {
          recordCount: 1,
          lastCursor: "cur-net-1",
          malformedCount: 0,
          completed: true,
        };
      });

    renderPanel();
    fireEvent.change(screen.getByLabelText(/export api key/i), {
      target: { value: "flx_key" },
    });
    fireEvent.click(screen.getByRole("button", { name: /start export/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/stream interrupted/i);
    });

    fireEvent.click(
      screen.getByRole("button", { name: /resume from checkpoint/i }),
    );

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(/export complete: 2 records/i);
    });

    expect(exportAllStreams).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ resumeFrom: "cur-net-1" }),
    );

    const [blob, fileName] = vi.mocked(triggerBlobDownload).mock.calls[0]!;
    expect(fileName).toMatch(/\.ndjson$/);
    const ndjson = await readBlobText(blob);
    expect(ndjson).toBe(`${s1.rawLine}\n${s2.rawLine}\n`);
  });

  it("clearly explains non-operator 403 Forbidden responses", async () => {
    vi.mocked(exportAllStreams).mockRejectedValueOnce(
      new StreamsExportError(
        "Access denied (403): non-operator caller lacks streams:read",
        "forbidden",
        { status: 403, requestId: "req-forbid-1" },
      ),
    );

    renderPanel();
    fireEvent.change(screen.getByLabelText(/export api key/i), {
      target: { value: "scoped-key" },
    });
    fireEvent.click(screen.getByRole("button", { name: /start export/i }));

    await waitFor(() => {
      const alert = screen.getByRole("alert");
      expect(alert).toHaveTextContent(/403 forbidden/i);
      expect(alert).toHaveTextContent(/streams:read/i);
      expect(alert).toHaveTextContent(/non-operator/i);
      expect(alert).toHaveTextContent(/req-forbid-1/);
    });
  });
});
