import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  recordNotification,
  resetNotificationHistoryForTests,
  type NotificationHistoryEntry,
} from "../../../lib/notificationHistory";
import NotificationCenter from "../NotificationCenter";

const notificationOverride = vi.hoisted(() => ({
  entries: null as readonly NotificationHistoryEntry[] | null,
}));

vi.mock("../../../lib/notificationHistory", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../../lib/notificationHistory")>();
  return {
    ...actual,
    useNotificationHistory: () => {
      const entries = actual.useNotificationHistory();
      return notificationOverride.entries ?? entries;
    },
  };
});

const ADDRESS = `G${"C".repeat(55)}`;

function makeEntry(
  overrides: Partial<NotificationHistoryEntry>,
): NotificationHistoryEntry {
  return {
    id: "override-entry",
    kind: "transaction-confirmed",
    variant: "success",
    message: "Transaction confirmed",
    timestamp: Date.now(),
    read: true,
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
  resetNotificationHistoryForTests();
  notificationOverride.entries = null;
  document.head.querySelectorAll('link[rel~="icon"]').forEach((link) => link.remove());
  const favicon = document.createElement("link");
  favicon.id = "favicon";
  favicon.rel = "icon";
  favicon.href = "/Icon.svg";
  document.head.appendChild(favicon);
});

afterEach(() => {
  vi.useRealTimers();
  notificationOverride.entries = null;
});

