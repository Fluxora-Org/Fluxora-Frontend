import { useState, useEffect, useMemo } from "react";
import MetricCard from "./MetricCard";
import { Metric } from "./Metric";
import { useWidgetLayout, slugify } from "./useWidgetLayout";
import WidgetTray from "./WidgetTray";
import { WidgetConfig, type GridWidget } from "./widgetLayout";
import { DemoDataBadge } from "./DemoBanner";
import { useI18n } from "../../i18n";
import {
  BREAKPOINT_LG,
  BREAKPOINT_SM,
  mediaDown,
} from "../../lib/breakpoints";
import "./Metrics.css";

interface MetricsProps {
  metrics: Metric[];
  loading?: boolean;
  error?: string | null;
  isDemoMode?: boolean;
  /**
   * Non-metric widgets (e.g. the asset treemap) that share the draggable grid,
   * the widget tray and the persisted layout with the metric cards.
   */
  extraWidgets?: GridWidget[];
}

const NO_GRID_WIDGETS: GridWidget[] = [];

interface GridItem {
  metric: Metric;
  config: WidgetConfig;
  /** Custom body for non-metric widgets. */
  content?: React.ReactNode;
}

function toPseudoMetric(widget: GridWidget): Metric {
  return { icon: widget.icon, label: widget.label, value: "", desc: "" };
}

// Inline useMediaQuery hook for md breakpoint detection (768px)
function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

  useEffect(() => {
    const media = window.matchMedia(query);
    const listener = (e: MediaQueryListEvent) => setMatches(e.matches);
    
    if (media.addEventListener) {
      media.addEventListener("change", listener);
    } else {
      media.addListener(listener);
    }

    return () => {
      if (media.removeEventListener) {
        media.removeEventListener("change", listener);
      } else {
        media.removeListener(listener);
      }
    };
  }, [query]);

  return matches;
}

