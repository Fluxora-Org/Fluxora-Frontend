import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, CheckCheck, Trash2 } from "lucide-react";
import {
  clearNotificationHistory,
  markAllNotificationsRead,
  markNotificationRead,
  truncateNotificationReference,
  useNotificationAccountSync,
  useNotificationHistory,
  type NotificationAccountContext,
  type NotificationHistoryEntry,
  type NotificationKind,
} from "../../lib/notificationHistory";
import { useTickingNow } from "../../hooks/useTickingNow";
import { useI18n } from "../../i18n";
import { formatBadgeCount, useFaviconBadge } from "../../utils/faviconBadge";
import { getRelativeTime } from "../../lib/timePresentation";
import {
  getSafeExternalUrl,
  SAFE_EXTERNAL_LINK_ATTRIBUTES,
} from "../../lib/safeExternalUrl";
import { buildReceiptExplorerUrl } from "../../lib/stellar";
import { getExpectedStellarNetwork } from "../../lib/stellarNetwork";
import "./NotificationCenter.css";



function NotificationList({
  entries,
}: {
  entries: readonly NotificationHistoryEntry[];
}) {
  const now = useTickingNow({ precision: "minute" });
  const baseDate = new Date(now);

  return (
    <ul className="notification-center__list">
      {entries.map((entry) => (
        <li
          key={entry.id}
          className={`notification-center__item${entry.read ? "" : " notification-center__item--unread"}`}
        >
          <div className="notification-center__item-header">
            <span className="notification-center__kind">
              {KIND_LABELS[entry.kind]}
            </span>
            <time dateTime={new Date(entry.timestamp).toISOString()}>
              {getRelativeTime(entry.timestamp, baseDate)}
            </time>
          </div>
          <p className="notification-center__message">{entry.message}</p>
          {entry.reference && (
            <p className="notification-center__reference">
              {entry.reference}
            </p>
          )}
          {!entry.read && (
            <button
              type="button"
              className="notification-center__action"
              aria-label={`Mark "${entry.message}" as read`}
              onClick={() => markNotificationRead(entry.id)}
            >
              Mark as read
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const TX_HASH_RE = /^[0-9a-fA-F]{64}$/;

function NotificationReference({
  reference,
  network,
}: {
  reference: string;
  network?: string | null;
}) {
  const trimmed = reference.trim();
  if (!TX_HASH_RE.test(trimmed)) {
    return (
      <p className="notification-center__reference">{reference}</p>
    );
  }

  const rawExplorerUrl = buildReceiptExplorerUrl(
    trimmed,
    network ?? getExpectedStellarNetwork(),
  );
  const explorerUrl = rawExplorerUrl ? getSafeExternalUrl(rawExplorerUrl) : null;
  if (!explorerUrl) {
    return (
      <p className="notification-center__reference">{reference}</p>
    );
  }

  return (
    <p className="notification-center__reference">
      <a
        className="notification-center__reference-link"
        href={explorerUrl}
        aria-label={trimmed}
        {...SAFE_EXTERNAL_LINK_ATTRIBUTES}
      >
        {truncateNotificationReference(trimmed)}
      </a>
    </p>
  );
}

export function NotificationCenter({
  address = null,
  network = null,
  connected = false,
}: NotificationAccountContext) {
  useNotificationAccountSync({ address, network, connected });
  const { t } = useI18n();
  const entries = useNotificationHistory();
  const unreadCount = entries.reduce(
    (total, entry) => total + (entry.read ? 0 : 1),
    0,
  );
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useFaviconBadge(unreadCount);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);

  const handleFocusOut = useCallback(
    (event: React.FocusEvent<HTMLDivElement>) => {
      // relatedTarget is the element receiving focus. If it's null or outside
      // the root, focus is leaving the component — close without restoring
      // focus (the browser is already moving it elsewhere).
      if (
        event.relatedTarget === null ||
        !rootRef.current?.contains(event.relatedTarget as Node)
      ) {
        setOpen(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        close(true);
      }
    };
    const handlePointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener("keydown", handleKeyDown);
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [close, open]);

  useEffect(() => {
    setOpen(false);
  }, [address, network, connected]);

  return (
    <div className="notification-center" ref={rootRef} onBlur={handleFocusOut}>
      <button
        ref={triggerRef}
        type="button"
        className="notification-center__trigger"
        aria-label={t("notifications.unread_aria", { count: unreadCount })}
        aria-expanded={open}
        aria-controls="notification-center-panel"
        onClick={() => setOpen((current) => !current)}
      >
        <Bell size={18} aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="notification-center__badge" aria-hidden="true">
            {formatBadgeCount(unreadCount)}
          </span>
        )}
      </button>
      <p className="sr-only" role="status" aria-live="polite">
        {unreadCount > 0
          ? `You have ${unreadCount} unread notification${unreadCount === 1 ? "" : "s"}.`
          : "You have no unread notifications."}
      </p>
      {open && (
        <div
          id="notification-center-panel"
          className="notification-center__panel"
          role="region"
          aria-label={t("notifications.notification_history")}
        >
          <div className="notification-center__header">
            <h2
              ref={headingRef}
              className="notification-center__title"
              tabIndex={-1}
            >
              Notifications
            </h2>
            <div className="notification-center__actions">
              <button
                type="button"
                className="notification-center__action"
                onClick={() => markAllNotificationsRead()}
                disabled={unreadCount === 0}
              >
                <CheckCheck size={14} aria-hidden="true" />
                {t("notifications.mark_all_as_read")}
              </button>
              <button
                type="button"
                className="notification-center__action"
                onClick={() => {
                  clearNotificationHistory();
                  triggerRef.current?.focus();
                }}
                disabled={entries.length === 0}
              >
                <Trash2 size={14} aria-hidden="true" />
                {t("notifications.clear_history")}
              </button>
            </div>
          </div>
          {entries.length === 0 ? (
            <p className="notification-center__empty">{t("notifications.no_notifications")}</p>
          ) : (
            <NotificationList entries={entries} />
            <ul className="notification-center__list">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className={`notification-center__item${entry.read ? "" : " notification-center__item--unread"}`}
                >
                  <div className="notification-center__item-header">
                    <span className="notification-center__kind">
                      {t(`notifications.kind.${entry.kind.replace("-", "_")}`)}
                    </span>
                    <time dateTime={new Date(entry.timestamp).toISOString()}>
                      {getRelativeTime(entry.timestamp)}
                    </time>
                  </div>
                  <p className="notification-center__message">{entry.message}</p>
                  {entry.reference && (
                    <NotificationReference
                      reference={entry.reference}
                      network={network}
                    />
                  )}
                  {!entry.read && (
                    <button
                      type="button"
                      className="notification-center__action"
                      aria-label={t("notifications.mark_as_read_aria", { message: entry.message })}
                      onClick={() => markNotificationRead(entry.id)}
                      aria-label={`Mark "${entry.message}" as read`}
                      onClick={() => {
                        const isLastUnread = unreadCount === 1;
                        markNotificationRead(entry.id);
                        if (isLastUnread) {
                          headingRef.current?.focus();
                        }
                      }}
                    >
                      {t("notifications.mark_as_read")}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export default NotificationCenter;
