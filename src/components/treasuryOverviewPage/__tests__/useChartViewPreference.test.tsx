import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useChartViewPreference } from "../useChartViewPreference";

const TEST_KEY = "fluxora:treasury:test-chart-view";
const TEST_VIEWS = ["diagram", "table"] as const;
type TestView = (typeof TEST_VIEWS)[number];

const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(
  window,
  "localStorage",
);

describe("useChartViewPreference", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    if (originalLocalStorageDescriptor) {
      Object.defineProperty(window, "localStorage", originalLocalStorageDescriptor);
    }
    vi.restoreAllMocks();
  });

  it("returns the default view when no preference is stored", () => {
    const { result } = renderHook(() =>
      useChartViewPreference<TestView>(TEST_KEY, "diagram", TEST_VIEWS),
    );
    expect(result.current[0]).toBe("diagram");
  });

  it("reads the stored preference lazily on the first render without flashing the default", () => {
    localStorage.setItem(TEST_KEY, "table");
    const renderedViews: TestView[] = [];

    function Probe() {
      const [view] = useChartViewPreference<TestView>(
        TEST_KEY,
        "diagram",
        TEST_VIEWS,
      );
      renderedViews.push(view);
      return <span data-testid="view">{view}</span>;
    }

    render(<Probe />);
    expect(screen.getByTestId("view")).toHaveTextContent("table");
    expect(renderedViews).toEqual(["table"]);
  });

  it("falls back to the default view when the stored value is not in allowedViews", () => {
    localStorage.setItem(TEST_KEY, "invalid");
    const { result } = renderHook(() =>
      useChartViewPreference<TestView>(TEST_KEY, "diagram", TEST_VIEWS),
    );
    expect(result.current[0]).toBe("diagram");
  });

  it("updates state and writes the new preference to storage", () => {
    const { result } = renderHook(() =>
      useChartViewPreference<TestView>(TEST_KEY, "diagram", TEST_VIEWS),
    );

    act(() => {
      result.current[1]("table");
    });

    expect(result.current[0]).toBe("table");
    expect(localStorage.getItem(TEST_KEY)).toBe("table");

    act(() => {
      result.current[1]("diagram");
    });

    expect(result.current[0]).toBe("diagram");
    expect(localStorage.getItem(TEST_KEY)).toBe("diagram");
  });

  it("works without throwing when getItem and setItem throw", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    const { result } = renderHook(() =>
      useChartViewPreference<TestView>(TEST_KEY, "diagram", TEST_VIEWS),
    );

    expect(result.current[0]).toBe("diagram");

    act(() => {
      result.current[1]("table");
    });

    expect(result.current[0]).toBe("table");
  });

  it("works without throwing when accessing window.localStorage throws a SecurityError", () => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new Error("SecurityError: storage denied");
      },
    });

    const { result } = renderHook(() =>
      useChartViewPreference<TestView>(TEST_KEY, "diagram", TEST_VIEWS),
    );

    expect(result.current[0]).toBe("diagram");

    act(() => {
      result.current[1]("table");
    });

    expect(result.current[0]).toBe("table");
  });

  it.each([
    ["fluxora:treasury:sankey-view", "diagram", ["diagram", "table"]],
    ["fluxora:treasury:heatmap-view", "heatmap", ["heatmap", "table"]],
    ["fluxora:treasury:treemap-view", "treemap", ["treemap", "table"]],
  ] as const)(
    "preserves saved preferences under existing key %s",
    (storageKey, defaultView, allowedViews) => {
      localStorage.setItem(storageKey, "table");

      const { result } = renderHook(() =>
        useChartViewPreference(storageKey, defaultView, allowedViews),
      );

      expect(result.current[0]).toBe("table");
    },
  );
});
