import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  Tooltip,
} from "recharts";
import { outcomeLabel, splitPercentages, type AggregateSnapshotDTO, type QuestionOutcomes } from "@mitro/shared";

export type TrendRange = "1h" | "24h" | "7d" | "all";

interface TrendChartProps {
  snapshots: AggregateSnapshotDTO[];
  range: TrendRange;
  onRangeChange: (range: TrendRange) => void;
  outcomes: QuestionOutcomes;
  /** Live crowd aggregate so the chart's right-hand endpoint always matches the current gauge. */
  currentAggregate?: { yesWeightedPct: number; totalVotes: number };
  /** When the surrounding card already names the two lines. */
  hideLegend?: boolean;
}

interface TrendPoint extends AggregateSnapshotDTO {
  noWeightedPct: number;
  t: number;
}

const YES_COLOR = "var(--good)";
const NO_COLOR = "var(--critical)";

const RANGE_OPTIONS: { value: TrendRange; label: string }[] = [
  { value: "1h", label: "1H" },
  { value: "24h", label: "24H" },
  { value: "7d", label: "7D" },
  { value: "all", label: "ALL" },
];

function formatTick(t: number, range: TrendRange): string {
  const d = new Date(t);
  // Short ranges are read as times of day; longer ones span multiple days,
  // where a bare time-of-day tick ("2:14 PM") would be ambiguous about which day.
  if (range === "1h" || range === "24h") {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function formatPointTimestamp(ts: string): string {
  const d = new Date(ts);
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

function TrendTooltip({
  active,
  payload,
  labels,
}: {
  active?: boolean;
  payload?: Array<{ payload: TrendPoint }>;
  labels: { yes: string; no: string };
}) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="trend-tooltip">
      <div className="trend-tooltip__row">
        <span className="trend-tooltip__dot" style={{ background: YES_COLOR }} />
        {labels.yes} <strong>{point.yesWeightedPct.toFixed(1)}%</strong>
      </div>
      <div className="trend-tooltip__row">
        <span className="trend-tooltip__dot" style={{ background: NO_COLOR }} />
        {labels.no} <strong>{point.noWeightedPct.toFixed(1)}%</strong>
      </div>
      <div className="trend-tooltip__meta">
        {point.totalVotes} vote{point.totalVotes === 1 ? "" : "s"} · {formatPointTimestamp(point.timestamp)}
      </div>
    </div>
  );
}

// Recharts has no built-in "label only the last point" primitive, so a label
// renderer that no-ops for every index but the last is how an end-of-line
// callout (Polymarket-style) gets drawn without a second overlaid chart.
function makeEndLabel(color: string, name: string, lastIndex: number) {
  return function EndLabel(props: { x?: number; y?: number; index?: number; value?: number }) {
    const { x, y, index, value } = props;
    if (index !== lastIndex || x === undefined || y === undefined || value === undefined) return <g />;
    return (
      <g>
        <circle cx={x} cy={y} r={4} fill={color} stroke="var(--surface-1)" strokeWidth={2} />
        <text x={x + 8} y={y - 4} fontSize={11} fill="var(--muted)">
          {name}
        </text>
        <text x={x + 8} y={y + 12} fontSize={14} fontWeight={800} fill={color}>
          {Math.round(value)}%
        </text>
      </g>
    );
  };
}

/** The end-of-line callout only has ~48px of right margin. */
function shortLabel(label: string): string {
  return label.length > 7 ? `${label.slice(0, 6)}…` : label;
}

export function TrendChart({ snapshots, range, onRangeChange, outcomes, currentAggregate, hideLegend }: TrendChartProps) {
  const labels = { yes: outcomeLabel(outcomes, "YES"), no: outcomeLabel(outcomes, "NO") };
  const abClass = outcomes.type === "AB" ? " is-ab" : "";
  const legend = hideLegend ? (
    <span />
  ) : (
    <div className="trend-chart__legend">
      <span className="trend-chart__legend-item">
        <span className="trend-chart__legend-dot" style={{ background: YES_COLOR }} /> {labels.yes}
      </span>
      <span className="trend-chart__legend-item">
        <span className="trend-chart__legend-dot" style={{ background: NO_COLOR }} /> {labels.no}
      </span>
    </div>
  );
  const rangeTabs = (
    <div className="sort-tabs">
      {RANGE_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className={range === opt.value ? "is-active" : ""}
          onClick={() => onRangeChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );

  if (snapshots.length < 2) {
    return (
      <div className={`trend-chart${abClass}`}>
        <div className="trend-chart__header">
          {legend}
          {rangeTabs}
        </div>
        <div className="trend-chart--empty">No votes yet in this window — try a wider range.</div>
      </div>
    );
  }

  const base: TrendPoint[] = snapshots.map((s) => {
    const { yes, no } = splitPercentages(s.yesWeightedPct);
    return {
      ...s,
      yesWeightedPct: yes,
      noWeightedPct: no,
      t: new Date(s.timestamp).getTime(),
    };
  });
  const data = [...base];
  if (currentAggregate && currentAggregate.totalVotes > 0 && data.length > 0) {
    const live = splitPercentages(currentAggregate.yesWeightedPct);
    const tail = data[data.length - 1];
    if (tail.yesWeightedPct !== live.yes || tail.totalVotes !== currentAggregate.totalVotes) {
      data.push({
        timestamp: new Date().toISOString(),
        yesWeightedPct: live.yes,
        noWeightedPct: live.no,
        totalVotes: currentAggregate.totalVotes,
        t: Math.max(Date.now(), tail.t + 1000),
      });
    }
  }
  const lastIndex = data.length - 1;
  // A short history under a wide range would otherwise repeat the same date on every tick.
  const spanMs = data[lastIndex].t - data[0].t;

  return (
    <div className={`trend-chart${abClass}`}>
      <div className="trend-chart__header">
        {legend}
        {rangeTabs}
      </div>
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={data} margin={{ top: 8, right: 48, left: -4, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--gridline)" />
          <XAxis
            dataKey="t"
            type="number"
            domain={["dataMin", "dataMax"]}
            tickFormatter={(t: number) => formatTick(t, spanMs < 36 * 60 * 60 * 1000 ? "24h" : range)}
            tick={{ fill: "var(--muted)", fontSize: 12 }}
            axisLine={{ stroke: "var(--baseline)" }}
            tickLine={false}
            minTickGap={32}
          />
          <YAxis
            domain={[0, 100]}
            tick={{ fill: "var(--muted)", fontSize: 12 }}
            axisLine={false}
            tickLine={false}
            width={36}
          />
          <ReferenceLine y={50} stroke="var(--baseline)" strokeDasharray="4 4" />
          <Tooltip content={<TrendTooltip labels={labels} />} cursor={{ stroke: "var(--baseline)", strokeWidth: 1 }} />
          <Line
            type="monotone"
            dataKey="yesWeightedPct"
            name={labels.yes}
            stroke={YES_COLOR}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, fill: YES_COLOR }}
            isAnimationActive={false}
            label={makeEndLabel(YES_COLOR, shortLabel(labels.yes), lastIndex)}
          />
          <Line
            type="monotone"
            dataKey="noWeightedPct"
            name={labels.no}
            stroke={NO_COLOR}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4, fill: NO_COLOR }}
            isAnimationActive={false}
            label={makeEndLabel(NO_COLOR, shortLabel(labels.no), lastIndex)}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
