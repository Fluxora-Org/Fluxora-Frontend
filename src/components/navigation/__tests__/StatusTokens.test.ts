import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("status components use --status-* tokens", () => {
  const files = [
    path.resolve(__dirname, "../WalletStatus.tsx"),
    path.resolve(__dirname, "../../receipt/TransactionReceiptPreview.tsx"),
  ];

  it("does not contain hardcoded Tailwind status palette literals", () => {
    const palette = /\b(?:text|bg|border)-(?:red|emerald|amber|green)(?:-[0-9]{2,3})?(?:\/[0-9]+)?\b/g;
    for (const file of files) {
      const src = fs.readFileSync(file, "utf8");
      const matches = src.match(palette) ?? [];
      expect(matches, `${path.basename(file)} contains status palette literals: ${matches.join(", ")}`).toEqual([]);
    }
  });

  it("references --status-* tokens", () => {
    for (const file of files) {
      const src = fs.readFileSync(file, "utf8");
      expect(src).toMatch(/--status-(success|error|warning)/);
    }
  });
});
