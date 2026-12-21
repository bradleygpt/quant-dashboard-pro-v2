// Client-side scoring. For the three validated presets we use the AUTHORITATIVE
// composite_score + overall_rating baked from scoring.py (exact parity). This
// module re-derives them only for CUSTOM weights, faithfully reproducing
// scoring.py: composite = Σ(pillar_score × weight); Top-25 non-ETF stocks are
// tier-classified by price vs Fair Value / Quant Buy Point; the rest fall to
// Hold/Sell/Strong Sell score bands.
//
// Missing data (2026-12-21, matching scoring.py): a stock missing a pillar the weights use has
// no composite and is "Not rated"; it never takes a top-25 place. A fund never gets a stock
// composite or rating. Ties break on the full-precision composite, then the ticker.

import type { Row, PresetName } from "./types";

export const PILLARS = ["Valuation", "Growth", "Profitability", "Momentum", "EPS Revisions"];
export const TOP_PORTFOLIO_N = 25;
export const NOT_RATED = "Not rated";

export const isFund = (row: Pick<Row, "sector">): boolean => row.sector === "ETF";

// Python's round() is round-half-to-even (banker's rounding); JS Math.round is
// round-half-up. Match Python so client recompute equals scoring.py bit-for-bit.
export function pyRound(x: number, nd: number): number {
  if (!Number.isFinite(x)) return x;
  const m = Math.pow(10, nd);
  const y = x * m;
  const floor = Math.floor(y);
  const frac = y - floor;
  let r: number;
  if (frac === 0.5) r = floor % 2 === 0 ? floor : floor + 1; // exact tie -> even
  else r = Math.round(y);
  return r / m;
}
export const pyRound2 = (x: number): number => pyRound(x, 2);

/** Full-precision composite, or null for a fund or a stock missing a weighted pillar. */
export function compositeFull(row: Row, weights: Record<string, number>): number | null {
  if (isFund(row)) return null;
  let sum = 0;
  for (const p of PILLARS) {
    const w = weights[p] ?? 0;
    if (!w) continue;
    const v = row.pillars?.[p];
    if (v == null || !Number.isFinite(v)) return null;
    sum += v * w;
  }
  return sum;
}

export function composite(row: Row, weights: Record<string, number>): number | null {
  const c = compositeFull(row, weights);
  return c == null ? null : pyRound2(c);
}

// scoring.py _score_to_rating_band_capped_at_hold
function scoreBand(score: number): string {
  if (!Number.isFinite(score)) return "Hold";
  if (score >= 6.0) return "Hold";
  if (score >= 5.0) return "Sell";
  return "Strong Sell";
}

// scoring.py _classify_top25_tier (fv/qbp already computed in bake)
function classifyTier(price: number | null, fv: number | null, qbp: number | null): string {
  if (!price || price <= 0) return "Buy";
  if (fv == null) return "Buy";
  if (price > fv) return "Buy";
  if (qbp == null || price > qbp) return "Strong Buy";
  return "Strong Buy+";
}

export interface Scored {
  composite: number | null; // null: a fund, or a stock not rated under these weights
  rating: string | null; // null for a fund (never a stock rating)
}

/** Returns a map ticker -> {composite, rating} for the given weights. */
export function scoreUniverse(rows: Row[], weights: Record<string, number>): Map<string, Scored> {
  const out = new Map<string, Scored>();
  const full = new Map<string, number | null>();
  for (const r of rows) full.set(r.ticker, compositeFull(r, weights));
  // base: band rating for a rated stock; "Not rated" without a composite; nothing for a fund
  for (const r of rows) {
    const c = full.get(r.ticker)!;
    out.set(r.ticker, isFund(r) ? { composite: null, rating: null }
      : c == null ? { composite: null, rating: NOT_RATED }
      : { composite: pyRound2(c), rating: scoreBand(pyRound2(c)) });
  }
  // top-25 rated stocks, full-precision composite then ticker, get tier classification
  const rated = rows.filter((r) => !isFund(r) && full.get(r.ticker) != null);
  rated.sort((a, b) => full.get(b.ticker)! - full.get(a.ticker)! || (a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0));
  for (const r of rated.slice(0, Math.min(TOP_PORTFOLIO_N, rated.length))) {
    out.set(r.ticker, { composite: pyRound2(full.get(r.ticker)!), rating: classifyTier(r.price, r.fv, r.qbp) });
  }
  return out;
}

/** Resolve composite+rating for a preset: authoritative when validated, else recompute. */
export function resolveScores(
  rows: Row[],
  preset: PresetName | "Custom",
  customWeights: Record<string, number>,
  presetWeights?: Record<string, number>,
): Map<string, Scored> {
  if (preset !== "Custom") {
    // A preset added to config AFTER this universe was baked (e.g. research_vq /
    // Project Axia) is absent from every row's byPreset, so reading cell?.c ?? 0
    // would silently render the WHOLE universe at 0.00 / "Hold". Detect that and
    // recompute from the preset's own weights — exactly the Custom path the working
    // presets are validated against — instead of shipping a zeroed screener.
    const baked = rows.some((r) => r.byPreset?.[preset] != null);
    if (!baked) {
      if (presetWeights) {
        console.error(
          `[scoring] preset "${preset}" missing from baked byPreset — recomputing client-side ` +
          `from meta weights (bake predates this preset; next full bake will carry it).`,
        );
        return scoreUniverse(rows, presetWeights);
      }
      console.error(`[scoring] preset "${preset}" missing from byPreset AND no weights to recompute.`);
    }
    const m = new Map<string, Scored>();
    for (const r of rows) {
      const cell = r.byPreset?.[preset];
      // A missing cell is never turned into 0 / "Hold": a fund has no stock rating, and a
      // stock without a baked composite is not rated.
      m.set(r.ticker, isFund(r) ? { composite: null, rating: null }
        : { composite: cell?.c ?? null, rating: cell?.c == null ? NOT_RATED : (cell?.r ?? NOT_RATED) });
    }
    // Fail-loud: an all-zero universe is never a valid scoring — surface it.
    if (rows.some((r) => !isFund(r)) && [...m.values()].every((s) => !s.composite)) {
      console.error(`[scoring] preset "${preset}" yielded an all-zero universe — data bug, not valid.`);
    }
    return m;
  }
  return scoreUniverse(rows, customWeights);
}
