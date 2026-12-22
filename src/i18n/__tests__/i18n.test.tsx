import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";

vi.unmock("../index");

import {
  I18nProvider,
  LOCALE_STORAGE_KEY,
  translate,
  escapeHtml,
  useI18n,
} from "../index";
import { describe, it, expect, vi } from "vitest";
import { memo, useState } from "react";
import { fireEvent, render } from "@testing-library/react";

vi.unmock("../index");

import { I18nProvider, translate, escapeHtml, useI18n } from "../index";
import { en } from "../en";
import { es } from "../es";

describe("i18n translate helper", () => {
  it("resolves exact translation keys from catalog", () => {
    const result = translate(en, en, "createStream.title");
    expect(result).toBe("Create stream");
  });

  it("falls back to the key name if not found in the catalog", () => {
    const result = translate(en, en, "nonexistent.key" as any);
    expect(result).toBe("nonexistent.key");
  });

  it("interpolates parameters correctly", () => {
    const result = translate(en, en, "createStream.step3.rateValue", {
      accrualRate: "38.62",
    });
    expect(result).toBe("38.62 USDC per day");
  });

  it("does not HTML-escape params — special characters pass through verbatim for JSX text rendering", () => {
    // t() is only ever used as a plain JSX text child (e.g. <p>{t(...)}</p>).
    // React escapes text content itself, so escaping here would cause
    // double-escaping: "Acme & Co" would render as "Acme &amp; Co".
    const maliciousInput = "<script>alert('xss')</script> & \"quotes\"";
    const result = translate(en, en, "createStream.step3.rateValue", {
      accrualRate: maliciousInput,
    });
    expect(result).toBe(
      "<script>alert('xss')</script> & \"quotes\" USDC per day"
    );
  });

  it("interpolated & < > characters pass through as literal text, not HTML entities", () => {
    // Plain JSX rendering: React will display these characters correctly on-screen.
    // If t() escaped them, the screen would show "Acme &amp; Co &lt;10&gt;".
    const result = translate(en, en, "createStream.step3.rateValue", {
      accrualRate: "Acme & Co <10>",
    });
    expect(result).toBe("Acme & Co <10> USDC per day");
  });

  it("handles pluralization for day/days correctly based on count", () => {
    const singular = translate(en, en, "createStream.duration.day", { count: 1 });
    const plural = translate(en, en, "createStream.duration.day", { count: 7 });

    expect(singular).toBe("day");
    expect(plural).toBe("days");
  });

  it("handles pluralization for month/months correctly based on count", () => {
    const singular = translate(en, en, "createStream.duration.month", { count: 1 });
    const plural = translate(en, en, "createStream.duration.month", { count: 12 });

    expect(singular).toBe("month");
    expect(plural).toBe("months");
  });

  it("uses Intl plural rules for English, Spanish, and the pseudo-locale", () => {
    const spanishCatalog = { ...en, ...es };

    expect(translate(en, en, "createStream.duration.day", { count: 1 }, "en")).toBe(
      "day"
    );
    expect(
      translate(spanishCatalog, en, "createStream.duration.day", { count: 1 }, "es")
    ).toBe("día");
    expect(
      translate(spanishCatalog, en, "createStream.duration.day", { count: 2 }, "es")
    ).toBe("días");
    expect(translate(en, en, "createStream.duration.day", { count: 1 }, "zx")).toBe(
      "day"
    );
  });

  it("falls back to _other when the locale's _zero plural key is missing", () => {
    const result = translate(
      en,
      en,
      "createStream.duration.day",
      { count: 0 },
      "ar"
    );

    expect(result).toBe("days");
  });

  it("preserves an intentionally empty active-catalog plural translation", () => {
    const emptyTranslationCatalog = {
      ...en,
      "createStream.duration.day_one": "",
    };

    expect(
      translate(emptyTranslationCatalog, en, "createStream.duration.day", {
        count: 1,
      })
    ).toBe("");
  });
});

function LocaleProbe() {
  const { locale, t } = useI18n();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="title">{t("createStream.title")}</span>
    </div>
  );
}

describe("I18nProvider cross-tab locale sync", () => {
  afterEach(() => {
    window.localStorage.clear();
    document.documentElement.lang = "";
  });

  const dispatchLocaleChange = (newValue: string) => {
    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: LOCALE_STORAGE_KEY,
          newValue,
        }),
      );
    });
  };

  it("updates the locale, document lang and rendered text from a storage event", () => {
    render(
      <I18nProvider>
        <LocaleProbe />
      </I18nProvider>,
    );

    expect(screen.getByTestId("title")).toHaveTextContent("Create stream");
    expect(document.documentElement.lang).toBe("en");

    dispatchLocaleChange("es");

    expect(screen.getByTestId("locale")).toHaveTextContent("es");
    expect(screen.getByTestId("title")).toHaveTextContent("Crear flujo");
    expect(document.documentElement.lang).toBe("es");
  });

  it("ignores invalid values written by other tabs", () => {
    render(
      <I18nProvider>
        <LocaleProbe />
      </I18nProvider>,
    );

    dispatchLocaleChange("fr");
    dispatchLocaleChange("not-a-locale");

    expect(screen.getByTestId("locale")).toHaveTextContent("en");
    expect(screen.getByTestId("title")).toHaveTextContent("Create stream");
    expect(document.documentElement.lang).toBe("en");
  });

  it("ignores the dev-only zx locale from another tab", () => {
    render(
      <I18nProvider>
        <LocaleProbe />
      </I18nProvider>,
    );

    dispatchLocaleChange("zx");

    expect(screen.getByTestId("locale")).toHaveTextContent("en");
    expect(screen.getByTestId("title")).toHaveTextContent("Create stream");
    expect(document.documentElement.lang).toBe("en");
  });

  it("ignores unrelated storage keys", () => {
    render(
      <I18nProvider>
        <LocaleProbe />
      </I18nProvider>,
    );

    act(() => {
      window.dispatchEvent(
        new StorageEvent("storage", {
          key: "some-other-key",
          newValue: "es",
        }),
      );
    });

    expect(screen.getByTestId("locale")).toHaveTextContent("en");
  });

  it("removes the storage listener on unmount", () => {
    const { unmount } = render(
      <I18nProvider>
        <LocaleProbe />
      </I18nProvider>,
    );

    unmount();
    dispatchLocaleChange("es");

    expect(document.documentElement.lang).toBe("en");
  });
});

