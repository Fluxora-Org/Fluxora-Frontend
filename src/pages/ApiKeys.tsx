import { useEffect, useState } from "react";
import { KeyRound, RotateCw, Trash2 } from "lucide-react";
import { MetaTags } from "../components/MetaTags";
import { ConfirmModal } from "../components/common/ConfirmModal";
import TruncatedReveal from "../components/common/TruncatedReveal";
import { useClipboard } from "../hooks/useClipboard";
import { useToast } from "../components/toast/ToastProvider";
import { useAdminKey } from "../context/AdminKeyContext";
import {
  AdminServiceError,
  createApiKey,
  listApiKeys,
  revokeApiKey,
  rotateApiKey,
  type AdminApiKey,
  type AdminApiKeySecret,
} from "../lib/api/adminService";

function formatDate(value?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function maskSecret(secret: string): string {
  if (secret.length <= 8) return "••••••••";
  return `${secret.slice(0, 4)}••••••••${secret.slice(-4)}`;
}

export default function ApiKeys() {
  const { adminKey, setAdminKey, clearAdminKey } = useAdminKey();
  const [adminKeyInput, setAdminKeyInput] = useState("");
  const [keys, setKeys] = useState<AdminApiKey[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [createError, setCreateError] = useState("");
  const [creating, setCreating] = useState(false);
  const [secretResult, setSecretResult] = useState<AdminApiKeySecret | null>(null);
  const [revealMasked, setRevealMasked] = useState(true);
  const [selectedKey, setSelectedKey] = useState<AdminApiKey | null>(null);
  const [confirmAction, setConfirmAction] = useState<"rotate" | "revoke" | null>(null);
  const [confirmStatus, setConfirmStatus] = useState<"idle" | "pending" | "success" | "error">("idle");
  const [confirmError, setConfirmError] = useState("");
  const { copy, status: clipboardStatus, reset: resetClipboard } = useClipboard();
  const { addToast } = useToast();

  const loadKeys = async () => {
    if (!adminKey) return;
    setLoading(true);
    setLoadError("");
    try {
      setKeys(await listApiKeys(adminKey));
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load API keys");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadKeys();
  }, [adminKey]);

  const closeSecret = () => {
    setSecretResult(null);
    setRevealMasked(true);
    resetClipboard();
  };

  const handleCreate = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setCreateError("Name is required.");
      return;
    }
    if (trimmed.length > 100) {
      setCreateError("Name must be 100 characters or fewer.");
      return;
    }
    setCreating(true);
    setCreateError("");
    try {
      const result = await createApiKey(adminKey, trimmed);
      setCreateOpen(false);
      setName("");
      setSecretResult(result);
      setRevealMasked(true);
      await loadKeys();
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : "Could not create API key");
    } finally {
      setCreating(false);
    }
  };

  const closeConfirm = () => {
    if (confirmStatus === "pending") return;
    setConfirmAction(null);
    setSelectedKey(null);
    setConfirmStatus("idle");
    setConfirmError("");
  };

  const handleConfirm = async () => {
    if (!selectedKey || !confirmAction) return;
    setConfirmStatus("pending");
    setConfirmError("");

    if (confirmAction === "rotate") {
      try {
        const result = await rotateApiKey(adminKey, selectedKey.id);
        setSecretResult(result);
        setRevealMasked(true);
        setConfirmStatus("success");
        await loadKeys();
      } catch (error) {
        setConfirmStatus("error");
        setConfirmError(error instanceof Error ? error.message : "Could not rotate API key");
      }
      return;
    }

    const previous = keys;
    setKeys((current) => current.filter((key) => key.id !== selectedKey.id));
    try {
      await revokeApiKey(adminKey, selectedKey.id);
      setConfirmStatus("success");
      addToast("API key revoked.", "success");
    } catch (error) {
      setKeys(previous);
      setConfirmStatus("error");
      setConfirmError(
        error instanceof AdminServiceError
          ? error.message
          : "Could not revoke API key",
      );
    }
  };

  if (!adminKey) {
    return (
      <>
        <MetaTags title="API Keys" />
        <section aria-labelledby="api-key-admin-heading" className="mx-auto max-w-2xl p-6">
          <h1 id="api-key-admin-heading" className="text-2xl font-bold text-[var(--text)]">
            Admin access
          </h1>
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            Enter the operator admin key for this browser session. It is kept only in memory.
          </p>
          <form
            className="mt-6 space-y-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5"
            onSubmit={(event) => {
              event.preventDefault();
              if (adminKeyInput.trim()) setAdminKey(adminKeyInput);
            }}
          >
            <label htmlFor="operator-admin-key" className="block text-sm font-medium text-[var(--text)]">
              Admin API key
            </label>
            <input
              id="operator-admin-key"
              type="password"
              autoComplete="off"
              value={adminKeyInput}
              onChange={(event) => setAdminKeyInput(event.target.value)}
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] px-3 py-2 text-[var(--text)]"
            />
            <button
              type="submit"
              disabled={!adminKeyInput.trim()}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50"
            >
              Continue
            </button>
          </form>
        </section>
      </>
    );
  }

  return (
    <>
      <MetaTags title="API Keys" />
      <section aria-labelledby="api-keys-heading" className="mx-auto max-w-6xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 id="api-keys-heading" className="text-2xl font-bold text-[var(--text)]">API Keys</h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              Create and manage integration credentials.
            </p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={clearAdminKey} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold text-[var(--text)]">
              Lock console
            </button>
            <button type="button" onClick={() => setCreateOpen(true)} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white">
              Create API key
            </button>
          </div>
        </div>

        {loadError && (
          <div role="alert" className="mt-5 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-700">
            {loadError}
          </div>
        )}

        {secretResult && (
          <div role="region" aria-label="New API key secret" className="mt-5 rounded-xl border border-[var(--accent)] bg-[var(--surface)] p-5">
            <h2 className="font-bold text-[var(--text)]">Save this secret now</h2>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">It will not be shown again after you close this panel.</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <TruncatedReveal fullValue={revealMasked ? maskSecret(secretResult.secret) : secretResult.secret}>
                <code className="rounded-md bg-[var(--surface-sunken)] px-3 py-2 text-sm">
                  {revealMasked ? maskSecret(secretResult.secret) : secretResult.secret}
                </code>
              </TruncatedReveal>
              <button type="button" onClick={() => setRevealMasked((value) => !value)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold text-[var(--text)]">
                {revealMasked ? "Reveal" : "Mask"}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const copied = await copy(secretResult.secret);
                  if (!copied) addToast("Clipboard access failed.", "error");
                }}
                className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-semibold text-[var(--text)]"
              >
                {clipboardStatus === "copied" ? "Copied" : "Copy"}
              </button>
              <button type="button" onClick={closeSecret} className="ml-auto rounded-lg px-3 py-2 text-sm font-semibold text-[var(--text-secondary)]">
                Close
              </button>
            </div>
            {clipboardStatus === "failed" && (
              <p role="alert" className="mt-3 text-sm text-red-600">Clipboard access failed. Copy the key manually or try again.</p>
            )}
          </div>
        )}

        <div className="mt-5 overflow-x-auto rounded-xl border border-[var(--border)]">
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">Operator API keys</caption>
            <thead className="bg-[var(--surface-sunken)]">
              <tr>
                <th scope="col" className="px-4 py-3 text-sm">Name</th>
                <th scope="col" className="px-4 py-3 text-sm">ID</th>
                <th scope="col" className="px-4 py-3 text-sm">Scopes</th>
                <th scope="col" className="px-4 py-3 text-sm">Active</th>
                <th scope="col" className="px-4 py-3 text-sm">Created</th>
                <th scope="col" className="px-4 py-3 text-sm">Rotated</th>
                <th scope="col" className="px-4 py-3 text-sm"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-sm text-[var(--text-secondary)]">Loading API keys…</td></tr>
              ) : keys.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-8 text-center text-sm text-[var(--text-secondary)]">No API keys.</td></tr>
              ) : keys.map((key) => (
                <tr key={key.id} className="border-t border-[var(--border)]">
                  <td className="px-4 py-3 text-sm font-semibold text-[var(--text)]">{key.name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-[var(--text-secondary)]">{key.id}</td>
                  <td className="px-4 py-3 text-sm">{key.scopes?.join(", ") || "—"}</td>
                  <td className="px-4 py-3 text-sm">{key.active === undefined ? "—" : key.active ? "Yes" : "No"}</td>
                  <td className="px-4 py-3 text-sm">{formatDate(key.createdAt)}</td>
                  <td className="px-4 py-3 text-sm">{formatDate(key.rotatedAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <button type="button" aria-label={`Rotate ${key.name}`} onClick={() => { setSelectedKey(key); setConfirmAction("rotate"); setConfirmStatus("idle"); }} className="rounded-lg border border-[var(--border)] p-2 text-[var(--text)]">
                        <RotateCw size={16} aria-hidden="true" />
                      </button>
                      <button type="button" aria-label={`Revoke ${key.name}`} onClick={() => { setSelectedKey(key); setConfirmAction("revoke"); setConfirmStatus("idle"); }} className="rounded-lg border border-red-300 p-2 text-red-600">
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {createOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="create-api-key-heading" className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleCreate();
            }}
            className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6"
          >
            <h2 id="create-api-key-heading" className="text-lg font-bold text-[var(--text)]">Create API key</h2>
            <label htmlFor="api-key-name" className="mt-4 block text-sm font-medium text-[var(--text)]">Name</label>
            <input id="api-key-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={101} autoFocus className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-sunken)] px-3 py-2 text-[var(--text)]" />
            {createError && <p role="alert" className="mt-2 text-sm text-red-600">{createError}</p>}
            <div className="mt-5 flex justify-end gap-3">
              <button type="button" onClick={() => { setCreateOpen(false); setName(""); setCreateError(""); }} className="rounded-lg border border-[var(--border)] px-4 py-2 font-semibold text-[var(--text)]">Cancel</button>
              <button type="submit" disabled={creating} className="rounded-lg bg-[var(--accent)] px-4 py-2 font-semibold text-white disabled:opacity-50">{creating ? "Creating…" : "Create"}</button>
            </div>
          </form>
        </div>
      )}

      {selectedKey && confirmAction && (
        <ConfirmModal
          isOpen
          title={confirmAction === "rotate" ? "Rotate API key?" : "Revoke API key?"}
          description={confirmAction === "rotate"
            ? `A new secret will replace the current credential for ${selectedKey.name}.`
            : `This immediately disables ${selectedKey.name}. This cannot be undone.`}
          confirmText={confirmAction === "rotate" ? "Rotate" : "Revoke"}
          destructive={confirmAction === "revoke"}
          requireExplicitConfirmation={confirmAction === "revoke"}
          explicitConfirmationLabel="I understand this action cannot be undone."
          status={confirmStatus}
          errorMessage={confirmError}
          successMessage={confirmAction === "rotate" ? "API key rotated." : "API key revoked."}
          onConfirm={() => void handleConfirm()}
          onCancel={closeConfirm}
          onRetry={() => void handleConfirm()}
        />
      )}
    </>
  );
}
