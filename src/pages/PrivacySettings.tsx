import { useEffect, useState } from "react";
import { useWallet } from "../components/wallet-connect/Walletcontext";
import {
  getPrivacyConsent,
  getPrivacyPolicy,
  getPrivacyRetention,
  putPrivacyConsent,
  type PrivacyConsent,
} from "../lib/api/privacyService";

export default function PrivacySettings() {
  const wallet = useWallet();
  const [consent, setConsent] = useState<PrivacyConsent | null>(null);
  const [policy, setPolicy] = useState<string>("");
  const [retention, setRetention] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!wallet.address) return;
    const controller = new AbortController();
    setError(null);
    void Promise.all([
      getPrivacyConsent(wallet.address, controller.signal),
      getPrivacyPolicy(),
      getPrivacyRetention(),
    ])
      .then(([next, nextPolicy, nextRetention]) => {
        setConsent(next);
        setPolicy(
          typeof nextPolicy.text === "string"
            ? nextPolicy.text
            : JSON.stringify(nextPolicy),
        );
        setRetention(nextRetention);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(
            cause instanceof Error
              ? cause.message
              : "Privacy settings could not be loaded.",
          );
      });
    return () => controller.abort();
  }, [wallet.address]);

  const update = async (
    field: keyof Omit<PrivacyConsent, "address">,
    value: boolean,
  ) => {
    if (!consent) return;
    setSaving(true);
    try {
      setConsent(await putPrivacyConsent({ ...consent, [field]: value }));
    } catch (cause: unknown) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Privacy settings could not be saved.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (!consent)
    return (
      <main aria-busy="true">
        <h1>Privacy settings</h1>
        {error ? <p role="alert">{error}</p> : <p>Loading privacy settings…</p>}
      </main>
    );
  return (
    <main className="page-shell" aria-labelledby="privacy-heading">
      <h1 id="privacy-heading">Privacy settings</h1>
      <p>These choices apply only to the connected account.</p>
      {error && <p role="alert">{error}</p>}
      <fieldset disabled={saving}>
        <legend>Consent choices</legend>
        <label>
          <input
            type="checkbox"
            checked={!consent.analytics_optout}
            onChange={(event) =>
              void update("analytics_optout", !event.target.checked)
            }
          />{" "}
          Allow analytics and web-vitals reporting
        </label>
        <label>
          <input
            type="checkbox"
            checked={!consent.marketing_optout}
            onChange={(event) =>
              void update("marketing_optout", !event.target.checked)
            }
          />{" "}
          Allow marketing communications
        </label>
        <label>
          <input
            type="checkbox"
            checked={consent.biometric_processing_consent}
            onChange={(event) =>
              void update("biometric_processing_consent", event.target.checked)
            }
          />{" "}
          Allow biometric processing for recipient unlock
        </label>
      </fieldset>
      <section>
        <h2>Privacy policy</h2>
        <p>{policy}</p>
      </section>
      <section>
        <h2>Retention schedule</h2>
        <pre>{JSON.stringify(retention, null, 2)}</pre>
      </section>
    </main>
  );
}
