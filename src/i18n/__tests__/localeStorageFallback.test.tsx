import { describe, it, expect, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";

vi.unmock("../index");

import { I18nProvider, useI18n } from "../index";
import {
  LOCALE_STORAGE_KEY,
  removeBrowserStorage,
} from "../../lib/browserStorage";

function LocaleProbe() {
  const { locale, changeLocale } = useI18n();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <button type="button" onClick={() => changeLocale("es")}>
        set-es
      </button>
    </div>
  );
}

describe("locale preference fallback", () => {
  it("survives a throwing setItem within the session", () => {
    const setItemSpy = vi
      .spyOn(localStorage, "setItem")
      .mockImplementation(() => {
        throw new DOMException("Storage blocked", "SecurityError");
      });

    try {
      const first = render(
        <I18nProvider defaultLocale="en">
          <LocaleProbe />
        </I18nProvider>,
      );

      act(() => {
        screen.getByRole("button", { name: "set-es" }).click();
      });
      expect(screen.getByTestId("locale").textContent).toBe("es");

      first.unmount();

      render(
        <I18nProvider defaultLocale="en">
          <LocaleProbe />
        </I18nProvider>,
      );
      expect(screen.getByTestId("locale").textContent).toBe("es");
    } finally {
      setItemSpy.mockRestore();
      removeBrowserStorage(LOCALE_STORAGE_KEY, localStorage);
    }
  });
});
