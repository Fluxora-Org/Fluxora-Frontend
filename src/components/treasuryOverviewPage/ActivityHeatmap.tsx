import React, { useState, useLayoutEffect, useRef, useCallback } from "react";
import type { Stream } from "./Stream";
import TreasuryChartShell from "./TreasuryChartShell";
import "./ActivityHeatmap.css";

export interface ActivityHeatmapProps {
  streams: Stream[];
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

interface HeatmapTooltipProps {
  activeCell: HTMLButtonElement | null;
  content: string;
}

/**
 * HeatmapTooltip is **algorithmically aligned** with `InfoTooltip.tsx`'s
 * viewport positioning pattern: both compute position via `useLayoutEffect`,
 * each flips when the preferred direction does not have enough space, and
 * both clamp with a 12px safety margin from the viewport edges.
 *
 * The behavioural model differs (hover/focus transient tip vs click-toggle
 * modal dialog), so the implementation is not shared today. A future refactor
 * could extract a shared `useViewportPosition` hook — see
 * `docs/TREASURY_ACTIVITY_HEATMAP_SPEC.md` §10.
 */
const HeatmapTooltip: React.FC<HeatmapTooltipProps> = ({ activeCell, content }) => {
  const tooltipRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!activeCell || !tooltipRef.current) return;

    const trigger = activeCell.getBoundingClientRect();
    const tooltip = tooltipRef.current.getBoundingClientRect();
    const viewport = {
      width: window.innerWidth,
      height: window.innerHeight,
    };

    const spaceAbove = trigger.top;
    const spaceBelow = viewport.height - trigger.bottom;

    const tooltipHeight = tooltip.height || 32;
    const tooltipWidth = tooltip.width || 150;

    let bestPosition = "top";
    // Flip if not enough space above, but enough space below
    if (spaceAbove < tooltipHeight + 10 && spaceBelow > tooltipHeight + 10) {
      bestPosition = "bottom";
    }

    // Compute standard positions relative to viewport (fixed)
    const tooltipLeft = trigger.left + trigger.width / 2 - tooltipWidth / 2;
    const tooltipTop =
      bestPosition === "top"
        ? trigger.top - 8 - tooltipHeight
        : trigger.bottom + 8;

    // Keep inside viewport with safety margin
    const safetyMargin = 12;
    let shiftX = 0;
    if (tooltipLeft < safetyMargin) {
      shiftX = safetyMargin - tooltipLeft;
    } else if (tooltipLeft + tooltipWidth > viewport.width - safetyMargin) {
      shiftX = viewport.width - safetyMargin - (tooltipLeft + tooltipWidth);
    }

    let shiftY = 0;
    if (tooltipTop < safetyMargin) {
      shiftY = safetyMargin - tooltipTop;
    } else if (tooltipTop + tooltipHeight > viewport.height - safetyMargin) {
      shiftY = viewport.height - safetyMargin - (tooltipTop + tooltipHeight);
    }

    tooltipRef.current.style.left = `${tooltipLeft + shiftX}px`;
    tooltipRef.current.style.top = `${tooltipTop + shiftY}px`;
  }, [activeCell, content]);

  if (!activeCell) return null;

  return (
    <div
      ref={tooltipRef}
      role="tooltip"
      className="heatmap-tooltip"
    >
      {content}
    </div>
  );
};

const LOCAL_STORAGE_KEY = "fluxora:treasury:heatmap-view";
const HEATMAP_VIEWS = ["heatmap", "table"] as const;
/** Always-present id for the text-alternative data table referenced by
 *  `aria-describedby` on the heatmap wrapper. */
const DATA_TABLE_ID = "treasury-activity-heatmap-data-table";

const formatDate = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

const getIntensityLevel = (count: number): number => {
  if (count === 0) return 0;
  if (count === 1) return 1;
  if (count <= 3) return 2;
  if (count <= 6) return 3;
  return 4;
};

/**
 * Canonical intensity scale — the single source of truth for both the legend
 * copy and the sr-only data-table labels.
 *
 * Each level carries:
 *  - `countRange`: the stream-event range the level covers, rendered as visible
 *    text in the legend so the scale is stated in numbers, not colour.
 *  - `description`: the short label mirrored into the sr-only data table.
 *
 * The **number of pips** drawn inside a cell / legend swatch equals `level`.
 * That is the colour-independent channel: 0–4 unique markers keep intensity
 * readable in greyscale and under every colour-blind simulation (WCAG 1.4.1).
 */
