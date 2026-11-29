import { useState } from "react";
import { formatUsageCost, formatUsageTokens, usageAxisTicks, usageTotalTokens } from "@/lib/usage-format";
import { cn } from "@/lib/utils";
import type { UsageGroup } from "@/types/usage";

export type UsageMeasure = "tokens" | "cost";

type Series = { name: string; color: string; value: (day: UsageGroup) => number };

const tokenSeries: Series[] = [
  { name: "Input", color: "#358ff3", value: (day) => day.inputTokens },
  { name: "Output", color: "#28d26e", value: (day) => day.outputTokens },
  { name: "Cache", color: "#966eff", value: (day) => day.cacheReadTokens + day.cacheWriteTokens },
  { name: "Reasoning", color: "#ff9632", value: (day) => day.reasoningTokens },
];
const costSeries: Series[] = [{ name: "Estimated cost", color: "#358ff3", value: (day) => day.costUsd ?? 0 }];

const shortDay = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const longDay = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
const compactUsd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});

function dayDate(day: UsageGroup): Date {
  return new Date(day.startedAt ?? 0);
}

/** Up to `limit` evenly spread day indexes, always with the first and the last. */
function labelIndexes(count: number, limit: number): number[] {
  if (count <= limit) return Array.from({ length: count }, (_, index) => index);
  return [...new Set(Array.from({ length: limit }, (_, index) => Math.round((index * (count - 1)) / (limit - 1))))];
}

/**
 * Daily usage as overlaid areas: one for cost, or one per token category. Pointing at the plot,
 * or moving through it with the arrow keys, shows that day's breakdown below it.
 */
