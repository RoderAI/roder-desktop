import { expect, test } from "vitest";
import {
  formatUsageCost,
  formatUsageDelta,
  formatUsageShare,
  formatUsageTokens,
  usageAxisTicks,
} from "../src/lib/usage-format";

test("token counts are compact with at most one decimal", () => {
  expect(formatUsageTokens(0)).toBe("0");
  expect(formatUsageTokens(950)).toBe("950");
  expect(formatUsageTokens(1_000)).toBe("1K");
  expect(formatUsageTokens(1_240)).toBe("1.2K");
  expect(formatUsageTokens(9_000_000)).toBe("9M");
  expect(formatUsageTokens(18_700_000)).toBe("18.7M");
  expect(formatUsageTokens(999_960)).toBe("1M");
  expect(formatUsageTokens(7_600_000_000)).toBe("7.6B");
});

test("an unknown cost is not shown as zero", () => {
  expect(formatUsageCost(2684.48)).toBe("$2,684.48");
  expect(formatUsageCost(0)).toBe("$0.00");
  expect(formatUsageCost(null)).toBe("N/A");
});

test("a change is compared with the prior period, and is absent without one", () => {
  expect(formatUsageDelta(113, 100)).toBe("+13% vs prior");
  expect(formatUsageDelta(96, 100)).toBe("-4% vs prior");
  expect(formatUsageDelta(100, 100)).toBe("0% vs prior");
  expect(formatUsageDelta(100, 0)).toBeNull();
  expect(formatUsageDelta(null, 100)).toBeNull();
  expect(formatUsageDelta(100, null)).toBeNull();
});

test("shares keep one decimal", () => {
  expect(formatUsageShare(96.691)).toBe("96.7%");
});

test("axis ticks start at zero and cover the highest value with round steps", () => {
  expect(usageAxisTicks(668)).toEqual([0, 200, 400, 600, 800]);
  expect(usageAxisTicks(0).at(-1)).toBe(1);
  const ticks = usageAxisTicks(3_400_000);
  expect(ticks[0]).toBe(0);
  expect(ticks.at(-1)).toBeGreaterThanOrEqual(3_400_000);
});
