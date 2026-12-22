import type { ReactNode } from "react";
import type { TranslationKey } from "../../i18n";

export interface MetricToken {
  asset: string;
  amount: number;
}

export interface Metric {
  // icon can be a URL string, an emoji, or a full React node such as an <img />
  icon: ReactNode;
  label: string;
  /** Optional i18n key for the metric label; takes precedence over `label` when rendering. */
  labelKey?: TranslationKey;
  value: string;
  tokens?: MetricToken[];
  desc: string;
  /** Optional i18n key for the metric description; takes precedence over `desc` when rendering. */
  descKey?: TranslationKey;
  /** Optional trend data for the rate-of-change sparkline (e.g. last N data points). */
  trend?: number[];
}