export const HEATMAP_INTENSITY_SCALE = [
  { level: 0, countRange: "0", description: "no activity" },
  { level: 1, countRange: "1", description: "low" },
  { level: 2, countRange: "2–3", description: "medium" },
  { level: 3, countRange: "4–6", description: "high" },
  { level: 4, countRange: "7+", description: "highest" },
] as const;

export type HeatmapIntensityLevel = (typeof HEATMAP_INTENSITY_SCALE)[number]["level"];

const INTENSITY_LABELS: Record<number, string> = Object.fromEntries(
  HEATMAP_INTENSITY_SCALE.map(({ level, description }) => [level, description]),
);

/**
 * Colour-independent marker count for an intensity level. Clamped to the
 * 0–4 range so an out-of-range value can never break the pip rendering.
 */
export function getIntensityPipCount(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.min(4, Math.max(0, Math.trunc(level)));
}

/**
 * Renders the colour-independent density marker (`level` pips) used inside
 * every cell and legend swatch.
 *
 * Decorative only: the numeric value is already exposed textually through the
 * cell's `aria-label` and the always-present sr-only data table, so the marker
 * is hidden from assistive technology to keep the accessible name intact.
 */
function IntensityPips({ level }: { level: number }) {
  const count = getIntensityPipCount(level);
  return (
    <span
      className="heatmap-cell-pips"
      data-pip-count={count}
      aria-hidden="true"
    >
      {Array.from({ length: count }).map((_, i) => (
        <span key={i} className="heatmap-cell-pip" />
      ))}
    </span>
  );
}

const getCellLabel = (dateStr: string, count: number): string => {
  if (count === 0) {
    return `${dateStr}: no activity`;
  }
  return `${dateStr}: ${count} stream event${count === 1 ? "" : "s"}`;
};

/**
 * Builds the trailing `totalDays` calendar days ending on `endDate`
 * (inclusive), oldest first. Pure and range-agnostic on purpose: the
 * mounted component always calls this with `totalDays = 84` (the range is
 * intentionally locked — see `docs/TREASURY_ACTIVITY_HEATMAP_SPEC.md` §2),
 * but keeping the builder itself range-agnostic lets the regression suite
 * exercise a much larger synthetic grid to benchmark the "maximum range"
 * case from #1457 without changing production behavior.
 */
export function buildTrailingDays(totalDays: number, endDate: Date): Date[] {
  const dates: Date[] = [];
  for (let i = totalDays - 1; i >= 0; i--) {
    const d = new Date(endDate);
    d.setDate(endDate.getDate() - i);
    dates.push(d);
  }
  return dates;
}

interface HeatmapCellProps {
  level: number;
  label: string;
  index?: number;
  isFocusable?: boolean;
  onMouseEnter: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onMouseLeave: () => void;
  onFocus: (e: React.FocusEvent<HTMLButtonElement>) => void;
  onBlur: () => void;
}

/**
 * Test-only render counter incremented on every `HeatmapCell` render. Not
 * read anywhere in application code — it exists purely so the regression
 * suite (`__tests__/ActivityHeatmap.test.tsx`, "Cell memoization") can
 * assert that hover/focus interaction does not force cell re-renders.
 * Incrementing an integer is negligible overhead in production.
 */
export const __heatmapCellRenderStats = { count: 0 };

/**
 * A single date cell in the heatmap grid.
 *
 * Memoized (#1457): `ActivityHeatmap`'s `hoveredCell` state changes on
 * every hover/focus/blur/mouseleave, but only `HeatmapTooltip` actually
 * depends on that state — none of the 84+ sibling cells' own visual output
 * does. Each cell's props (`level`, `label`) only change when `streams`
 * changes, and the four event-handler props are stable references
 * (`useCallback` with an empty dependency array in the parent), so
 * `React.memo`'s shallow prop comparison reliably skips re-rendering every
 * cell that isn't the one being interacted with.
 *
 * Memoization was chosen over virtualization or a bounded/configurable
 * range (the other two options #1457 called out) because it requires no
 * new range prop and, unlike virtualizing the grid (removing off-screen
 * cells from the DOM), it exactly preserves the existing keyboard tab
 * order across every cell and the existing per-cell tooltip behavior
 * (§5.1, §13 of the spec) — nothing about interaction changes, only how
 * much render work a hover triggers.
 */
