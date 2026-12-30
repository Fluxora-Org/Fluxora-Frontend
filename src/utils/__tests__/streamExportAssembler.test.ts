import { describe, expect, it } from "vitest";
import { adaptBackendStream, type BackendStream } from "../../lib/api/backendStream";
import {
  STREAM_EXPORT_CSV_HEADERS,
  StreamExportAssembler,
} from "../streamExportAssembler";

const SENDER = "GAJSINKGK5UHTCU3VS645X7QAEJCGNCFKZTXRCM2VO6M3XXPAAISFPVT";
const RECIPIENT = "GAJCGNCFKZTXRCM2VO6M3XXPAAISEM2EKVTHPCEZVK54ZXPO74ICCA3P";

function makeRawStream(id: string, overrides: Partial<BackendStream> = {}): BackendStream {
  return {
    id,
    sender: SENDER,
    recipient: RECIPIENT,
    depositAmount: "1000.0000000",
    streamedAmount: "250.0000000",
    remainingAmount: "750.0000000",
    ratePerSecond: "0.001",
    startTime: 1768435200,
    endTime: 1792022400,
    status: "active",
    ...overrides,
  };
}

function adaptOrThrow(raw: BackendStream) {
  const result = adaptBackendStream(raw);
  if (!result.ok) {
    throw new Error(`Unexpected fixture failure: ${result.issues.join(", ")}`);
  }
  return result.record;
}

async function readBlobText(blob: Blob): Promise<string> {
  if (typeof blob.text === "function") {
    return blob.text();
  }
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe("StreamExportAssembler", () => {
  it("writes CSV chunks into bounded Blob parts rather than one concatenated string", async () => {
    const assembler = new StreamExportAssembler({
      format: "csv",
      maxLinesPerPart: 5,
    });

    for (let i = 0; i < 23; i += 1) {
      const raw = makeRawStream(`stream-${i}`);
      assembler.appendRecord(adaptOrThrow(raw), raw);
    }

    // Header part (1) + 4 full batches of 5 (4) before final flush = 5 parts already
    expect(assembler.getPartCount()).toBe(5);
    for (const part of assembler.getParts()) {
      expect(ArrayBuffer.isView(part)).toBe(true);
    }

    const blob = assembler.toBlob();
    // Final flush adds the remaining 3 records as a 6th bounded part
    expect(assembler.getPartCount()).toBe(6);
    expect(blob.type).toContain("text/csv");

    const text = await readBlobText(blob);
    const lines = text.trimEnd().split("\n");
    expect(lines[0]).toBe(STREAM_EXPORT_CSV_HEADERS.join(","));
    expect(lines).toHaveLength(24);
    expect(lines[1]).toContain("stream-0");
    expect(lines[23]).toContain("stream-22");
  });

  it("escapes formula-leading values in CSV output", async () => {
    const assembler = new StreamExportAssembler({ format: "csv" });
    const dangerousIds = [
      "=CMD|' /C calc'!A0",
      "+SUM(1,2)",
      "-2+3",
      "@HYPERLINK(\"https://evil.example\")",
    ];

    for (const id of dangerousIds) {
      const raw = makeRawStream(id);
      assembler.appendRecord(adaptOrThrow(raw), raw);
    }

    const text = await readBlobText(assembler.toBlob());
    const [, ...rows] = text.trimEnd().split("\n");
    expect(rows[0]).toMatch(/^'=CMD/);
    expect(rows[1]).toMatch(/^"'\+SUM/);
    expect(rows[2]).toMatch(/^'-2\+3/);
    expect(rows[3]).toMatch(/^"'@HYPERLINK/);
  });

  it("passes through validated raw NDJSON lines verbatim without adding a header", async () => {
    const assembler = new StreamExportAssembler({
      format: "ndjson",
      maxLinesPerPart: 2,
    });

    const raw1 = makeRawStream("str-1");
    const raw2 = makeRawStream("str-2");
    const raw3 = makeRawStream("str-3");
    const line1 = JSON.stringify({ ...raw1, extraMeta: "keep-me" });
    const line2 = JSON.stringify(raw2);
    const line3 = JSON.stringify(raw3);

    assembler.appendRecord(adaptOrThrow(raw1), raw1, line1);
    assembler.appendRecord(adaptOrThrow(raw2), raw2, line2);
    assembler.appendRecord(adaptOrThrow(raw3), raw3, line3);

    const blob = assembler.toBlob();
    expect(assembler.getPartCount()).toBe(2);
    expect(blob.type).toContain("application/x-ndjson");

    const text = await readBlobText(blob);
    expect(text).toBe(`${line1}\n${line2}\n${line3}\n`);
  });

  it("commits checkpoints and rolls back uncommitted mid-page rows cleanly for duplicate-free resume", async () => {
    const assembler = new StreamExportAssembler({
      format: "csv",
      maxLinesPerPart: 2,
    });

    // Page 1 (committed at cursor)
    for (const id of ["p1-a", "p1-b"]) {
      const raw = makeRawStream(id);
      assembler.appendRecord(adaptOrThrow(raw), raw);
    }
    assembler.commitCheckpoint();
    expect(assembler.getCommittedRecordCount()).toBe(2);

    // Page 2 starts, 3 records arrive (forcing a mid-page flush), then network drops before cursor
    for (const id of ["p2-a", "p2-b", "p2-c"]) {
      const raw = makeRawStream(id);
      assembler.appendRecord(adaptOrThrow(raw), raw);
    }
    expect(assembler.getRecordCount()).toBe(5);

    const discarded = assembler.rollbackUncommitted();
    expect(discarded).toBe(3);
    expect(assembler.getRecordCount()).toBe(2);
    expect(assembler.getCommittedRecordCount()).toBe(2);

    // Resume replays Page 2 cleanly and finishes
    for (const id of ["p2-a", "p2-b", "p2-c"]) {
      const raw = makeRawStream(id);
      assembler.appendRecord(adaptOrThrow(raw), raw);
    }

    const text = await readBlobText(assembler.toBlob());
    const lines = text.trimEnd().split("\n");
    // 1 header + 2 from page 1 + 3 from page 2 (zero duplicates, header written once)
    expect(lines).toHaveLength(6);
    expect(lines.map((l) => l.split(",")[0])).toEqual([
      "id",
      "p1-a",
      "p1-b",
      "p2-a",
      "p2-b",
      "p2-c",
    ]);
  });
});
