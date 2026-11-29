import bundledPricing from "../../src/data/openrouter-pricing.json";
import type { UsageTokenCounts } from "../../src/types/usage";

export type UsagePricingSnapshot = {
  source: string;
  fetchedAt: string;
  models: {
    id: string;
    pricing: { prompt: string; completion: string; input_cache_read?: string; input_cache_write?: string };
  }[];
};

type Rates = { input: number; output: number; cacheRead: number; cacheWrite: number };

function rate(value: string | undefined): number | null {
  if (value === undefined || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * The names a harness logs for a model, most specific first. Logs carry the vendor's own id
 * (`claude-opus-4-7-20260101`, `gpt-5.1-codex`); the snapshot uses catalog ids
 * (`anthropic/claude-opus-4.7`, `openai/gpt-5.1-codex`).
 */
export function modelNameCandidates(model: string): string[] {
  const name = model
    .trim()
    .toLowerCase()
    .replace(/\[[^\]]*\]$/, "");
  if (!name || name === "unknown") return [];
  const undated = name.replace(/[-@]\d{8}$/, "");
  return [
    ...new Set([
      name,
      undated,
      // claude-opus-4-7 -> claude-opus-4.7
      undated.replace(/-(\d{1,2})-(\d{1,2})$/, "-$1.$2"),
      // claude-3-5-sonnet -> claude-3.5-sonnet
      undated.replace(/^([a-z]+)-(\d{1,2})-(\d{1,2})-([a-z]+)$/, "$1-$2.$3-$4"),
    ]),
  ];
}

/** Estimates API cost from a pricing snapshot. Unknown models stay unpriced, never free. */
export class UsagePricing {
  private readonly byId = new Map<string, Rates>();
  private readonly byShortId = new Map<string, Rates | null>();
  /** Catalog order, for the closest-name fallback. */
  private readonly shortIds: string[] = [];
  private readonly resolved = new Map<string, Rates | null>();

  constructor(readonly snapshot: UsagePricingSnapshot = bundledPricing) {
    for (const entry of snapshot.models) {
      const input = rate(entry.pricing.prompt);
      const output = rate(entry.pricing.completion);
      // A catalog entry without token rates (dynamic pricing) says nothing about cost.
      if (input === null || output === null) continue;
      const rates = {
        input,
        output,
        cacheRead: rate(entry.pricing.input_cache_read) ?? input,
        cacheWrite: rate(entry.pricing.input_cache_write) ?? input,
      };
      const id = entry.id.toLowerCase();
      this.byId.set(id, rates);
      // Aliases (`~vendor/model-latest`) and variants (`:batch`, `:free`) are not what a log names.
      if (id.startsWith("~") || id.includes(":")) continue;
      const short = id.split("/").at(-1)!;
      // Two vendors with the same model name are ambiguous, so neither is used.
      if (!this.byShortId.has(short)) this.shortIds.push(short);
      this.byShortId.set(short, this.byShortId.has(short) ? null : rates);
    }
  }

  private rates(model: string): Rates | null {
    const cached = this.resolved.get(model);
    if (cached !== undefined) return cached;
    let found: Rates | null = null;
    for (const name of modelNameCandidates(model)) {
      found = this.byId.get(name) ?? (name.includes("/") ? null : (this.byShortId.get(name) ?? null));
      if (found) break;
    }
    // A name the catalog does not list exactly (a new tier or suffix of a listed model) uses the
    // listed name closest in length that contains it or is contained in it. Equal distances keep
    // catalog order.
    if (!found) {
      let closest = Infinity;
      for (const name of modelNameCandidates(model)) {
        if (name.includes("/")) continue;
        for (const short of this.shortIds) {
          const rates = this.byShortId.get(short);
          const distance = Math.abs(short.length - name.length);
          if (rates && distance < closest && (short.includes(name) || name.includes(short))) {
            found = rates;
            closest = distance;
          }
        }
      }
    }
    this.resolved.set(model, found);
    return found;
  }

  /** Null when the model has no published rate in the snapshot. */
  estimate(model: string, tokens: UsageTokenCounts): number | null {
    const rates = this.rates(model);
    if (!rates) return null;
    const cost =
      tokens.inputTokens * rates.input +
      // Reasoning is billed as output.
      (tokens.outputTokens + tokens.reasoningTokens) * rates.output +
      tokens.cacheReadTokens * rates.cacheRead +
      tokens.cacheWriteTokens * rates.cacheWrite;
    return Number.isFinite(cost) && cost >= 0 ? cost : null;
  }
}
