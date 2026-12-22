import {
  useEffect,
  useState,
  type HTMLAttributes,
  type ReactNode,
} from "react";
import { useI18n, type TranslationKey } from "../../i18n";
import { mediaDown, type BreakpointName } from "../../lib/breakpoints";
import { DemoDataBadge } from "./DemoBanner";
import { useChartViewPreference } from "./useChartViewPreference";
import "./TreasuryChartShell.css";

export type TreasuryChartView = "diagram" | "heatmap" | "treemap" | "table";

const VIEW_AS_LABEL_KEYS: Record<TreasuryChartView, TranslationKey> = {
  table: "treasuryChart.viewAs.table",
  diagram: "treasuryChart.viewAs.diagram",
  heatmap: "treasuryChart.viewAs.heatmap",
  treemap: "treasuryChart.viewAs.treemap",
};

export interface TreasuryChartShellRenderContext {
  isForcedTable: boolean;
}

export interface TreasuryChartShellContainerProps
  extends HTMLAttributes<HTMLDivElement> {
  "data-state"?: string;
  "data-view"?: string;
  "data-activity-tone"?: string;
}

export interface TreasuryChartShellProps<
  V extends TreasuryChartView = TreasuryChartView,
> {
  title?: string;
  showTitle?: boolean;
  titleId?: string;
  isDemoMode?: boolean;
  loading?: boolean;
  loadingFallback?: ReactNode;
  loadingLabel?: string;
  error?: string | null;
  onRetry?: () => void;
  isEmpty?: boolean;
  emptyText?: string;
  storageKey: string;
  /** Ordered pair of views: `[primaryChartView, alternateView]` (typically `"table"`). */
  views: readonly [V, V];
  defaultView?: V;
  /** Breakpoint at and below which the table view is forced and the toggle is hidden. */
  forceTableBelow?: BreakpointName;
  tableId?: string;
  className?: string;
  headerClassName?: string;
  titleGroupClassName?: string;
  titleClassName?: string;
  toggleClassName?: string;
  errorContainerClassName?: string;
  errorTextClassName?: string;
  emptyClassName?: string;
  containerProps?: TreasuryChartShellContainerProps;
  showDisabledToggleOnError?: boolean;
  showDisabledToggleOnLoading?: boolean;
  hideHeaderOnError?: boolean;
  /** Render callbacks keyed by view id, invoked only for the active view. */
  renderViews?: Partial<Record<V, (context: TreasuryChartShellRenderContext) => ReactNode>>;
  /** Optional content always mounted after the active view (e.g. an accessible table backing `aria-describedby`). */
  afterView?: (view: V, context: TreasuryChartShellRenderContext) => ReactNode;
}

function joinClasses(...parts: Array<string | undefined | false>): string {
  return parts.filter(Boolean).join(" ");
}

