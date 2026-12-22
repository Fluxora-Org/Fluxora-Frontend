import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  ReactNode,
} from "react";
import { en } from "./en";
import { es } from "./es";
import { createPseudoLocale } from "./zx";

/**
 * Supported locales in the application.
 *
 * Note on CJK and composed-input locales:
 * Locale catalogs provide translated field labels and error messages, while IME composition
 * handling in components (Input.tsx, InputField.tsx) defers validation feedback and screen reader
 * announcements until `compositionend` is received. For detailed design specs and guidelines, see
 * `docs/IME_COMPOSITION_SUPPORT_SPEC.md`.
 */
export type Locale = "en" | "es" | "zx";

/**
 * The structure of the translation catalog, based on the English catalog.
 */
export type TranslationCatalog = typeof en;

/**
 * All valid translation keys, ensuring compile-time safety and preventing
 * untrusted dynamic lookups.
 */
export type TranslationKey = keyof TranslationCatalog;

/**
 * Derived keys that support pluralization by stripping '_one' and '_other' suffixes.
 */
export type PluralizableKey = {
  [K in TranslationKey]: K extends `${infer Base}_one`
    ? Base
    : K extends `${infer Base}_other`
      ? Base
      : never;
}[TranslationKey];

/**
 * Parameters for translation interpolation.
 */
export type TranslationParams = Record<string, string | number>;

export interface I18nContextType {
  /** The current active locale. */
  locale: Locale;
  /**
   * Retrieves the translated message for a given key, performs interpolation,
   * and handles pluralization. Parameters are substituted verbatim; React
   * escapes text content automatically when t() output is used as a JSX text
   * child, which is the only supported rendering contract.
   */
  t: (key: TranslationKey | PluralizableKey, params?: TranslationParams) => string;
  /** Changes the active locale. */
  changeLocale: (locale: Locale) => void;
}

const I18nContext = createContext<I18nContextType | undefined>(undefined);

/**
 * Escapes all regex-special characters in a string so it can be used safely
 * as a literal pattern inside `new RegExp(...)`.
 *
 * @param value The raw string to escape.
 * @returns The regex-escaped string.
 */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Helper function to escape HTML characters in user-provided values
 * to prevent XSS vulnerabilities if translations are rendered unsafely.
 *
 * @param value The raw string to escape.
 * @returns The HTML-escaped string.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Locales the end user can pick. `zx` is a dev/test pseudo-locale and is
 * intentionally excluded.
 */
export const SELECTABLE_LOCALES: ReadonlyArray<{ code: Locale; label: string }> = [
  { code: "en", label: "English" },
  { code: "es", label: "Español" },
];

const SUPPORTED_LOCALES: ReadonlySet<Locale> = new Set<Locale>(["en", "es", "zx"]);

/**
 * Spanish overrides merged over English. Both catalogs are static module
 * constants, so the merged catalog is built once at module load instead of on
 * every provider render.
 */
const SPANISH_CATALOG: TranslationCatalog = { ...en, ...es } as TranslationCatalog;

/**
 * Lazily built pseudo-locale catalog. `en` never changes at runtime, so the
 * ~546 transformed strings are computed at most once per page load and then
 * reused by every provider render.
 */
let pseudoCatalog: TranslationCatalog | null = null;

function getPseudoCatalog(): TranslationCatalog {
  if (!pseudoCatalog) {
    pseudoCatalog = createPseudoLocale(en);
  }
  return pseudoCatalog;
}

/**
 * Returns the catalog for a locale. The result is referentially stable for a
 * given locale, which is what keeps the context value stable.
 */
function getCatalog(locale: Locale): TranslationCatalog {
  switch (locale) {
    case "zx":
      return getPseudoCatalog();
    case "es":
      return SPANISH_CATALOG;
    default:
      return en;
  }
}

/** localStorage key used to persist the user-selected locale. */
export const LOCALE_STORAGE_KEY = "fluxora:locale";

function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && SUPPORTED_LOCALES.has(value as Locale);
}

/**
 * Resolve the initial locale: persisted value → navigator.language → "en".
 * Pseudo-locale `zx` is never auto-selected from `navigator.language`.
 */
function detectInitialLocale(explicitDefault: Locale): Locale {
  if (typeof window === "undefined") return explicitDefault;

  try {
    const stored = window.localStorage?.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(stored)) return stored;
  } catch {
    // Storage may be blocked (private mode, no site data). Fall through.
  }

  try {
    const nav = window.navigator?.language?.toLowerCase() ?? "";
    if (nav.startsWith("es")) return "es";
    if (nav.startsWith("en")) return "en";
  } catch {
    // Ignore — fall back to the explicit default.
  }

  return explicitDefault;
}