export const HeatmapCell = React.memo(function HeatmapCell({
  level,
  label,
  index,
  isFocusable = false,
  onMouseEnter,
  onMouseLeave,
  onFocus,
  onBlur,
}: HeatmapCellProps) {
  __heatmapCellRenderStats.count++;
  return (
    <div role="gridcell" className="heatmap-gridcell">
      <button
        type="button"
        className={`heatmap-cell heatmap-cell--level-${level}`}
        data-intensity-level={level}
        data-cell-index={index}
        tabIndex={isFocusable ? 0 : -1}
        aria-label={label}
        onMouseEnter={onMouseEnter}
        onMouseLeave={onMouseLeave}
        onFocus={onFocus}
        onBlur={onBlur}
      >
        <IntensityPips level={level} />
      </button>
    </div>
  );
});

/**
 * Classifies the data into one of three descriptive tones, exposed via the
 * `data-activity-tone` attribute on the container for QA annotation and
 * future styling hooks. The classifier does NOT change visual rendering —
 * intensity levels already convey it — but having a single, named state
 * helps design review, storybook, and the spec's hand-off checklist.
 *
 *   - "no-activity": every day in the trailing 12 weeks has 0 events.
 *   - "dense":      more than 30% of days reach level 3 (≥ 4 events).
 *   - "sparse":     everything else.
 *
 * The 30% threshold matches the visual "noticeably busy" intuition used by
 * GitHub-style contribution graphs.
 */
export type ActivityTone = "no-activity" | "sparse" | "dense";

export function getActivityTone(
  counts: Record<string, number>,
  totalDays: number = 84,
): ActivityTone {
  const values = Object.values(counts);
  if (values.length === 0) return "no-activity";
  const max = Math.max(...values);
  if (max === 0) return "no-activity";
  const level3Plus = values.filter((c) => c >= 4).length;
  const denseFraction = level3Plus / totalDays;
  return denseFraction > 0.3 ? "dense" : "sparse";
}

interface LegendProps {
  /** When true, legend is rendered in the skeleton-loading baseline
   *  (cells all level-0) using an aria-label that reflects the
   *  not-yet-known state. */
  skeleton?: boolean;
}

const Legend: React.FC<LegendProps> = ({ skeleton = false }) => (
  <div
    className="heatmap-legend"
    role="group"
    aria-label={
      skeleton
        ? "Activity intensity legend (loading)"
        : "Activity intensity legend, from less to more: 0 events, 1 event, 2 to 3 events, 4 to 6 events, 7 or more events. Each square is marked with 0 to 4 dots so intensity is readable without colour discrimination."
    }
  >
    <span className="legend-label">Less</span>
    <div className="legend-cells" aria-hidden="true">
      {HEATMAP_INTENSITY_SCALE.map(({ level, countRange }) => (
        <div key={level} className="legend-item">
          <div className={`legend-cell heatmap-cell--level-${level}`}>
            <IntensityPips level={level} />
          </div>
          <span className="legend-range">{countRange}</span>
        </div>
      ))}
    </div>
    <span className="legend-label">More</span>
  </div>
);