describe("escapeHtml utility", () => {
  it("escapes special HTML characters successfully", () => {
    expect(escapeHtml("&")).toBe("&amp;");
    expect(escapeHtml("<")).toBe("&lt;");
    expect(escapeHtml(">")).toBe("&gt;");
    expect(escapeHtml('"')).toBe("&quot;");
    expect(escapeHtml("'")).toBe("&#39;");
    expect(escapeHtml("hello & welcome <user>")).toBe("hello &amp; welcome &lt;user&gt;");
  });
});

describe("translate() with regex-metacharacter param keys", () => {
  // Use a catalog entry that contains an interpolation placeholder.
  // "createStream.step3.rateValue" -> "{accrualRate} USDC per day"
  // We'll build a minimal ad-hoc catalog so tests are not coupled to en.ts wording.

  const fakeCatalog = {
    ...en,
    // Override with a key whose placeholder uses a dot in the param name so we
    // can exercise the fix without depending on a real catalog entry that uses dots.
    "createStream.step3.rateValue": "{amount.usd} USDC per day",
  } as typeof en;

  it("interpolates a param key containing a dot (.) without throwing", () => {
    // Without the fix, new RegExp(`\\{amount.usd\\}`) would treat the dot as
    // "any character", so "{amountXusd}" would also match (over-matching).
    // With the fix it only replaces the literal placeholder {amount.usd}.
    const result = translate(fakeCatalog, en, "createStream.step3.rateValue", {
      "amount.usd": "42.00",
    });
    expect(result).toBe("42.00 USDC per day");
  });

  it("does NOT over-match when the param key contains a dot", () => {
    // Confirm the dot is treated as a literal: a placeholder spelled with
    // a different character in the same position should NOT be replaced.
    const template = { ...en, "createStream.step3.rateValue": "{amountXusd} vs {amount.usd}" } as typeof en;
    const result = translate(template, en, "createStream.step3.rateValue", {
      "amount.usd": "99.00",
    });
    // {amountXusd} should remain unreplaced; only the exact literal {amount.usd} is substituted.
    expect(result).toBe("{amountXusd} vs 99.00");
  });

  it("interpolates a param key containing other regex metacharacters without throwing", () => {
    const metacharKeys: Array<[string, string]> = [
      ["amount*total", "100"],
      ["amount+total", "200"],
      ["amount(total)", "300"],
      ["amount[0]", "400"],
      ["amount$value", "500"],
      ["amount^value", "600"],
    ];

    for (const [paramKey, paramValue] of metacharKeys) {
      const template = { ...en, "createStream.step3.rateValue": `{${paramKey}} USDC per day` } as typeof en;
      expect(() =>
        translate(template, en, "createStream.step3.rateValue", { [paramKey]: paramValue })
      ).not.toThrow();

      const result = translate(template, en, "createStream.step3.rateValue", { [paramKey]: paramValue });
      expect(result).toBe(`${paramValue} USDC per day`);
    }
  });
});

describe("I18nProvider render stability (#2308)", () => {
  it("keeps the context value stable across unrelated parent renders and re-renders on locale change", () => {
    let consumerRenders = 0;

    // memo() isolates the consumer from normal parent→child re-renders, so
    // any re-render it records must come from a context value change.
    const Consumer = memo(function Consumer() {
      const { locale, t } = useI18n();
      consumerRenders += 1;
      return (
        <span data-testid="consumer">
          {locale}:{t("createStream.title")}
        </span>
      );
    });

    function LocaleSwitcher() {
      const { changeLocale } = useI18n();
      return (
        <button data-testid="switch-locale" onClick={() => changeLocale("zx")}>
          switch
        </button>
      );
    }

    function Parent() {
      const [count, setCount] = useState(0);
      return (
        <I18nProvider defaultLocale="en">
          <button
            data-testid="bump-parent"
            onClick={() => setCount((value) => value + 1)}
          >
            {count}
          </button>
          <Consumer />
          <LocaleSwitcher />
        </I18nProvider>
      );
    }

    const { getByTestId } = render(<Parent />);

    expect(consumerRenders).toBe(1);
    expect(getByTestId("consumer").textContent).toBe("en:Create stream");

    // Re-rendering an ancestor with unrelated state must not re-render the
    // consumer, because the provider hands out the same context object.
    fireEvent.click(getByTestId("bump-parent"));
    fireEvent.click(getByTestId("bump-parent"));
    expect(consumerRenders).toBe(1);

    // Changing the locale must re-render consumers and use the new catalog.
    fireEvent.click(getByTestId("switch-locale"));
    expect(consumerRenders).toBe(2);
    expect(getByTestId("consumer").textContent).toContain("zx:");
    expect(getByTestId("consumer").textContent).not.toContain("Create stream");
  });
});
