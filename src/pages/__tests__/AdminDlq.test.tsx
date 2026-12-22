import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axe } from "vitest-axe";
import { toHaveNoViolations } from "vitest-axe/matchers";
import { I18nProvider } from "../../i18n";
import AdminDlq from "../AdminDlq";
import * as dlqService from "../../lib/api/dlqService";
import { DlqServiceError, type DlqEntry } from "../../lib/api/dlqService";

expect.extend(toHaveNoViolations);

const sampleEntries: DlqEntry[] = [
  {
    id: "dlq-001",
    topic: "webhooks.delivery",
    tenantId: "tenant-alpha",
    error: "HTTP 502 Bad Gateway",
    attempts: 4,
    payload: {
      html: '<script>alert("xss")</script><img src=x onerror="alert(1)" />',
      note: "A".repeat(600),
    },
    createdAt: "2026-01-10T12:00:00Z",
  },
  {
    id: "dlq-002",
    topic: "streams.events",
    tenantId: "tenant-beta",
    error: "Connection timeout",
    attempts: 2,
    payload: { streamId: "str-99" },
    createdAt: "2026-01-10T12:05:00Z",
  },
];

function renderPage() {
  return render(
    <I18nProvider defaultLocale="en">
      <AdminDlq />
    </I18nProvider>,
  );
}