export default function ActivityHeatmap({ streams, loading, error, onRetry }: ActivityHeatmapProps) {
  const [viewMode, setViewMode] = useState<"heatmap" | "table">("heatmap");
  const [focusedIndex, setFocusedIndex] = useState<number>(0);
  const [hoveredCell, setHoveredCell] = useState<{
    element: HTMLButtonElement;
    label: string;
  } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  // Stable across renders (empty dep arrays) so `HeatmapCell`'s
  // `React.memo` comparison isn't defeated by new function identities on
  // every hover-driven re-render. The cell's own aria-label already holds
  // the exact string the tooltip needs, so we read it off the DOM node
  // instead of closing over a per-cell `label` value.
  const handleCellMouseEnter = useCallback((e: React.MouseEvent<HTMLButtonElement>) => {
    setHoveredCell({ element: e.currentTarget, label: e.currentTarget.getAttribute("aria-label") || "" });
  }, []);
  const handleCellMouseLeave = useCallback(() => setHoveredCell(null), []);
  const handleCellFocus = useCallback((e: React.FocusEvent<HTMLButtonElement>) => {
    setHoveredCell({ element: e.currentTarget, label: e.currentTarget.getAttribute("aria-label") || "" });
  }, []);
  const handleCellBlur = useCallback(() => setHoveredCell(null), []);

  const handleGridKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const totalDays = 84;
      const target = e.target as HTMLElement | null;
      const rawIndex = target?.getAttribute("data-cell-index");
      const currentIndex =
        rawIndex !== null && rawIndex !== undefined && !Number.isNaN(Number(rawIndex))
          ? Number(rawIndex)
          : focusedIndex;

      let nextIndex: number;
      switch (e.key) {
        case "ArrowDown":
          nextIndex = currentIndex + 1;
          break;
        case "ArrowUp":
          nextIndex = currentIndex - 1;
          break;
        case "ArrowRight":
          nextIndex = currentIndex + 7;
          break;
        case "ArrowLeft":
          nextIndex = currentIndex - 7;
          break;
        case "Home":
          nextIndex = Math.floor(currentIndex / 7) * 7;
          break;
        case "End":
          nextIndex = Math.floor(currentIndex / 7) * 7 + 6;
          break;
        case "PageUp":
          nextIndex = currentIndex - 28;
          break;
        case "PageDown":
          nextIndex = currentIndex + 28;
          break;
        default:
          return;
      }

      e.preventDefault();
      const clamped = Math.max(0, Math.min(totalDays - 1, nextIndex));
      if (clamped !== focusedIndex) {
        setFocusedIndex(clamped);
      }
      const nextButton = gridRef.current?.querySelector<HTMLButtonElement>(
        `button[data-cell-index="${clamped}"]`,
      );
      nextButton?.focus();
    },
    [focusedIndex],
  );

  if (error) {
    return (
      <div className="activity-heatmap-container" data-activity-tone="error">
        <div className="activity-heatmap-header">
          <h3 className="activity-heatmap-title">Treasury Activity</h3>
          <button disabled className="ui-secondary-control text-xs" style={{ opacity: 0.5 }}>
            View as table
          </button>
        </div>
        <div className="heatmap-error-content" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "2rem 0" }}>
          <p role="alert" className="text-sm text-red-600" style={{ color: "var(--color-danger)", marginBottom: onRetry ? "1rem" : 0 }}>
            {error}
          </p>
          {onRetry && (
            <button onClick={onRetry} type="button" className="ui-secondary-control text-xs">
              Retry
            </button>
          )}
        </div>
      </div>
    );
  }

  // Generate date range for the trailing 12 weeks (84 days) ending today
  const today = new Date();
  const endDate = new Date(today);
  endDate.setHours(12, 0, 0, 0); // Normalized to avoid DST offset issues

  const dates: Date[] = buildTrailingDays(84, endDate);

  // Calculate activity counts
  const counts: Record<string, number> = {};
  if (!loading && streams) {
    streams.forEach((stream) => {
      if (stream.startDate) {
        const dateKey = stream.startDate.split("T")[0];
        counts[dateKey] = (counts[dateKey] || 0) + 1;
      }
    });
  }

  const tone = error ? "error" : loading ? "loading" : getActivityTone(counts);

  const activeDays = dates
    .map((d) => {
      const formatted = formatDate(d);
      return { dateStr: formatted, count: counts[formatted] || 0 };
    })
    .filter((day) => day.count > 0);

  const totalEvents = activeDays.reduce((sum, day) => sum + day.count, 0);
  const endDateStr = formatDate(endDate);
  const heatmapAriaLabel = `Treasury Activity Heatmap: trailing 12 weeks of stream-creation and withdrawal events ending ${endDateStr}. ${totalEvents} ${totalEvents === 1 ? "event" : "events"} across ${activeDays.length} ${activeDays.length === 1 ? "active day" : "active days"}. Use arrow keys, Home, End, PageUp, and PageDown to navigate day cells, or use the View as table toggle for a sortable list.`;

  return (
    <TreasuryChartShell
      title="Treasury Activity"
      loading={loading}
      loadingLabel="Loading treasury activity…"
      loadingFallback={
        <>
          <div className="heatmap-grid-scroll-wrapper">
            <div className="heatmap-grid-scroll-content">
              <div className="heatmap-grid" aria-hidden="true">
                {Array.from({ length: 84 }).map((_, idx) => (
                  <button
                    key={idx}
                    disabled
                    className="heatmap-cell heatmap-cell--level-0 skeleton-pulse"
                    tabIndex={-1}
                  />
                ))}
              </div>
            </div>
          </div>
          <Legend skeleton />
        </>
      }
      showDisabledToggleOnLoading
      error={error}
      onRetry={onRetry}
      showDisabledToggleOnError
      storageKey={LOCAL_STORAGE_KEY}
      views={HEATMAP_VIEWS}
      className="activity-heatmap-container"
      headerClassName="activity-heatmap-header"
      titleClassName="activity-heatmap-title"
      errorContainerClassName="heatmap-error-content"
      containerProps={{ "data-activity-tone": tone }}
      renderViews={{
        table: () => (
          <div className="heatmap-table-wrapper">
            <table
              role="table"
              className="heatmap-table"
              aria-label="Treasury activity, by date (oldest to newest), with stream-event counts"
            >
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Stream Events</th>
                </tr>
              </thead>
              <tbody>
                {activeDays.length > 0 ? (
                  activeDays.map((day) => (
                    <tr key={day.dateStr}>
                      <td>{day.dateStr}</td>
                      <td>{day.count}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={2} style={{ textAlign: "center", color: "var(--color-text-secondary)" }}>
                      No activity recorded in the trailing 12 weeks.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ),
        heatmap: () => (
          <div
            className="heatmap-visual-wrapper"
            role="img"
            aria-label={heatmapAriaLabel}
            aria-describedby={DATA_TABLE_ID}
          >
            <div className="heatmap-grid-scroll-wrapper">
              <div className="heatmap-grid-scroll-content">
                <div className="heatmap-grid">
                  {dates.map((date) => {
                    const formatted = formatDate(date);
                    const count = counts[formatted] || 0;
                    const level = getIntensityLevel(count);
                    const label = getCellLabel(formatted, count);

                    return (
                      <HeatmapCell
                        key={formatted}
                        level={level}
                        label={label}
                        onMouseEnter={handleCellMouseEnter}
                        onMouseLeave={handleCellMouseLeave}
                        onFocus={handleCellFocus}
                        onBlur={handleCellBlur}
                      />
                    );
                  })}
                </div>
              </div>
            </div>

            {/*
             * Always-present text-alternative data table — referenced by
             * `aria-describedby` on the heatmap wrapper. In heatmap mode it is
             * rendered with the project's global `.sr-only` utility so it stays
             * in the accessibility tree without cluttering the visual layout.
             * Mirrors every one of the 84 trailing days, regardless of activity,
             * so AT users never rely on color alone to recover the data.
             */}
            <table
              id={DATA_TABLE_ID}
              role="table"
              className="sr-only heatmap-data-table"
            >
              <caption>
                Treasury stream activity by day for the trailing 12 weeks
                ending {endDateStr}.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Stream events</th>
                  <th scope="col">Activity level</th>
                </tr>
              </thead>
              <tbody>
                {dates.map((date) => {
                  const formatted = formatDate(date);
                  const count = counts[formatted] || 0;
                  const level = getIntensityLevel(count);
                  return (
                    <tr key={formatted}>
                      <td>{formatted}</td>
                      <td>{count}</td>
                      <td>{INTENSITY_LABELS[level]}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <Legend />
            <HeatmapTooltip
              activeCell={hoveredCell ? hoveredCell.element : null}
              content={hoveredCell ? hoveredCell.label : ""}
            />
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          className="heatmap-visual-wrapper"
          role="img"
          aria-label={heatmapAriaLabel}
          aria-describedby={DATA_TABLE_ID}
        >
          <div className="heatmap-grid-scroll-wrapper">
            <div className="heatmap-grid-scroll-content">
              <div
                ref={gridRef}
                className="heatmap-grid"
                role="grid"
                aria-label="Treasury activity heatmap grid"
                onKeyDown={handleGridKeyDown}
              >
                {Array.from({ length: Math.ceil(dates.length / 7) }).map((_, weekIdx) => (
                  <div key={weekIdx} role="row" className="heatmap-grid-row">
                    {dates.slice(weekIdx * 7, weekIdx * 7 + 7).map((date, dayIdx) => {
                      const cellIndex = weekIdx * 7 + dayIdx;
                      const formatted = formatDate(date);
                      const count = counts[formatted] || 0;
                      const level = getIntensityLevel(count);
                      const label = getCellLabel(formatted, count);

                      return (
                        <HeatmapCell
                          key={formatted}
                          index={cellIndex}
                          isFocusable={cellIndex === focusedIndex}
                          level={level}
                          label={label}
                          onMouseEnter={handleCellMouseEnter}
                          onMouseLeave={handleCellMouseLeave}
                          onFocus={handleCellFocus}
                          onBlur={handleCellBlur}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ),
      }}
    />
  );
}

