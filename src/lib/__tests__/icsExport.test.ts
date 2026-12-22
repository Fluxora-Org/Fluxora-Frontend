import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildStreamIcs,
  buildStreamIcsFilename,
  downloadStreamIcs,
  escapeIcsText,
  foldIcsLine,
  formatIcsUtcDateTime,
} from "../icsExport";

const FIXED_STAMP = new Date("2026-06-01T12:00:00.000Z");
const utf8Encoder = new TextEncoder();

function unfoldIcs(ics: string): string[] {
  return ics
    .replace(/\r\n[ \t]/g, "")
    .split("\r\n")
    .filter(Boolean);
}

describe("icsExport coverage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps tabs and strips remaining control characters", () => {
    expect(escapeIcsText("A\tB\x0BC\x0CD\x1FE\x7F")).toBe("A\tBCDE");
    expect(escapeIcsText("line1\r\nline2\rline3\nline4")).toBe(
      "line1\\nline2\\nline3\\nline4",
    );
  });

  it("returns short and empty lines unchanged when folding", () => {
    expect(foldIcsLine("")).toBe("");
    expect(foldIcsLine("SUMMARY:short")).toBe("SUMMARY:short");
  });

  it("formats single-digit date parts with zero padding", () => {
    expect(formatIcsUtcDateTime(new Date("2026-01-02T03:04:05.000Z"))).toBe(
      "20260102T030405Z",
    );
  });

  it("sanitizes stream ids and falls back to a non-empty token", () => {
    expect(buildStreamIcsFilename("STR-001")).toBe("fluxora-stream-STR-001.ics");
    expect(buildStreamIcsFilename("../evil id")).toBe("fluxora-stream-evil-id.ics");
    expect(buildStreamIcsFilename("")).toBe("fluxora-stream-stream.ics");
    expect(buildStreamIcsFilename("!!!")).toBe("fluxora-stream-stream.ics");
    expect(buildStreamIcsFilename("--").length).toBeGreaterThan(0);
  });

  it("uses the current time as DTSTAMP when no dtStamp option is provided", () => {
    const ics = buildStreamIcs({
      id: "STR-001",
      name: "No Stamp",
      endDate: "2026-10-15",
    });
    const lines = unfoldIcs(ics);
    expect(lines.some((line) => /^DTSTAMP:\d{8}T\d{6}Z$/.test(line))).toBe(true);
  });

  it("throws for invalid DTSTAMP values", () => {
    const stream = { id: "STR-001", name: "Bad Stamp", endDate: "2026-10-15" };
    expect(() =>
      buildStreamIcs(stream, { dtStamp: new Date("not-a-date") }),
    ).toThrow(/DTSTAMP/i);
    expect(() =>
      buildStreamIcs(stream, { dtStamp: "not-a-date" as unknown as Date }),
    ).toThrow(/DTSTAMP/i);
  });

  it("omits invalid cliffs and optional description fields", () => {
    const ics = buildStreamIcs(
      {
        id: "STR-001",
        name: "No Cliff",
        endDate: "2026-10-15",
        cliffDate: "not-a-date",
      },
      { dtStamp: FIXED_STAMP },
    );
    const lines = unfoldIcs(ics);
    expect(lines.filter((line) => line === "BEGIN:VEVENT")).toHaveLength(1);
    expect(lines.some((line) => line.includes("-cliff@"))).toBe(false);
    expect(lines.some((line) => line.startsWith("DESCRIPTION:Fluxora stream end: No Cliff"))).toBe(
      true,
    );
    expect(lines.some((line) => line.includes("Recipient:"))).toBe(false);
    expect(lines.some((line) => line.includes("Asset:"))).toBe(false);
  });

  it("includes only the optional description fields that are present", () => {
    const withRecipient = buildStreamIcs(
      {
        id: "STR-001",
        name: "Recipient Only",
        endDate: "2026-10-15",
        recipientName: "Alice",
      },
      { dtStamp: FIXED_STAMP },
    );
    const recipientLines = unfoldIcs(withRecipient);
    expect(
      recipientLines.some((line) => line.includes("Recipient: Alice")),
    ).toBe(true);
    expect(recipientLines.some((line) => line.includes("Asset:"))).toBe(false);

    const withAsset = buildStreamIcs(
      {
        id: "STR-001",
        name: "Asset Only",
        endDate: "2026-10-15",
        asset: "USDC",
      },
      { dtStamp: FIXED_STAMP },
    );
    const assetLines = unfoldIcs(withAsset);
    expect(assetLines.some((line) => line.includes("Asset: USDC"))).toBe(true);
    expect(assetLines.some((line) => line.includes("Recipient:"))).toBe(false);
  });

  it("downloads an .ics file and revokes the object URL", () => {
    const createObjectURL = vi.fn((_blob: Blob) => "blob:fluxora-ics");
    const revokeObjectURL = vi.fn();
    const originalCreateDescriptor = Object.getOwnPropertyDescriptor(
      URL,
      "createObjectURL",
    );
    const originalRevokeDescriptor = Object.getOwnPropertyDescriptor(
      URL,
      "revokeObjectURL",
    );
    Object.defineProperty(URL, "createObjectURL", {
      value: createObjectURL,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(URL, "revokeObjectURL", {
      value: revokeObjectURL,
      configurable: true,
      writable: true,
    });

    let clickedDownload = "";
    let clickedHref = "";
    let linkStillInDom = true;
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedDownload = this.download;
        clickedHref = this.href;
        linkStillInDom = document.body.contains(this);
      });

    try {
      const withCliff = downloadStreamIcs(
        {
          id: "STR-001",
          name: "With Cliff",
          endDate: "2026-10-15",
          cliffDate: "2026-06-01",
        },
        { dtStamp: FIXED_STAMP },
      );
      expect(withCliff).toEqual({
        filename: "fluxora-stream-STR-001.ics",
        hasCliff: true,
      });
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(createObjectURL.mock.calls[0][0]).toBeInstanceOf(Blob);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:fluxora-ics");
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(clickedDownload).toBe("fluxora-stream-STR-001.ics");
      expect(clickedHref).toBe("blob:fluxora-ics");
      expect(linkStillInDom).toBe(true);
      expect(document.querySelectorAll("a[download]")).toHaveLength(0);

      clickSpy.mockClear();
      const withoutCliff = downloadStreamIcs({
        id: "STR-002",
        name: "No Cliff",
        endDate: "2026-10-15",
        cliffDate: "not-a-date",
      });
      expect(withoutCliff).toEqual({
        filename: "fluxora-stream-STR-002.ics",
        hasCliff: false,
      });
      expect(createObjectURL).toHaveBeenCalledTimes(2);
      expect(revokeObjectURL).toHaveBeenCalledTimes(2);
      expect(clickSpy).toHaveBeenCalledTimes(1);
      expect(document.querySelectorAll("a[download]")).toHaveLength(0);
      expect(utf8Encoder.encode(clickedDownload).length).toBeGreaterThan(0);
    } finally {
      if (originalCreateDescriptor) {
        Object.defineProperty(URL, "createObjectURL", originalCreateDescriptor);
      } else {
        delete (URL as unknown as Record<string, unknown>).createObjectURL;
      }
      if (originalRevokeDescriptor) {
        Object.defineProperty(URL, "revokeObjectURL", originalRevokeDescriptor);
      } else {
        delete (URL as unknown as Record<string, unknown>).revokeObjectURL;
      }
    }
  });
});