function useIsBelowBreakpoint(breakpoint?: BreakpointName): boolean {
  const query = breakpoint ? mediaDown(breakpoint) : null;

  const [matches, setMatches] = useState<boolean>(() => {
    if (
      !query ||
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (
      !query ||
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      setMatches(false);
      return undefined;
    }

    const mql = window.matchMedia(query);
    const handler = () => setMatches(mql.matches);
    handler();
    mql.addEventListener?.("change", handler);
    return () => mql.removeEventListener?.("change", handler);
  }, [query]);

  return matches;
}

/**
 * Shared container shell for Treasury overview visualizations
 * (`TreasuryFlowSankey`, `ActivityHeatmap`, `TreasuryAssetTreemap`).
 *
 * Centralizes header layout, demo badge display, view-toggle semantics
 * (`aria-pressed`), safe preference persistence via `useChartViewPreference`,
 * loading/error/empty states, and responsive table fallback below a declared
 * design-system breakpoint.
 */
export default function TreasuryChartShell<
  V extends TreasuryChartView = TreasuryChartView,
>({
  title,
  showTitle = true,
  titleId,
  isDemoMode = false,
  loading = false,
  loadingFallback,
  loadingLabel,
  error = null,
  onRetry,
  isEmpty = false,
  emptyText,
  storageKey,
  views,
  defaultView,
  forceTableBelow,
  tableId,
  className,
  headerClassName,
  titleGroupClassName,
  titleClassName,
  toggleClassName,
  errorContainerClassName,
  errorTextClassName,
  emptyClassName,
  containerProps,
  showDisabledToggleOnError = false,
  showDisabledToggleOnLoading = false,
  hideHeaderOnError = false,
  renderViews,
  afterView,
}: TreasuryChartShellProps<V>) {
  const { t } = useI18n();
  const [primaryView, secondaryView] = views;
  const [preferredView, setPreferredView] = useChartViewPreference<V>(
    storageKey,
    defaultView ?? primaryView,
    views,
  );
  const isForcedTable = useIsBelowBreakpoint(forceTableBelow);
  const effectiveView: V = isForcedTable ? secondaryView : preferredView;
  const isSecondaryActive = effectiveView === secondaryView;
  const nextView: V = isSecondaryActive ? primaryView : secondaryView;
  const toggleLabel = t(VIEW_AS_LABEL_KEYS[nextView]);
  const rootClassName = joinClasses("treasury-chart-shell", className);
  const resolvedHeaderClassName = joinClasses(
    "treasury-chart-shell-header",
    headerClassName,
  );
  const resolvedTitleGroupClassName = joinClasses(
    "treasury-chart-shell-title-group",
    titleGroupClassName,
  );
  const resolvedTitleClassName = joinClasses(
    "treasury-chart-shell-title",
    titleClassName,
  );
  const resolvedToggleClassName = joinClasses(
    "ui-secondary-control text-xs treasury-chart-shell-toggle",
    toggleClassName,
  );

  const renderHeader = (showToggle: boolean, disabled = false) => (
    <div className={resolvedHeaderClassName}>
      <div className={resolvedTitleGroupClassName}>
        {showTitle && title && (
          <h3 id={titleId} className={resolvedTitleClassName}>
            {title}
          </h3>
        )}
        {isDemoMode && <DemoDataBadge />}
      </div>
      {showToggle && !isForcedTable && (
        <button
          type="button"
          className={resolvedToggleClassName}
          disabled={disabled}
          aria-pressed={disabled ? false : isSecondaryActive}
          aria-controls={disabled ? undefined : tableId}
          onClick={disabled ? undefined : () => setPreferredView(nextView)}
        >
          {disabled ? t(VIEW_AS_LABEL_KEYS[secondaryView]) : toggleLabel}
        </button>
      )}
    </div>
  );

  if (error) {
    return (
      <div
        {...containerProps}
        className={joinClasses(rootClassName, containerProps?.className)}
        data-state="error"
      >
        {!hideHeaderOnError && renderHeader(showDisabledToggleOnError, true)}
        <div
          className={joinClasses(
            "treasury-chart-shell-message",
            errorContainerClassName,
          )}
        >
          <p
            role="alert"
            className={joinClasses(
              "treasury-chart-shell-error",
              errorTextClassName,
            )}
          >
            {error}
          </p>
          {onRetry && (
            <button
              type="button"
              className="ui-secondary-control text-xs"
              onClick={onRetry}
            >
              {t("treasuryChart.retry")}
            </button>
          )}
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div
        {...containerProps}
        className={joinClasses(rootClassName, containerProps?.className)}
        data-state="loading"
        aria-busy="true"
      >
        {renderHeader(showDisabledToggleOnLoading, true)}
        {loadingFallback}
        <span role="status" className="sr-only">
          {loadingLabel ?? t("treasuryChart.loading")}
        </span>
      </div>
    );
  }

  if (isEmpty) {
    return (
      <div
        {...containerProps}
        className={joinClasses(rootClassName, containerProps?.className)}
        data-state="empty"
      >
        {renderHeader(false)}
        {emptyText && <p className={emptyClassName}>{emptyText}</p>}
      </div>
    );
  }

  const context: TreasuryChartShellRenderContext = { isForcedTable };
  const activeRenderer = renderViews?.[effectiveView];

  return (
    <div
      {...containerProps}
      className={joinClasses(rootClassName, containerProps?.className)}
      data-view={containerProps?.["data-view"] ?? effectiveView}
    >
      {renderHeader(true)}
      {activeRenderer?.(context)}
      {afterView?.(effectiveView, context)}
    </div>
  );
}