describe("NotificationCenter", () => {
  it("renders a closed disclosure with an unread badge and polite announcement", () => {
    recordNotification({ message: "Stream created", variant: "success" });
    recordNotification({ message: "Withdrawal failed", variant: "error" });
    render(<NotificationCenter />);

    const trigger = screen.getByRole("button", { name: /notifications, 2 unread/i });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger).toHaveAttribute("aria-controls", "notification-center-panel");
    expect(trigger.querySelector(".notification-center__badge")).toHaveTextContent("2");
    expect(screen.getByRole("status")).toHaveTextContent(
      "You have 2 unread notifications.",
    );
    expect(screen.queryByRole("region", { name: /notification history/i })).toBeNull();
  });

  it("opens the panel with newest entries first and relative times", () => {
    recordNotification({ message: "Older event", variant: "info" });
    recordNotification({
      message: `Withdrawal from ${ADDRESS}`,
      variant: "success",
      kind: "withdraw",
    });
    render(<NotificationCenter />);

    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));
    const panel = screen.getByRole("region", { name: /notification history/i });
    const messages = panel.querySelectorAll(".notification-center__message");
    expect(messages[0]).toHaveTextContent("Withdrawal from");
    expect(messages[0].textContent).not.toContain(ADDRESS);
    expect(messages[1]).toHaveTextContent("Older event");
    expect(panel.querySelectorAll("time").length).toBe(2);
    expect(panel).toHaveTextContent(/today/i);
  });

  it("Escape closes the panel and restores focus to the trigger", () => {
    recordNotification({ message: "Event", variant: "success" });
    render(<NotificationCenter />);
    const trigger = screen.getByRole("button", { name: /notifications/i });

    fireEvent.click(trigger);
    expect(screen.getByRole("region", { name: /notification history/i })).toBeInTheDocument();

    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });

    expect(screen.queryByRole("region", { name: /notification history/i })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("closes on outside pointer down without stealing focus", () => {
    recordNotification({ message: "Event", variant: "success" });
    render(<div><NotificationCenter /><button type="button">Outside</button></div>);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));
    fireEvent.mouseDown(screen.getByRole("button", { name: "Outside" }));
    expect(screen.queryByRole("region", { name: /notification history/i })).toBeNull();
  });

  it("keeps the panel open for non-Escape keys and pointer downs inside", () => {
    recordNotification({ message: "Event", variant: "success" });
    render(<NotificationCenter />);
    const trigger = screen.getByRole("button", { name: /notifications/i });

    fireEvent.click(trigger);
    act(() => {
      fireEvent.keyDown(document, { key: "Enter" });
    });
    fireEvent.mouseDown(trigger);

    expect(screen.getByRole("region", { name: /notification history/i })).toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "true");
  });

  it("renders a truncated transaction reference", () => {
    const hash = "a".repeat(64);
    recordNotification({
      message: "Transaction confirmed",
      variant: "success",
      reference: hash,
    });
    render(<NotificationCenter />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    expect(screen.getByText(`${hash.slice(0, 6)}…${hash.slice(-4)}`)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("links a transaction hash reference to the testnet explorer", () => {
    const hash = "0123456789abcdef".repeat(4);
    notificationOverride.entries = [makeEntry({ reference: hash })];
    render(<NotificationCenter network="TESTNET" />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    const link = screen.getByRole("link", { name: hash });
    expect(link).toHaveAttribute(
      "href",
      `https://stellar.expert/explorer/testnet/tx/${hash}`,
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveTextContent(`${hash.slice(0, 6)}…${hash.slice(-4)}`);
  });

  it("links a transaction hash reference to the mainnet explorer", () => {
    const hash = "fedcba9876543210".repeat(4);
    notificationOverride.entries = [makeEntry({ reference: hash })];
    render(<NotificationCenter network="PUBLIC" />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    const link = screen.getByRole("link", { name: hash });
    expect(link).toHaveAttribute(
      "href",
      `https://stellar.expert/explorer/public/tx/${hash}`,
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("leaves non-hash references as plain text", () => {
    notificationOverride.entries = [makeEntry({ reference: "order-12345" })];
    render(<NotificationCenter network="TESTNET" />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    expect(screen.getByText("order-12345")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("does not link an already truncated reference", () => {
    const truncated = `${"a".repeat(6)}…${"a".repeat(4)}`;
    notificationOverride.entries = [makeEntry({ reference: truncated })];
    render(<NotificationCenter network="TESTNET" />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    expect(screen.getByText(truncated)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("marks all entries read, resetting badge and favicon", () => {
    recordNotification({ message: "Event", variant: "success" });
    render(<NotificationCenter />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    fireEvent.click(screen.getByRole("button", { name: /mark all as read/i }));

    expect(screen.queryByText(/you have 1 unread notification/i)).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("You have no unread notifications.");
    expect(
      screen.getByRole("button", { name: "Notifications" }).querySelector(".notification-center__badge"),
    ).toBeNull();
    expect(document.querySelector('link[rel~="icon"]')).toHaveAttribute("href", "/Icon.svg");
  });

  it("marks one entry read from the list", () => {
    recordNotification({ message: "Single event", variant: "success" });
    render(<NotificationCenter />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    fireEvent.click(screen.getByRole("button", { name: /mark "single event" as read/i }));

    expect(screen.queryByRole("button", { name: /mark "single event" as read/i })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("You have no unread notifications.");
  });

  it("clears history and shows the empty state", () => {
    recordNotification({ message: "Event", variant: "success" });
    render(<NotificationCenter />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    fireEvent.click(screen.getByRole("button", { name: /clear history/i }));

    expect(screen.getByText("No notifications yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Notifications" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  // ── Focus management (issue #2286) ──────────────────────────────────────

  it("closes the panel when focus moves outside (Tab-out)", () => {
    recordNotification({ message: "Event", variant: "success" });
    render(
      <div>
        <NotificationCenter />
        <button type="button">Outside</button>
      </div>,
    );
    const trigger = screen.getByRole("button", { name: /notifications/i });
    fireEvent.click(trigger);
    expect(screen.getByRole("region", { name: /notification history/i })).toBeInTheDocument();

    const outside = screen.getByRole("button", { name: "Outside" });
    // Simulate focus leaving the notification-center root to the outside button.
    fireEvent.blur(trigger, { relatedTarget: outside });

    expect(screen.queryByRole("region", { name: /notification history/i })).toBeNull();
  });

  it("keeps the panel open when Shift+Tab moves focus back to the trigger (focus stays inside)", () => {
    recordNotification({ message: "Event", variant: "success" });
    render(<NotificationCenter />);
    const trigger = screen.getByRole("button", { name: /notifications/i });
    fireEvent.click(trigger);

    // Simulate focus moving from an element inside the panel back to the trigger
    // (Shift+Tab path): relatedTarget is the trigger, which is inside rootRef.
    const markAllBtn = screen.getByRole("button", { name: /mark all as read/i });
    fireEvent.blur(markAllBtn, { relatedTarget: trigger });

    expect(screen.getByRole("region", { name: /notification history/i })).toBeInTheDocument();
  });

  it("focuses the trigger after Clear history so focus never lands on <body>", () => {
    recordNotification({ message: "Event", variant: "success" });
    render(<NotificationCenter />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    const clearBtn = screen.getByRole("button", { name: /clear history/i });
    fireEvent.click(clearBtn);

    const trigger = screen.getByRole("button", { name: "Notifications" });
    expect(document.activeElement).toBe(trigger);
  });

  it("focuses the panel heading after marking the last unread entry read", () => {
    recordNotification({ message: "Only event", variant: "success" });
    render(<NotificationCenter />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    fireEvent.click(screen.getByRole("button", { name: /mark "only event" as read/i }));

    // Panel stays open; heading receives programmatic focus.
    expect(screen.getByRole("region", { name: /notification history/i })).toBeInTheDocument();
    const heading = screen.getByRole("heading", { name: "Notifications" });
    expect(document.activeElement).toBe(heading);
  });

  it("does not move focus to heading when a non-last unread entry is marked read", () => {
    recordNotification({ message: "First", variant: "success" });
    recordNotification({ message: "Second", variant: "success" });
    render(<NotificationCenter />);
    fireEvent.click(screen.getByRole("button", { name: /notifications/i }));

    // Mark the second entry (shown first due to newest-first order) as read
    fireEvent.click(screen.getByRole("button", { name: /mark "second" as read/i }));

    const heading = screen.getByRole("heading", { name: "Notifications" });
    // Still one unread remaining — heading should NOT have been focused.
    expect(document.activeElement).not.toBe(heading);
  });

  it("closes and clears history when the account switches", () => {
    const { rerender } = render(
      <NotificationCenter address={ADDRESS} network="TESTNET" connected />,
    );
    act(() => {
      recordNotification({ message: "Old account event", variant: "success" });
    });
    expect(screen.getByRole("button", { name: /notifications, 1 unread/i })).toBeInTheDocument();

    rerender(
      <NotificationCenter address={`G${"D".repeat(55)}`} network="TESTNET" connected />,
    );

    expect(screen.getByRole("button", { name: "Notifications" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    expect(screen.getByRole("status")).toHaveTextContent("You have no unread notifications.");
  });

  it("updates relative timestamps while the panel is open and stops timers when closed", () => {
    vi.useFakeTimers();
    const initialTime = new Date(2026, 5, 1, 23, 59, 0);
    vi.setSystemTime(initialTime);

    recordNotification({ message: "Midnight event", variant: "success" });
    render(<NotificationCenter />);

    // No interval runs while the panel is closed.
    expect(vi.getTimerCount()).toBe(0);

    const trigger = screen.getByRole("button", { name: /notifications/i });
    fireEvent.click(trigger);

    const panel = screen.getByRole("region", { name: /notification history/i });
    const timeEl = panel.querySelector("time");
    expect(timeEl).not.toBeNull();
    expect(timeEl).toHaveAttribute("dateTime", initialTime.toISOString());
    expect(timeEl).toHaveTextContent("Today");
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    act(() => {
      vi.advanceTimersByTime(2 * 60_000);
    });

    expect(timeEl).toHaveTextContent("Yesterday");
    expect(timeEl).toHaveAttribute("dateTime", initialTime.toISOString());

    // Closing the panel stops the ticking interval.
    fireEvent.click(trigger);
    expect(vi.getTimerCount()).toBe(0);
  });
});
