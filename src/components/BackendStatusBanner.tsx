import { useBackendHealth } from "../hooks/useBackendHealth";
import { useI18n } from "../i18n";
import "./BackendStatusBanner.css";

export default function BackendStatusBanner() {
  const { health } = useBackendHealth();
  const { t } = useI18n();

  if (health.status === "ok") return null;

  let message: string;
  if (health.status === "degraded") {
    message = t("backendStatus.degraded");
  } else if (health.phase === "starting") {
    message = t("backendStatus.starting");
  } else if (health.phase === "shutting_down") {
    message = t("backendStatus.shuttingDown");
  } else {
    message = t("backendStatus.unavailable");
  }

  const tone = health.status === "degraded" ? "warning" : "danger";

  return (
    <div
      className={`backend-status-banner backend-status-banner--${tone}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="backend-status-banner"
      data-status={health.status}
      data-phase={health.status === "unavailable" ? health.phase : undefined}
    >
      <strong className="backend-status-banner__title">{t("backendStatus.title")}</strong>
      <span className="backend-status-banner__message">{message}</span>
    </div>
  );
}
