// What a fund shows instead of stock grades (2026-12-21). A fund never gets a stock grade or
// rating. A leveraged index fund (TQQQ, SPXL, SOXL) shows the grade of the INDEX it tracks,
// labelled as such, with the fund's leverage and realized one-year volatility beside it so the
// grade cannot read as a low-risk signal. A fund that holds no stocks (IBIT) says what it holds.
import type { Row } from "../lib/types";
import { GradePill } from "./ui";

const pct = (x: number | null | undefined, dp = 0) => (x == null ? "—" : `${(x * 100).toFixed(dp)}%`);

/** One line for tables: "Index B+ · 3x · vol 72%". */
export function FundGradeCell({ row }: { row: Pick<Row, "indexGrade" | "fundKind"> }) {
  const g = row.indexGrade;
  if (g) {
    return (
      <span title={`${g.label}. ${g.leverage}x daily leverage; the fund's realized 1-year volatility is ${pct(g.realizedVol1y)}.`}>
        <span className="text-[10px] text-mute">Index </span>
        <GradePill grade={g.grade} />
        <span className="ml-1 text-[10px] font-semibold text-warn">{g.leverage}x · vol {pct(g.realizedVol1y)}</span>
      </span>
    );
  }
  if (row.fundKind) return <span className="text-dim" title={`${row.fundKind}: not graded`}>{row.fundKind}</span>;
  return <span className="text-dim">—</span>;
}

/** The detail card. */
export function FundGradeDetail({ ticker, row }: { ticker: string; row: Pick<Row, "indexGrade" | "fundKind"> }) {
  const g = row.indexGrade;
  if (!g) {
    return (
      <p className="text-sm text-ink-3">
        {row.fundKind
          ? `${ticker} is a ${row.fundKind.toLowerCase()}: it holds no stocks, so neither the stock model nor an index grade applies. Not graded.`
          : `${ticker} is a fund, so it gets no stock pillar grades, quant score, rating, fair value or buy point. Fund-level views are on the ETF tab.`}
      </p>
    );
  }
  return (
    <div className="space-y-2 text-sm">
      <div className="rounded border border-warn/40 bg-warn/10 p-2 text-ink-2">
        <strong>Grade of the {g.index}, not of {ticker}.</strong> {ticker} is a {g.leverage}x leveraged fund that
        resets daily. Its realized one-year volatility is <strong>{pct(g.realizedVol1y)}</strong>. A good index grade
        does not make a {g.leverage}x fund low-risk.
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span>Index grade <GradePill grade={g.grade} /> <span className="text-ink-3">({g.composite.toFixed(2)} / 12, equal-weight model)</span></span>
        {Object.entries(g.grades).map(([p, gr]) => (
          <span key={p} className="text-ink-3">{p} <GradePill grade={gr} /></span>
        ))}
      </div>
      <p className="text-xs text-mute">
        {g.weighting === "index" ? "Weighted by index weight" : "Equal weight"} over {g.nRated} of {g.nConstituents} constituents
        ({pct(g.coverage)} of the index's weight; {pct(g.notInUniverse)} not in the scored universe, {pct(g.notRated)} not rated).
        Weights from {g.issuer}'s {ticker} daily holdings{g.asOf ? `, as of ${g.asOf}` : ""}{g.stale ? " (could not refresh; last good file)" : ""}.
      </p>
    </div>
  );
}
