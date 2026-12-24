import { useEffect, useState, type ReactNode } from "react";
import { config, IS_DEV } from "../lib/config";
import {
  checkApiVersion,
  SUPPORTED_API_VERSION_RANGE,
  subscribeToApiHeaderNotices,
  type ApiHeaderNotice,
} from "../lib/apiVersion";
import {
  getSafeExternalUrl,
  SAFE_EXTERNAL_LINK_ATTRIBUTES,
} from "../lib/safeExternalUrl";

interface ApiVersionGuardProps {
  children?: ReactNode;
}

function DeprecationNotice({
  notice,
  onDismiss,
}: {
  notice: ApiHeaderNotice;
  onDismiss: () => void;
}) {
  const safeLink = getSafeExternalUrl(notice.link);
  return (
    <div
      role="status"
      className="fixed inset-x-4 top-4 z-[99] mx-auto max-w-2xl rounded-xl border border-cyan-400/40 bg-slate-950/95 p-4 text-cyan-100 shadow-2xl"
    >
      <p className="font-semibold">API deprecation notice (dev only)</p>
      <p className="mt-1 text-sm text-cyan-100/85">
        The backend marked {notice.route} as deprecated
        {notice.sunset
          ? ` and will remove it on ${notice.sunset.toUTCString()}`
          : ""}
        . Check the console log for details and plan a migration.
      </p>
      {safeLink ? (
        <a
          href={safeLink}
          {...SAFE_EXTERNAL_LINK_ATTRIBUTES}
          className="mt-2 inline-block text-sm underline"
        >
          Migration guide
        </a>
      ) : null}
      <button
        type="button"
        className="ml-3 rounded-lg bg-cyan-300 px-3 py-2 text-sm font-semibold text-slate-950"
        onClick={onDismiss}
      >
        Dismiss notice
      </button>
    </div>
  );
}

export default function ApiVersionGuard({ children }: ApiVersionGuardProps = {}) {
  const [incompatible, setIncompatible] = useState(false);
  const [notices, setNotices] = useState<ApiHeaderNotice[]>([]);

  useEffect(() => {
    if (!config.apiUrl || config.useMocks) return;
    let active = true;
    void checkApiVersion(config.apiUrl)
      .then((result) => {
        if (active && result.status === "incompatible") setIncompatible(true);
      })
      .catch(() => {
        // Transient network failures or outages do not trigger an incompatibility alert
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToApiHeaderNotices((notice) => {
      if (notice.kind === "unsupported-version") {
        // The backend answered with a contract this frontend cannot consume.
        setIncompatible(true);
        return;
      }
      // Deprecation / sunset notices are surfaced only while developing.
      if (!IS_DEV) return;
      setNotices((prev) =>
        prev.some(
          (existing) =>
            existing.kind === notice.kind && existing.route === notice.route,
        )
          ? prev
          : [...prev, notice],
      );
    });
    return unsubscribe;
  }, []);

  if (incompatible) {
    return (
      <div
        role="alert"
        className="fixed inset-x-4 top-4 z-[100] mx-auto max-w-2xl rounded-xl border border-amber-400/40 bg-amber-950/95 p-4 text-amber-100 shadow-2xl"
      >
        <p className="font-semibold">Fluxora needs an API update</p>
        <p className="mt-1 text-sm text-amber-100/85">
          This frontend supports backend API version {SUPPORTED_API_VERSION_RANGE},
          but the configured backend returned an unrecognized version. Reload to
          try again, or ask the maintainer to deploy a compatible API.
        </p>
        <button
          type="button"
          className="mt-3 rounded-lg bg-amber-300 px-3 py-2 text-sm font-semibold text-amber-950"
          onClick={() => window.location.reload()}
        >
          Reload Fluxora
        </button>
      </div>
    );
  }

  if (notices.length === 0) {
    return children ? <>{children}</> : null;
  }

  return (
    <>
      {children}
      {notices.map((notice) => (
        <DeprecationNotice
          key={`${notice.kind}:${notice.route}`}
          notice={notice}
          onDismiss={() =>
            setNotices((prev) =>
              prev.filter(
                (existing) =>
                  !(
                    existing.kind === notice.kind &&
                    existing.route === notice.route
                  ),
              ),
            )
          }
        />
      ))}
    </>
  );
}
