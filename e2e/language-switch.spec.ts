import { expect, test } from "@playwright/test";

test.describe("language switching", () => {
  test("switches to Spanish and keeps the choice after reload and navigation", async ({
    page,
  }) => {
    await page.goto("/app", { waitUntil: "domcontentloaded" });

    const languagePicker = page.getByLabel("Language");
    await languagePicker.selectOption("es");

    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(languagePicker).toHaveValue("es");

    await page.reload({ waitUntil: "domcontentloaded" });

    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByLabel("Language")).toHaveValue("es");

    await page.goto("/app/streams", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { level: 1, name: "Flujos" }),
    ).toBeVisible();
  });
});

test.describe("browser locale detection", () => {
  test.use({ locale: "es-ES" });

  test("automatically selects Spanish when no locale is stored", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/app", { waitUntil: "domcontentloaded" });

    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.getByLabel("Language")).toHaveValue("es");

    await page.goto("/app/streams", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { level: 1, name: "Flujos" }),
    ).toBeVisible();
  });
});
