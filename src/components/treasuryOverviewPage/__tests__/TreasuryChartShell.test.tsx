import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TreasuryChartShell from "../TreasuryChartShell";

const STORAGE_KEY = "fluxora:treasury:shell-test-view";
const SHELL_VIEWS = ["diagram", "table"] as const;

type Listener = (event: MediaQueryListEvent) => void;

function installMatchMedia(initialMatches = false) {
  let matches = initialMatches;
  const listeners = new Set<Listener>();

  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    get matches() {
      return matches;
    },
    media: query,
    onchange: null,
    addEventListener: (_: string, cb: Listener) => {
      listeners.add(cb);
    },
    removeEventListener: (_: string, cb: Listener) => {
      listeners.delete(cb);
    },
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;

  return {
    set(next: boolean) {
      matches = next;
      listeners.forEach((cb) =>
        cb({ matches: next, media: "(max-width: 768px)" } as MediaQueryListEvent),
      );
    },
  };
}

const originalMatchMedia = window.matchMedia;

describe("TreasuryChartShell", () => {
  beforeEach(() => {
    localStorage.clear();
    installMatchMedia(false);
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("renders title, optional demo badge, and toggles views with aria-pressed and persistence", async () => {
    const user = userEvent.setup();
    render(
      <TreasuryChartShell
        title="Treasury Flow"
        isDemoMode
        storageKey={STORAGE_KEY}
        views={SHELL_VIEWS}
        tableId="shell-table"
        renderViews={{
          diagram: () => <div data-testid="diagram-view">Diagram</div>,
          table: () => <div data-testid="table-view">Table</div>,
        }}
      />,
    );

    expect(screen.getByRole("heading", { name: "Treasury Flow" })).toBeInTheDocument();
    expect(screen.getByTestId("demo-data-badge")).toBeInTheDocument();
    expect(screen.getByTestId("diagram-view")).toBeInTheDocument();

    const toggle = screen.getByRole("button", { name: "View as table" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle).toHaveAttribute("aria-controls", "shell-table");

    await user.click(toggle);

    expect(screen.getByTestId("table-view")).toBeInTheDocument();
    expect(screen.queryByTestId("diagram-view")).not.toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEY)).toBe("table");
    expect(screen.getByRole("button", { name: "View as diagram" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("can omit the heading while keeping the demo badge", () => {
    render(
      <TreasuryChartShell
        title="Hidden Title"
        showTitle={false}
        isDemoMode
        storageKey={STORAGE_KEY}
        views={SHELL_VIEWS}
        renderViews={{
          diagram: () => <div>Diagram</div>,
          table: () => <div>Table</div>,
        }}
      />,
    );

    expect(screen.queryByRole("heading", { name: "Hidden Title" })).not.toBeInTheDocument();
    expect(screen.getByTestId("demo-data-badge")).toBeInTheDocument();
  });

  it("reads the stored view immediately on mount without flashing the default view", () => {
    localStorage.setItem(STORAGE_KEY, "table");
    const rendered: string[] = [];

    render(
      <TreasuryChartShell
        title="Treasury Flow"
        storageKey={STORAGE_KEY}
        views={SHELL_VIEWS}
        renderViews={{
          diagram: () => {
            rendered.push("diagram");
            return <div>Diagram</div>;
          },
          table: () => {
            rendered.push("table");
            return <div data-testid="table-view">Table</div>;
          },
        }}
      />,
    );

    expect(screen.getByTestId("table-view")).toBeInTheDocument();
    expect(rendered).toEqual(["table"]);
  });

  it("renders loading state with aria-busy, fallback skeleton, and optional disabled toggle", () => {
    localStorage.setItem(STORAGE_KEY, "table");
    const { container } = render(
      <TreasuryChartShell
        title="Treasury Flow"
        loading
        loadingLabel="Loading flow..."
        loadingFallback={<div data-testid="skeleton" />}
        showDisabledToggleOnLoading
        storageKey={STORAGE_KEY}
        views={SHELL_VIEWS}
      />,
    );

    const root = container.querySelector(".treasury-chart-shell");
    expect(root).toHaveAttribute("data-state", "loading");
    expect(root).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading flow...");

    const toggle = screen.getByRole("button", { name: "View as table" });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAttribute("aria-pressed", "false");
  });

  it("renders error state ahead of loading and supports retry", async () => {
    const onRetry = vi.fn();
    render(
      <TreasuryChartShell
        title="Treasury Flow"
        loading
        loadingLabel="Loading flow..."
        error="Request failed"
        onRetry={onRetry}
        storageKey={STORAGE_KEY}
        views={SHELL_VIEWS}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Request failed");
    expect(screen.queryByText("Loading flow...")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("renders empty state and hides the view toggle", () => {
    const { container } = render(
      <TreasuryChartShell
        title="Treasury Flow"
        isEmpty
        emptyText="Nothing to show yet."
        storageKey={STORAGE_KEY}
        views={SHELL_VIEWS}
      />,
    );

    expect(container.querySelector(".treasury-chart-shell")).toHaveAttribute(
      "data-state",
      "empty",
    );
    expect(screen.getByText("Nothing to show yet.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /view as/i })).not.toBeInTheDocument();
  });

  it("forces the table view and hides the toggle below the configured breakpoint", () => {
    const media = installMatchMedia(true);
    render(
      <TreasuryChartShell
        title="Treasury Flow"
        storageKey={STORAGE_KEY}
        views={SHELL_VIEWS}
        forceTableBelow="md"
        renderViews={{
          diagram: () => <div data-testid="diagram-view">Diagram</div>,
          table: () => <div data-testid="table-view">Table</div>,
        }}
      />,
    );

    expect(screen.getByTestId("table-view")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /view as/i })).not.toBeInTheDocument();

    act(() => media.set(false));

    expect(screen.getByTestId("diagram-view")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View as table" })).toBeInTheDocument();
  });

  it("renders afterView alongside the active view and survives blocked storage", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });

    render(
      <TreasuryChartShell
        title="Treasury Flow"
        storageKey={STORAGE_KEY}
        views={SHELL_VIEWS}
        renderViews={{
          diagram: () => <div data-testid="diagram-view">Diagram</div>,
        }}
        afterView={(view) => <div data-testid="after">{view}</div>}
      />,
    );

    expect(screen.getByTestId("diagram-view")).toBeInTheDocument();
    expect(screen.getByTestId("after")).toHaveTextContent("diagram");

    await userEvent.click(screen.getByRole("button", { name: "View as table" }));
    expect(screen.queryByTestId("diagram-view")).not.toBeInTheDocument();
    expect(screen.getByTestId("after")).toHaveTextContent("table");
  });

  it("falls back cleanly when window.matchMedia is unavailable", () => {
    // @ts-expect-error -- simulate environment without matchMedia
    window.matchMedia = undefined;

    render(
      <TreasuryChartShell
        title="Treasury Flow"
        storageKey={STORAGE_KEY}
        views={SHELL_VIEWS}
        forceTableBelow="md"
        renderViews={{
          diagram: () => <div data-testid="diagram-view">Diagram</div>,
          table: () => <div data-testid="table-view">Table</div>,
        }}
      />,
    );

    expect(screen.getByTestId("diagram-view")).toBeInTheDocument();
  });
});