describe("AdminDlq console", () => {
  beforeEach(() => {
    vi.spyOn(dlqService, "listDlqEntries").mockResolvedValue({
      entries: sampleEntries,
      total: 2,
      limit: 20,
      offset: 0,
      has_more: false,
      suspendedTopics: ["webhooks.delivery"],
    });
    vi.spyOn(dlqService, "getDlqEntry").mockResolvedValue(sampleEntries[0]);
    vi.spyOn(dlqService, "replayDlqEntry").mockResolvedValue(undefined);
    vi.spyOn(dlqService, "resumeDlqConsumer").mockResolvedValue(undefined);
    vi.spyOn(dlqService, "deleteDlqEntry").mockResolvedValue(undefined);
    vi.spyOn(dlqService, "purgeDlqEntries").mockResolvedValue({ purged: 2 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lists entries, shows suspended-topic badge, and filters by topic and tenant", async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("dlq-001")).toBeInTheDocument();
    expect(screen.getByTestId("suspended-badge-dlq-001")).toHaveTextContent(
      "Suspended",
    );
    expect(screen.queryByTestId("suspended-badge-dlq-002")).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("Topic"), "webhooks.delivery");
    await user.type(screen.getByLabelText("Tenant ID"), "tenant-alpha");
    await user.click(screen.getByRole("button", { name: "Apply filters" }));

    await waitFor(() => {
      expect(dlqService.listDlqEntries).toHaveBeenLastCalledWith({
        limit: 20,
        offset: 0,
        topic: "webhooks.delivery",
        tenantId: "tenant-alpha",
      });
    });
  });

  it("supports offset pagination", async () => {
    vi.spyOn(dlqService, "listDlqEntries").mockResolvedValue({
      entries: sampleEntries,
      total: 45,
      limit: 20,
      offset: 0,
      has_more: true,
      suspendedTopics: [],
    });

    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("dlq-001")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Go to next page" }));

    await waitFor(() => {
      expect(dlqService.listDlqEntries).toHaveBeenLastCalledWith({
        limit: 20,
        offset: 20,
        topic: undefined,
        tenantId: undefined,
      });
    });
  });

  it("inspects entry and renders HTML-like payload safely as escaped, truncated text", async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("dlq-001")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Inspect dlq-001" }));

    const drawer = await screen.findByTestId("dlq-detail-drawer");
    const payloadEl = within(drawer).getByTestId("dlq-drawer-payload");

    // Must render HTML-like tags as literal text, never as DOM elements
    expect(payloadEl.querySelector("script")).toBeNull();
    expect(payloadEl.querySelector("img")).toBeNull();
    expect(payloadEl.textContent).toContain('<script>alert(\\"xss\\")</script>');
    expect(payloadEl.textContent?.endsWith("…")).toBe(true);

    // Expanding shows full payload
    await user.click(
      within(drawer).getByRole("button", { name: "Show full payload" }),
    );
    expect(payloadEl.textContent?.endsWith("…")).toBe(false);
  });

  it("replays an entry after ConfirmModal confirmation and announces result", async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("dlq-002")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Replay dlq-002" }));

    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Replay entry" }),
    );

    await waitFor(() => {
      expect(dlqService.replayDlqEntry).toHaveBeenCalledWith("dlq-002");
    });
    expect(screen.getByTestId("dlq-live-status")).toHaveTextContent(
      "Replayed entry dlq-002 successfully.",
    );
  });

  it("offers Resume consumer when replay returns 409 CONSUMER_SUSPENDED", async () => {
    vi.spyOn(dlqService, "replayDlqEntry").mockRejectedValueOnce(
      new DlqServiceError("Consumer suspended", "consumer_suspended", {
        status: 409,
        code: "CONSUMER_SUSPENDED",
      }),
    );

    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("dlq-001")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Replay dlq-001" }));
    await user.click(screen.getByRole("button", { name: "Replay entry" }));

    const banner = await screen.findByTestId("dlq-suspended-banner");
    expect(banner).toHaveTextContent("webhooks.delivery");

    await user.click(
      within(banner).getByRole("button", { name: "Resume consumer" }),
    );
    const dialog = screen.getByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: "Resume consumer" }),
    );

    await waitFor(() => {
      expect(dlqService.resumeDlqConsumer).toHaveBeenCalledWith(
        "webhooks.delivery",
      );
    });
    expect(screen.getByTestId("dlq-live-status")).toHaveTextContent(
      'Resumed consumer for topic "webhooks.delivery".',
    );
  });

  it("optimistically removes row on delete and rolls back on failure", async () => {
    let rejectDelete!: (err: Error) => void;
    vi.spyOn(dlqService, "deleteDlqEntry").mockImplementationOnce(
      () =>
        new Promise<void>((_res, rej) => {
          rejectDelete = rej;
        }),
    );

    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("dlq-002")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete dlq-002" }));
    await user.click(screen.getByRole("button", { name: "Delete entry" }));

    // Optimistically removed immediately
    expect(screen.queryByText("dlq-002")).not.toBeInTheDocument();

    // Reject API call -> row is restored
    rejectDelete(new Error("Server error"));
    expect(await screen.findByText("dlq-002")).toBeInTheDocument();
    expect(screen.getByTestId("dlq-live-status")).toHaveTextContent(
      "Failed to delete entry dlq-002. Row has been restored.",
    );
  });

  it("requires typing count or topic name before enabling purge", async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText("dlq-001")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Purge queue" }));

    const modal = screen.getByTestId("dlq-purge-modal");
    const confirmBtn = within(modal).getByRole("button", {
      name: "Purge entries",
    });
    expect(confirmBtn).toBeDisabled();

    const input = within(modal).getByRole("textbox");
    await user.type(input, "wrong");
    expect(confirmBtn).toBeDisabled();

    await user.clear(input);
    await user.type(input, "2");
    expect(confirmBtn).toBeEnabled();

    await user.click(confirmBtn);
    await waitFor(() => {
      expect(dlqService.purgeDlqEntries).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId("dlq-live-status")).toHaveTextContent(
      "Purged 2 entries from the dead-letter queue.",
    );
  });

  it("renders distinct 401 unauthorized and 403 forbidden states", async () => {
    vi.spyOn(dlqService, "listDlqEntries").mockRejectedValueOnce(
      new DlqServiceError("Unauthorized", "unauthorized", { status: 401 }),
    );
    const { unmount } = renderPage();
    expect(await screen.findByTestId("dlq-error-401")).toBeInTheDocument();
    expect(screen.queryByTestId("dlq-error-403")).not.toBeInTheDocument();
    unmount();

    vi.spyOn(dlqService, "listDlqEntries").mockRejectedValueOnce(
      new DlqServiceError("Forbidden", "forbidden", { status: 403 }),
    );
    renderPage();
    expect(await screen.findByTestId("dlq-error-403")).toBeInTheDocument();
    expect(screen.queryByTestId("dlq-error-401")).not.toBeInTheDocument();
  });

  it("passes axe accessibility checks", async () => {
    const { container } = renderPage();
    expect(await screen.findByText("dlq-001")).toBeInTheDocument();
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