export function UsageChart({
  days,
  measure,
  onSelectDay,
}: {
  days: UsageGroup[];
  measure: UsageMeasure;
  onSelectDay?: (day: string) => void;
}): React.JSX.Element {
  const [hovered, setHovered] = useState<number | null>(null);
  const series = measure === "cost" ? costSeries : tokenSeries;
  const values = series.map((entry) => days.map(entry.value));
  const ticks = usageAxisTicks(Math.max(0, ...values.flat()));
  const max = ticks.at(-1)!;
  const formatAxis = (value: number) => (measure === "cost" ? compactUsd.format(value) : formatUsageTokens(value));
  // A single day has no line to draw between points, so it spans the plot.
  const x = (index: number) => (days.length > 1 ? (index / (days.length - 1)) * 100 : 50);
  const y = (value: number) => 100 - (value / max) * 100;
  const active = hovered !== null && hovered < days.length ? hovered : null;
  const activeDay = active === null ? null : days[active]!;

  // The largest series is drawn first so the smaller ones stay visible on top of it.
  const drawOrder = series.map((_, index) => index).sort((a, b) => Math.max(...values[b]!) - Math.max(...values[a]!));
  const line = (points: number[]) =>
    days.length > 1
      ? points.map((value, index) => `${index === 0 ? "M" : "L"}${x(index)},${y(value)}`).join(" ")
      : `M0,${y(points[0] ?? 0)} L100,${y(points[0] ?? 0)}`;

  function hoverAt(event: React.PointerEvent<HTMLDivElement>): void {
    const bounds = event.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (event.clientX - bounds.left) / Math.max(1, bounds.width)));
    setHovered(Math.round(fraction * (days.length - 1)));
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const last = days.length - 1;
    const next =
      event.key === "ArrowLeft"
        ? Math.max(0, (active ?? days.length) - 1)
        : event.key === "ArrowRight"
          ? Math.min(last, (active ?? -1) + 1)
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next !== null) {
      event.preventDefault();
      setHovered(next);
    } else if (event.key === "Enter" && activeDay && onSelectDay) {
      event.preventDefault();
      onSelectDay(activeDay.key);
    } else if (event.key === "Escape") {
      setHovered(null);
    }
  }

  const describe = (day: UsageGroup) =>
    `${longDay.format(dayDate(day))}: ${formatUsageTokens(usageTotalTokens(day))} tokens, ${formatUsageCost(day.costUsd)}`;

  return (
    <div onPointerLeave={() => setHovered(null)}>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 px-1">
        {series.map((entry) => (
          <span key={entry.name} className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span className="size-2 rounded-[2px]" style={{ backgroundColor: entry.color }} />
            {entry.name}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-[3.5rem_minmax(0,1fr)] gap-x-2">
        <div className="relative h-56" aria-hidden="true">
          {ticks.map((tick) => (
            <span
              key={tick}
              className="absolute right-0 -translate-y-1/2 font-mono text-xs tabular-nums text-muted-foreground"
              style={{ top: `${y(tick)}%` }}
            >
              {formatAxis(tick)}
            </span>
          ))}
        </div>
        <div
          role="slider"
          tabIndex={0}
          aria-label="Daily usage. Use the arrow keys to read a day."
          aria-valuemin={0}
          aria-valuemax={Math.max(0, days.length - 1)}
          aria-valuenow={active ?? Math.max(0, days.length - 1)}
          aria-valuetext={activeDay ? describe(activeDay) : "No day selected"}
          data-usage-chart=""
          className="relative h-56 cursor-crosshair rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onPointerMove={hoverAt}
          onPointerDown={hoverAt}
          onKeyDown={onKeyDown}
        >
          <svg
            className="absolute inset-0 size-full overflow-visible"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {ticks.map((tick) => (
              <line
                key={tick}
                x1="0"
                x2="100"
                y1={y(tick)}
                y2={y(tick)}
                className="stroke-border"
                strokeDasharray={tick === 0 ? undefined : "3 3"}
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {drawOrder.map((index) => {
              const path = line(values[index]!);
              return (
                <g key={series[index]!.name}>
                  <path d={`${path} L100,100 L0,100 Z`} fill={series[index]!.color} fillOpacity={0.16} />
                  <path
                    d={path}
                    fill="none"
                    stroke={series[index]!.color}
                    strokeWidth={1.5}
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              );
            })}
          </svg>
          {active !== null ? (
            <>
              <span
                className="pointer-events-none absolute inset-y-0 w-px bg-foreground/25"
                style={{ left: `${x(active)}%` }}
              />
              {series.map((entry, index) => (
                <span
                  key={entry.name}
                  className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card"
                  style={{ left: `${x(active)}%`, top: `${y(values[index]![active]!)}%`, backgroundColor: entry.color }}
                />
              ))}
            </>
          ) : null}
        </div>

        <div />
        <div className="relative mt-2 h-4" aria-hidden="true">
          {labelIndexes(days.length, 7).map((index) => (
            <span
              key={days[index]!.key}
              className={cn(
                "absolute whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground",
                index === 0 ? "translate-x-0" : index === days.length - 1 ? "-translate-x-full" : "-translate-x-1/2",
              )}
              style={{ left: `${days.length > 1 ? x(index) : 0}%` }}
            >
              {shortDay.format(dayDate(days[index]!))}
            </span>
          ))}
        </div>
      </div>

      <div
        className="mt-3 flex min-h-10 flex-wrap items-center gap-x-4 gap-y-1 border-t border-border px-1 pt-2 text-xs"
        data-usage-chart-breakdown=""
      >
        {activeDay ? (
          <>
            <span className="font-medium">{longDay.format(dayDate(activeDay))}</span>
            {series.map((entry) => (
              <span key={entry.name} className="flex items-center gap-1.5 text-muted-foreground">
                <span className="size-2 rounded-[2px]" style={{ backgroundColor: entry.color }} />
                {entry.name}
                <span className="tabular-nums text-foreground">
                  {measure === "cost" ? formatUsageCost(activeDay.costUsd) : formatUsageTokens(entry.value(activeDay))}
                </span>
              </span>
            ))}
            <span className="ml-auto tabular-nums text-muted-foreground">
              {formatUsageTokens(usageTotalTokens(activeDay))} tokens · {formatUsageCost(activeDay.costUsd)}
            </span>
            {onSelectDay ? (
              <button
                type="button"
                className="rounded-md px-1.5 py-1 font-medium hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onClick={() => onSelectDay(activeDay.key)}
              >
                View day
              </button>
            ) : null}
          </>
        ) : (
          <span className="text-muted-foreground">Hover the chart for a daily breakdown</span>
        )}
      </div>
    </div>
  );
}
