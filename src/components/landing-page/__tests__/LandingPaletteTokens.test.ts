import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

describe("landing sections use theme tokens (no Tailwind palette literals)", () => {
  const files = [
    path.resolve(__dirname, "../HeroSection.tsx"),
    path.resolve(__dirname, "../../ValuePropositionSection.tsx"),
  ];

  it("does not contain Tailwind palette color utility literals", () => {
    const palette = /\b(?:text|bg|border|from|to|via)-(?:slate|cyan|emerald|amber|red|green|blue|white|black)(?:-[0-9]{2,3})?(?:\/[0-9]+)?\b/g;
    for (const file of files) {
      const src = fs.readFileSync(file, "utf8");
      const matches = src.match(palette) ?? [];
      expect(matches, `${path.basename(file)} contains palette literals: ${matches.join(", ")}`).toEqual([]);
    }
  });
});
