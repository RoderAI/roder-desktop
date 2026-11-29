import type { UsageTokenCounts } from "@/types/usage";

const tokenUnits = [
  [1_000, "K"],
  [1_000_000, "M"],
  [1_000_000_000, "B"],
  [1_000_000_000_000, "T"],
] as const;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function usageTotalTokens(counts: UsageTokenCounts): number {
  return (
    counts.inputTokens + counts.outputTokens + counts.cacheReadTokens + counts.cacheWriteTokens + counts.reasoningTokens
  );
}

/** `950`, `1.2K`, `18.7M`, `7.6B`: at most one decimal, and no trailing `.0`. */
export function formatUsageTokens(value: number): string {
  let unit = tokenUnits.findLastIndex(([base]) => value >= base);
  if (unit === -1) return String(Math.round(value));
  const tenths = (index: number) => Math.round((value * 10) / tokenUnits[index]![0]);
  // 999,950 rounds to 1000.0K, which reads better as 1M.
  if (tenths(unit) >= 10_000 && unit + 1 < tokenUnits.length) unit += 1;
  const rounded = tenths(unit);
  const whole = Math.floor(rounded / 10);
  return `${whole >= 10_000 ? whole.toLocaleString("en-US") : whole}${rounded % 10 ? `.${rounded % 10}` : ""}${tokenUnits[unit]![1]}`;
}

/** Unknown cost is "N/A", never a zero. */
export function formatUsageCost(value: number | null | undefined): string {
  return typeof value === "number" && Number.isFinite(value) ? usd.format(value) : "N/A";
}

export function formatUsageShare(percent: number): string {
  return `${percent.toFixed(1)}%`;
}

/** `+13% vs prior`, or null when there is nothing to compare with. */
export function formatUsageDelta(value: number | null | undefined, previous: number | null | undefined): string | null {
  if (typeof value !== "number" || typeof previous !== "number" || previous === 0) return null;
  const change = Math.floor(((value - previous) / previous) * 100 + 0.5);
  return `${change > 0 ? "+" : ""}${change}% vs prior`;
}

/** Axis ticks from zero to a round number at or above `highest`, about four steps apart. */
export function usageAxisTicks(highest: number): number[] {
  const top = highest > 0 ? highest : 1;
  const step = (extent: number, count: number) => {
    const raw = extent / count;
    const power = 10 ** Math.floor(Math.log10(raw));
    const error = raw / power;
    return power * (error >= Math.sqrt(50) ? 10 : error >= Math.sqrt(10) ? 5 : error >= Math.sqrt(2) ? 2 : 1);
  };
  const fine = step(top, 10);
  const max = Math.ceil(top / fine) * fine;
  const coarse = step(max, 4);
  const ticks: number[] = [];
  for (let index = 0; index * coarse <= max * (1 + 1e-9); index += 1) ticks.push(index * coarse);
  if (ticks.at(-1)! < top) ticks.push(ticks.length * coarse);
  return ticks;
}
