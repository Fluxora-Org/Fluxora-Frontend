import { formatNumber } from "../../lib/formatters";

interface SparklineProps {
  data: number[];
  width?: number;
  height?: number;
  color?: string;
}

export default function Sparkline({ data, width = 80, height = 32, color = "var(--color-accent-primary)" }: SparklineProps) {
  const clean = data.filter(Number.isFinite);
  if (clean.length < 2) return null;

  const min = Math.min(...clean);
  const max = Math.max(...clean);
  const range = max - min || 1;

  const points = clean.map((v, i) => {
    const x = (i / (clean.length - 1)) * width;
    const y = height - ((v - min) / range) * height;
    return `${x},${y}`;
  }).join(" ");

  const change = clean[clean.length - 1] - clean[0];
  const trendLabel = change === 0
    ? "Trend: flat"
    : `Trend: ${change > 0 ? "up" : "down"} ${formatNumber(
      clean[0] === 0 ? Math.abs(change) : Math.abs((change / clean[0]) * 100),
      2,
    )}${clean[0] === 0 ? "" : "%"}`;

  return (
    <svg
      width={width}
      height={height}
      role="img"
      aria-label={trendLabel}
      style={{ display: "block" }}
    >
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
