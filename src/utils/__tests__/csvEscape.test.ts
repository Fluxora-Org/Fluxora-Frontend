import { afterEach, describe, expect, it, vi } from "vitest";
import { escapeCsvCell, formatCsvRow, triggerBlobDownload } from "../csvEscape";

describe("escapeCsvCell", () => {
  it("leaves plain alphanumeric values unchanged", () => {
    expect(escapeCsvCell("stream-001")).toBe("stream-001");
    expect(escapeCsvCell("48000.125")).toBe("48000.125");
    expect(escapeCsvCell(42)).toBe("42");
  });

  it("returns empty string for null and undefined", () => {
    expect(escapeCsvCell(null)).toBe("");
    expect(escapeCsvCell(undefined)).toBe("");
  });

  it("neutralizes formula-leading characters (=, +, -, @, tab, CR)", () => {
    expect(escapeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(escapeCsvCell("+1+2")).toBe("'+1+2");
    expect(escapeCsvCell("-1+2")).toBe("'-1+2");
    expect(escapeCsvCell("@HYPERLINK(\"http://evil\")")).toBe(
      "\"'@HYPERLINK(\"\"http://evil\"\")\"",
    );
    expect(escapeCsvCell("\t=CMD()")).toBe("'\t=CMD()");
    expect(escapeCsvCell("\r=CMD()")).toBe("\"\'\r=CMD()\"");
  });

  it("neutralizes whitespace-padded formula payloads", () => {
    expect(escapeCsvCell("   =CMD|' /C calc'!A0")).toBe(
      "'   =CMD|' /C calc'!A0",
    );
    expect(escapeCsvCell(" +1+1")).toBe("' +1+1");
  });

  it("quotes cells containing commas, double quotes, or newlines per RFC 4180", () => {
    expect(escapeCsvCell('Stream, "special"')).toBe('"Stream, ""special"""');
    expect(escapeCsvCell("line1\nline2")).toBe('"line1\nline2"');
  });
});

describe("formatCsvRow", () => {
  it("joins escaped cells with commas", () => {
    expect(formatCsvRow(["id-1", "=1+1", 'a, "b"'])).toBe(
      'id-1,\'=1+1,"a, ""b"""',
    );
  });
});

describe("triggerBlobDownload", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("creates an object URL, clicks a download anchor, and revokes the URL", () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn().mockReturnValue("blob:export-test");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });

    const click = vi.fn();
    const anchor = { href: "", download: "", click } as unknown as HTMLAnchorElement;
    const realCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tag: string) => {
      if (tag === "a") return anchor;
      return realCreateElement(tag);
    });
    vi.spyOn(document.body, "appendChild").mockImplementation((node) => node);
    vi.spyOn(document.body, "removeChild").mockImplementation((node) => node);

    const blob = new Blob(["a,b\n1,2\n"], { type: "text/csv" });
    triggerBlobDownload(blob, "streams.csv");

    expect(createObjectURL).toHaveBeenCalledWith(blob);
    expect(anchor.href).toBe("blob:export-test");
    expect(anchor.download).toBe("streams.csv");
    expect(click).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:export-test");
    vi.useRealTimers();
  });
});