/**
 * Resolves a translation key to its corresponding message, handles fallback,
 * pluralization, and interpolates parameters.
 *
 * Parameters are substituted verbatim — HTML escaping is intentionally omitted
 * because all current consumers render the result as plain JSX text children
 * (e.g. `<p>{t("key", { name })}</p>`), and React already escapes text content
 * before writing to the DOM.  Calling escapeHtml here would cause double-escaping:
 * a value like "Acme & Co" would appear on-screen as "Acme &amp; Co".
 *
 * If a future consumer needs to use t() output inside dangerouslySetInnerHTML,
 * that call site is responsible for escaping the returned string — do not add
 * escaping back here.
 *
 * @param catalog The translation catalog to look up keys in.
 * @param key The translation key or a base pluralizable key.
 * @param params Optional parameters for interpolation and pluralization.
 * @returns The resolved and interpolated translation string.
 */
export function translate(
  catalog: TranslationCatalog,
  fallbackCatalog: TranslationCatalog,
  key: TranslationKey | PluralizableKey,
  params?: TranslationParams
): string {
  // Pluralization check: if params has 'count', look for pluralized keys
  let resolvedKey = key;
  if (params && typeof params.count === "number") {
    const suffix = params.count === 1 ? "_one" : "_other";
    const pluralKey = `${key}${suffix}` as TranslationKey;
    // Check if the plural key exists in the catalog
    if (pluralKey in catalog || pluralKey in fallbackCatalog) {
      resolvedKey = pluralKey;
    }
  }

  // Get value from current catalog, fallback to English catalog, and finally to the key itself
  const value: string = (catalog as any)[resolvedKey] || (fallbackCatalog as any)[resolvedKey];
  if (!value) {
    return resolvedKey;
  }

  // Interpolation — substitute params verbatim; see JSDoc for escaping rationale
  if (params) {
    let result = value;
    for (const [paramKey, paramValue] of Object.entries(params)) {
      // Escape regex-metacharacters in the param key so a caller-controlled key
      // such as "amount.usd" cannot widen the match or throw an invalid-pattern error.
      const escapedKey = escapeRegExp(paramKey);
      result = result.replace(new RegExp(`\\{${escapedKey}\\}`, "g"), String(paramValue));
    }
    return result;
  }

  return value;
}

interface I18nProviderProps {
  children: ReactNode;
  defaultLocale?: Locale;
}

/**
 * I18nProvider wraps the React application to provide a typed internationalization
 * context, offering access to current locale, locale switching, and translation function.
 *
 * @param props Component properties containing children and optional default locale.
 */
export function I18nProvider({ children, defaultLocale = "en" }: I18nProviderProps) {
  const [locale, setLocale] = useState<Locale>(() => detectInitialLocale(defaultLocale));

  // Keep `<html lang>` in sync and persist the choice. Running this in an
  // effect avoids touching `document` during SSR / test initialisation.
  useEffect(() => {
    if (typeof document !== "undefined") {
      document.documentElement.lang = locale;
    }
    try {
      window.localStorage?.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Storage may be blocked — the choice still applies for this session.
    }
  }, [locale]);

  // Active catalog selection. Memoised so the pseudo-locale transform / Spanish
  // spread runs only when the locale actually changes.
  const catalog = useMemo<TranslationCatalog>(() => getCatalog(locale), [locale]);

  const t = useCallback(
    (key: TranslationKey | PluralizableKey, params?: TranslationParams): string => {
      return translate(catalog, en, key, params);
    },
    [catalog],
  );

  const changeLocale = useCallback((newLocale: Locale) => {
    if (!isLocale(newLocale)) return;
    setLocale(newLocale);
  }, []);

  // Stable identity until the locale changes, so `useI18n()` consumers do not
  // re-render when an unrelated ancestor re-renders.
  const value = useMemo<I18nContextType>(
    () => ({ locale, t, changeLocale }),
    [locale, t, changeLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * Custom hook to access the typed internationalization context.
 *
 * @returns The i18n context containing locale, t() function, and changeLocale.
 * @throws Error if used outside of an I18nProvider.
 */
export function useI18n(): I18nContextType {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error("useI18n must be used within an I18nProvider");
  }
  return context;
}
