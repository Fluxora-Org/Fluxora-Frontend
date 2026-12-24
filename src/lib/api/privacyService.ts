import { backendFetchJson } from "./backendFetch";

export interface PrivacyConsent {
  address: string;
  analytics_optout: boolean;
  marketing_optout: boolean;
  biometric_processing_consent: boolean;
}

export interface PrivacyPolicy {
  title?: string;
  version?: string;
  text: string;
  [key: string]: unknown;
}

export interface PrivacyRetention {
  [key: string]: unknown;
}

const consentCache = new Map<string, PrivacyConsent>();

function validateConsent(value: unknown, address: string): PrivacyConsent {
  const record =
    value && typeof value === "object"
      ? (value as Record<string, unknown>)
      : {};
  return {
    address,
    analytics_optout: record.analytics_optout === true,
    marketing_optout: record.marketing_optout === true,
    biometric_processing_consent: record.biometric_processing_consent === true,
  };
}

export function getCachedPrivacyConsent(
  address: string | null | undefined,
): PrivacyConsent | null {
  return address ? (consentCache.get(address) ?? null) : null;
}

export async function getPrivacyConsent(
  address: string,
  signal?: AbortSignal,
): Promise<PrivacyConsent> {
  const cached = consentCache.get(address);
  if (cached) return cached;
  const response = await backendFetchJson<unknown>(
    `/api/privacy/consent/${encodeURIComponent(address)}`,
    { signal },
  );
  const consent = validateConsent(response, address);
  consentCache.set(address, consent);
  window.dispatchEvent(
    new CustomEvent("fluxora:privacy-consent", { detail: consent }),
  );
  return consent;
}

export async function putPrivacyConsent(
  consent: PrivacyConsent,
  signal?: AbortSignal,
): Promise<PrivacyConsent> {
  const response = await backendFetchJson<unknown>("/api/privacy/consent", {
    method: "PUT",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(consent),
  });
  const next = validateConsent(response, consent.address);
  consentCache.set(consent.address, next);
  window.dispatchEvent(
    new CustomEvent("fluxora:privacy-consent", { detail: next }),
  );
  return next;
}

export function clearPrivacyConsent(address?: string): void {
  if (address) consentCache.delete(address);
  else consentCache.clear();
}

export function getPrivacyPolicy(): Promise<PrivacyPolicy> {
  return backendFetchJson<PrivacyPolicy>("/api/privacy/policy");
}

export function getPrivacyRetention(): Promise<PrivacyRetention> {
  return backendFetchJson<PrivacyRetention>("/api/privacy/retention");
}