export default function Metrics({
  metrics,
  loading,
  error,
  isDemoMode,
  extraWidgets = NO_GRID_WIDGETS,
}: MetricsProps) {
  const { t } = useI18n();
  const isMobile = useMediaQuery(mediaDown("md"));
  const getMetricLabel = (metric: Metric) => (metric.labelKey ? t(metric.labelKey) : metric.label);
  const {
    layout,
    reorderWidgets,
    updateWidgetSize,
    updateWidgetVisibility,
    resetLayout,
  } = useWidgetLayout(metrics, extraWidgets);

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [invalidDragOverId, setInvalidDragOverId] = useState<string | null>(null);
  
  const [announcement, setAnnouncement] = useState("");
  const [focusTargetId, setFocusTargetId] = useState<string | null>(null);

  // Column count mirrors the CSS grid: grid-cols-1 / sm:grid-cols-2 / lg:grid-cols-3
  // Return column count based on viewport width
  const getGridCols = () => {
    if (window.innerWidth >= BREAKPOINT_LG) return 3;
    if (window.innerWidth >= BREAKPOINT_SM) return 2;
    return 1;
  };

  /**
   * Swap two widgets' grid positions and persist the result.
   *
   * `reorderWidgets` derives `order` from array position, so the swap is done
   * on a position-sorted copy (swapping only the `order` fields would be
   * normalised straight back by `reorderWidgets`). State objects are never
   * mutated in place.
   */
  const swapWidgets = (sourceId: string, targetId: string): boolean => {
    const sorted = [...layout.widgets].sort((a, b) => a.order - b.order);
    const srcIdx = sorted.findIndex((w) => w.id === sourceId);
    const destIdx = sorted.findIndex((w) => w.id === targetId);
    if (srcIdx === -1 || destIdx === -1) return false;
    [sorted[srcIdx], sorted[destIdx]] = [sorted[destIdx], sorted[srcIdx]];
    reorderWidgets(sorted);
    return true;
  };

  // Keyboard reorder handler
  const handleKeyboardMove = (id: string, direction: "left" | "right" | "up" | "down") => {
    const { visible } = orderedMetrics;
    const idx = visible.findIndex((item) => item.config.id === id);
    if (idx === -1) return;

    const cols = getGridCols();
    let targetIdx = idx;
    if (direction === "left") {
      targetIdx = idx - 1;
    } else if (direction === "right") {
      targetIdx = idx + 1;
    } else if (direction === "up") {
      targetIdx = idx - cols;
    } else if (direction === "down") {
      targetIdx = idx + cols;
    }

    if (targetIdx >= 0 && targetIdx < visible.length) {
      if (swapWidgets(id, visible[targetIdx].config.id)) {
        setFocusTargetId(id);

        const label = getMetricLabel(visible[idx].metric);
        setAnnouncement(
          t("treasury.metrics.movedAnnouncement", {
            label,
            position: targetIdx + 1,
            total: visible.length,
          })
        );
      }
    }
  };

  // Mobile reorder handler (Up / Down buttons)
  const handleMobileSwap = (id: string, currentIdx: number, targetIdx: number) => {
    const { visible } = orderedMetrics;
    if (targetIdx >= 0 && targetIdx < visible.length) {
      if (swapWidgets(id, visible[targetIdx].config.id)) {
        const label = getMetricLabel(visible[currentIdx].metric);
        setAnnouncement(
          t("treasury.metrics.movedAnnouncement", {
            label,
            position: targetIdx + 1,
            total: visible.length,
          })
        );
      }
    }
  };

  // Focus restoration hook after layout change
  useEffect(() => {
    if (focusTargetId) {
      const cardEl = document.querySelector(`[data-widget-id="${focusTargetId}"]`);
      if (cardEl) {
        const moveBtn = cardEl.querySelector(".keyboard-move-btn") as HTMLElement;
        if (moveBtn) {
          moveBtn.focus();
        }
      }
      setFocusTargetId(null);
    }
  }, [focusTargetId, layout.widgets]);

  // Order metrics based on layout configuration
  const orderedMetrics = useMemo(() => {
    const sortedConfigs = [...layout.widgets].sort((a, b) => a.order - b.order);
    const visible: GridItem[] = [];
    const hidden: { metric: Metric; id: string }[] = [];

    sortedConfigs.forEach((config) => {
      const match = metrics.find((m) => slugify(m.label) === config.id);
      const extra = match ? undefined : extraWidgets.find((w) => w.id === config.id);
      const metric = match ?? (extra ? toPseudoMetric(extra) : undefined);
      if (metric) {
        if (config.visible) {
          visible.push({ metric, config, content: extra?.content });
        } else {
          hidden.push({ metric, id: config.id });
        }
      }
    });

    // Merge check: catch any incoming metrics missing in the layout configuration
    metrics.forEach((m) => {
      const id = slugify(m.label);
      if (!sortedConfigs.some((w) => w.id === id)) {
        visible.push({
          metric: m,
          config: { id, size: "1x1", visible: true, order: sortedConfigs.length },
        });
      }
    });

    return { visible, hidden };
  }, [layout.widgets, metrics, extraWidgets]);

  // Drag and Drop Event Handlers
  const handleDragStart = (e: React.DragEvent, id: string) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
    setDraggedId(id);
  };

  const handleDragEnd = () => {
    setDraggedId(null);
    setDragOverId(null);
    setInvalidDragOverId(null);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDragEnter = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    if (draggedId && draggedId !== targetId) {
      setDragOverId(targetId);
    }
  };

  const handleDragLeave = (targetId: string) => {
    if (dragOverId === targetId) {
      setDragOverId(null);
    }
  };

  const handleDrop = (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    const sourceId = e.dataTransfer.getData("text/plain") || draggedId;
    if (sourceId && sourceId !== targetId) {
      const { visible } = orderedMetrics;
      const sourceIdx = visible.findIndex((item) => item.config.id === sourceId);
      const targetIdx = visible.findIndex((item) => item.config.id === targetId);

      if (sourceIdx !== -1 && targetIdx !== -1) {
        if (swapWidgets(sourceId, targetId)) {
          const label = getMetricLabel(visible[sourceIdx].metric);
          setAnnouncement(
            t("treasury.metrics.movedAnnouncement", {
              label,
              position: targetIdx + 1,
              total: visible.length,
            })
          );
        }
      }
    }
    setDraggedId(null);
    setDragOverId(null);
  };

  // Drag over Widget Tray (Invalid Targets)
  const handleTrayDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleTrayDragEnter = (e: React.DragEvent, id: string) => {
    e.preventDefault();
    if (draggedId) {
      setInvalidDragOverId(id);
    }
  };

  const handleTrayDragLeave = (_e: React.DragEvent, id: string) => {
    if (invalidDragOverId === id) {
      setInvalidDragOverId(null);
    }
  };

  const handleTrayDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setInvalidDragOverId(null);
    setDraggedId(null);
  };

  // Rendering loading / error states exactly as they are currently
  if (loading) {
    return (
      <p role="status" className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
        {t("treasury.metrics.loading")}
      </p>
    );
  }

  if (error) {
    return (
      <p role="alert" className="text-sm" style={{ color: "var(--color-danger)" }}>
        {error}
      </p>
    );
  }

  const { visible, hidden } = orderedMetrics;
  const cols = getGridCols();

  return (
    <div>
      {/* Live Region for screen reader announcements */}
      <div role="status" aria-live="polite" className="sr-only">
        {announcement}
      </div>

      <section
        className="metrics-grid-container"
        aria-label={t("treasury.metrics.sectionAria")}
      >
        <div className="flex items-center gap-3 mb-4">
          {isDemoMode && <DemoDataBadge />}
        </div>
        <div
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6 items-stretch"
        >
        {/* Non-metric widgets (e.g. the treemap) do not count as metric cards. */}
        {!visible.some((item) => item.content === undefined) && (
          <p className="text-sm col-span-full" style={{ color: "var(--color-text-secondary)" }}>
            {t("treasury.metrics.empty")}
          </p>
        )}
        {visible.map((item, idx) => {
            const isDragging = draggedId === item.config.id;
            const isDragOver = dragOverId === item.config.id;
            
            const colSpan = item.config.size === "2x1" ? "sm:col-span-2 col-span-1" : "col-span-1";

            // Mobile-only Up/Down Buttons props
            const mobileReorderButtons = isMobile ? (
              <div style={{ display: "flex", gap: "2px" }} onClick={(e) => e.stopPropagation()}>
                <button
                  disabled={idx === 0}
                  onClick={() => handleMobileSwap(item.config.id, idx, idx - 1)}
                  aria-label={t("treasury.metrics.moveUpAria", { label: getMetricLabel(item.metric) })}
                  style={{
                    background: "var(--color-surface-default)",
                    border: "1px solid var(--color-border-default)",
                    borderRadius: "var(--radius-sm)",
                    color: idx === 0 ? "var(--color-text-muted)" : "var(--color-text-secondary)",
                    padding: "2px 6px",
                    font: "var(--font-label-sm)",
                    cursor: idx === 0 ? "not-allowed" : "pointer",
                  }}
                >
                  ▲
                </button>
                <button
                  disabled={idx === visible.length - 1}
                  onClick={() => handleMobileSwap(item.config.id, idx, idx + 1)}
                  aria-label={t("treasury.metrics.moveDownAria", { label: getMetricLabel(item.metric) })}
                  style={{
                    background: "var(--color-surface-default)",
                    border: "1px solid var(--color-border-default)",
                    borderRadius: "var(--radius-sm)",
                    color: idx === visible.length - 1 ? "var(--color-text-muted)" : "var(--color-text-secondary)",
                    padding: "2px 6px",
                    font: "var(--font-label-sm)",
                    cursor: idx === visible.length - 1 ? "not-allowed" : "pointer",
                  }}
                >
                  ▼
                </button>
              </div>
            ) : undefined;

            // Keyboard-only reorder menus
            const keyboardMoveMenu = !isMobile ? {
              onMoveLeft: () => handleKeyboardMove(item.config.id, "left"),
              onMoveRight: () => handleKeyboardMove(item.config.id, "right"),
              onMoveUp: () => handleKeyboardMove(item.config.id, "up"),
              onMoveDown: () => handleKeyboardMove(item.config.id, "down"),
              canMoveLeft: idx > 0,
              canMoveRight: idx < visible.length - 1,
              canMoveUp: idx >= cols,
              canMoveDown: idx + cols < visible.length,
            } : undefined;

            return (
              <div
                key={item.config.id}
                data-widget-id={item.config.id}
                className={`${colSpan} ${isDragOver ? "widget-drop-valid" : ""} ${isDragging ? "widget-dragging" : ""}`}
                style={{
                  transition: "all var(--transition-base)",
                  borderRadius: "var(--radius-xl)",
                }}
              >
                <MetricCard
                  {...item.metric}
                  draggable={!isMobile}
                  onDragStart={(e) => handleDragStart(e, item.config.id)}
                  onDragEnd={handleDragEnd}
                  onDragOver={handleDragOver}
                  onDragEnter={(e) => handleDragEnter(e, item.config.id)}
                  onDragLeave={() => handleDragLeave(item.config.id)}
                  onDrop={(e) => handleDrop(e, item.config.id)}
                  isDragging={isDragging}
                  onResize={(size) => updateWidgetSize(item.config.id, size)}
                  onHide={() => updateWidgetVisibility(item.config.id, false)}
                  currentSize={item.config.size}
                  reorderButtons={mobileReorderButtons}
                  moveMenuOptions={keyboardMoveMenu}
                >
                  {item.content}
                </MetricCard>
              </div>
            );
          })}
        </div>
      </section>

      {/* Widget Tray panel for customization */}
      <WidgetTray
        hiddenWidgets={hidden}
        onRestore={(id) => updateWidgetVisibility(id, true)}
        onResetAll={resetLayout}
        onDragOver={handleTrayDragOver}
        onDragEnter={handleTrayDragEnter}
        onDragLeave={handleTrayDragLeave}
        onDrop={handleTrayDrop}
        invalidDragOverId={invalidDragOverId}
      />
    </div>
  );
}



