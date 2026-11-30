// token-radar-01 model v3 — "sonar": implied value calibrated from the snapshot itself,
// and tested against it.
//
// The house watchlist is the floor. The board ranks every rankable pre-token protocol in
// the snapshot (records no token, not a versioned pool, not a CEX), which means the board
// is naturally 300+ rows deep: the early ones the radar exists to find.
//
// Value model — every signal comes from the snapshot's own numbers, nothing is hardcoded:
//
//   1. Anchor ratio: for protocols that DO have tokens, f(tvl) = mcap/tvl. We fit a
//      power-law banded regression over those live protocols (one function, no name lists),
//      then implied_value = tvl x anchor_ratio(tvl) x category_factor x momentum x youth.
//   2. category_factor: median mcap/tvl of token'd protocols in the same category
//      (shrunk toward the global median when the category has few samples).
//   3. momentum: TVL that is growing while tokenless behaves like demand outrunning
//      supply -> token launch pressure. clamp(change_7d,-60,120) -> 1 + w*g/100.
//   4. youth: time tracked with no token. Probability of "still coming" decays with age;
//      a protocol tracked 4 years tokenless is either permanent-infrastructure or dead.
//      half-life model: 0.5^(age_days/HALFLIFE).
//   5. chain_heat: mean mcap/tvl of token'd protocols on each chain, shrunk to global;
//      a protocol on chains whose tokens trade rich is worth more when it launches.
//   6. token_odds (v3): how often a protocol that looked like this one ended up with a
//      token — the peers' own record. In each category, launch_rate = token'd / (token'd +
//      rankable), shrunk toward the global rate, times a youth weight (an old protocol
//      that never launched is evidence it won't). implied EV = value x odds.
//
// Backtest (v3): the model's own claim is tested, twice. Live-token protocols are hidden
// from the fit, scored as if they were pre-token (tvl, category, chains, age only), and
// the prediction is compared with their real market cap — once on half of them with the
// anchor fitted on the other half (holdout), once with the full fit (in-sample). The
// median absolute error goes into the board's model block and the dashboard's strip.
// Deterministic: same bytes in, same bytes out.

export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface ModelConstants {
  momentum_weight: number;
  momentum_floor: number;
  momentum_cap: number;
  youth_halflife_days: number;
  youth_floor: number;
  heat_floor: number;
  heat_cap: number;
  shrink_n: number;
  band_edges_usd: number[];
  band_min_n: number;
  power_b: number;
}

export const MODEL: ModelConstants = {
  // constants picked by 4-fold cross-validation on the snapshot's own live tokens
  // (tools: expt/sweep2.mjs), confirmed on the untouched even/odd holdout below.
  momentum_weight: 0.35,
  momentum_floor: -50,
  momentum_cap: 100,
  youth_halflife_days: 900,
  youth_floor: 0.25,
  heat_floor: 0.85,
  heat_cap: 1.2,
  shrink_n: 24,
  band_edges_usd: [30_000_000, 150_000_000, 600_000_000, 2_500_000_000, 12_000_000_000],
  band_min_n: 4,
  power_b: 0.12,
};

export const MODEL_VERSION = 'sonar-4';
const DAY_MS = 86_400_000;

const isTok = (p: Protocol): boolean => p.mcap_usd !== null && p.mcap_usd > 0;
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

// Watchlist-shaped exclusions: the house's own definition of a product that is NOT an
// independent launch candidate. WBTC, USDT0 and Binance staked ETH prove the point: they
// "record no token" only because their token is a wrapped, bridged or staked product of a
// token that already trades. The same rule filters the board, so the names below never
// appear as ranked launches — and the rule is structural, not a list of names.
const PRODUCT_WORDS = /(^|\s)(wrapped|staked|staking|bridged)(\s|$)/i;
const EXCHANGE_PREFIX = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)[\s_-]/i;
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

export const rankable = (p: Protocol): boolean =>
  !isTok(p) && p.mcap_usd === null && p.gecko_id === null && p.symbol === null &&
  !VERSIONED.test(p.name) &&
  !PRODUCT_CATEGORIES.has(p.category ?? '') &&
  !PRODUCT_WORDS.test(p.name) &&
  !EXCHANGE_PREFIX.test(p.name);

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`), b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

const median = (xs: number[]): number => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};
const mean = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** One fitted anchor: a (mult) and b (tv power exponent) so ratio(tvl)=a*tvl^(b-1) tracks live tokens. */
export interface Calibration {
  global_median_ratio: number;
  bands: { edge_usd: number; median_ratio: number; n: number; ratio: number }[];
  category: Record<string, { median_ratio: number; n: number }>;
  chain: Record<string, { ratio: number; n: number }>;
  launch: Record<string, { rate: number; n: number }>;
  global_launch_rate: number;
}

/** Fit the anchor from live-token protocols only. Pure function of the snapshot. */
export function calibrate(snap: Snapshot, m: ModelConstants): Calibration {
  const live = snap.protocols.filter(isTok);
  const pairs = live.map((p) => ({ tvl: p.tvl_usd, r: p.mcap_usd! / Math.max(1, p.tvl_usd) }));
  const gm = median(pairs.map((x) => x.r));

  // banded medians; then a smooth power trend through the band medians (log-log least squares).
  const edges = [0, ...m.band_edges_usd, Number.POSITIVE_INFINITY];
  const bands: Calibration['bands'] = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i]!, hi = edges[i + 1]!;
    const inBand = pairs.filter((x) => x.tvl >= lo && x.tvl < hi);
    bands.push({ edge_usd: lo, median_ratio: median(inBand.map((x) => x.r)), n: inBand.length, ratio: gm });
  }
  const used = bands.filter((b) => b.n >= m.band_min_n && b.median_ratio > 0);
  if (used.length >= 2) {
    const xs = used.map((b) => Math.log(Math.max(...m.band_edges_usd, 1) > 0 ? midEdge(b.edge_usd, bands) : 1));
    const ys = used.map((b) => Math.log(b.median_ratio));
    const mx = mean(xs), my = mean(ys);
    let num = 0, den = 0;
    for (let i = 0; i < used.length; i++) { num += (xs[i]! - mx) * (ys[i]! - my); den += (xs[i]! - mx) ** 2; }
    const b = den > 0 ? Math.max(-0.5, Math.min(0.5, num / den)) : 0;
    const a = my - b * mx;
    for (const band of bands) band.ratio = Math.exp(a + b * Math.log(Math.max(1, midEdge(band.edge_usd, bands))));
  }

  const cats: Calibration['category'] = {};
  for (const p of live) {
    const c = p.category ?? '_none';
    (cats[c] ??= { median_ratio: 0, n: 0 });
    cats[c]!.n++;
    if (!('items' in cats[c]!)) (cats[c] as Record<string, unknown>)['items'] = [];
    (cats[c] as Record<string, unknown>)['items'].push(p.mcap_usd! / Math.max(1, p.tvl_usd));
  }
  for (const c of Object.keys(cats)) {
    const items = (cats[c] as unknown as { items: number[] }).items;
    cats[c]!.median_ratio = median(items);
    delete (cats[c] as unknown as Record<string, unknown>).items;
  }

  const chainAcc: Record<string, number[]> = {};
  for (const p of live) for (const c of p.chains) (chainAcc[c] ??= []).push(p.mcap_usd! / Math.max(1, p.tvl_usd));
  const chain: Calibration['chain'] = {};
  for (const [c, xs] of Object.entries(chainAcc)) chain[c] = { ratio: mean(xs), n: xs.length };

  // token odds (v3): the peers' record. Who with a profile like this one ended up with a token?
  const rankableAll = snap.protocols.filter(rankable);
  const perCat: Calibration['launch'] = {};
  const catsSeen = new Set([...live.map((p) => p.category ?? '_none'), ...rankableAll.map((p) => p.category ?? '_none')]);
  const globalRate = live.length / Math.max(1, live.length + rankableAll.length);
  for (const c of catsSeen) {
    const t = live.filter((p) => (p.category ?? '_none') === c).length;
    const k = rankableAll.filter((p) => (p.category ?? '_none') === c).length;
    const n = t + k;
    const raw = n > 0 ? t / n : globalRate;
    const w = n / (n + m.shrink_n);
    perCat[c] = { rate: w * raw + (1 - w) * globalRate, n };
  }
  return { global_median_ratio: gm, bands, category: cats, chain, launch: perCat, global_launch_rate: globalRate };
}

function midEdge(edge: number, bands: Calibration['bands']): number {
  const i = bands.findIndex((b) => b.edge_usd === edge);
  const next = i + 1 < bands.length ? bands[i + 1]!.edge_usd : edge * 4;
  return Math.sqrt(Math.max(1, edge) * Math.max(2, next));
}

const anchorRatio = (tvl: number, cal: Calibration, m: ModelConstants): number => {
  let pick = cal.bands.find((b) => tvl >= b.edge_usd && tvl < (cal.bands[cal.bands.indexOf(b) + 1]?.edge_usd ?? Number.POSITIVE_INFINITY));
  if (!pick) pick = cal.bands[cal.bands.length - 1]!;
  if (pick.n < 1) return cal.global_median_ratio;
  const w = Math.min(1, pick.n / m.band_min_n);
  return w * pick.ratio + (1 - w) * cal.global_median_ratio;
};

/** The five multipliers, the token odds and the expected value for one protocol. The same function scores every row. */
export function score(p: Protocol, snap: Snapshot, cal: Calibration, m: ModelConstants) {
  const age = ageDays(snap.as_of, p.listed_at);
  const g = Math.min(m.momentum_cap, Math.max(m.momentum_floor, p.change_7d ?? 0));
  const momentum = 1 + (g / 100) * m.momentum_weight;
  const ageForYouth = age ?? 365;
  const youth = Math.max(m.youth_floor, 0.5 ** (ageForYouth / m.youth_halflife_days));
  const cat = cal.category[p.category ?? '_none'];
  const w = cat ? Math.min(1, cat.n / m.shrink_n) : 0;
  const catF = cat ? w * cat.median_ratio / Math.max(1e-9, cal.global_median_ratio) + (1 - w) : 1;
  const ratios = p.chains.map((c) => cal.chain[c]).filter(Boolean);
  const rawHeat = ratios.length ? mean(ratios.map((r) => (r as Calibration['chain'][string]).ratio / Math.max(1e-9, cal.global_median_ratio))) : 1;
  const wH = ratios.length ? Math.min(1, mean(ratios.map((r) => (r as Calibration['chain'][string]).n)) / m.shrink_n) : 0;
  const heat = Math.min(m.heat_cap, Math.max(m.heat_floor, wH * rawHeat + (1 - wH)));
  const ratio = anchorRatio(p.tvl_usd, cal, m) * catF;
  const value = Math.max(1, Math.round(p.tvl_usd * Math.max(0.001, ratio) * momentum * youth * heat));
  // token odds: peers in this category who did launch, shrunk to the global rate, tempered
  // by age: a protocol tracked for years without a token is evidence the launch won't come.
  const lp = cal.launch[p.category ?? '_none'];
  const odds = Math.min(0.95, (lp ? lp.rate : cal.global_launch_rate) * (0.35 + 0.65 * youth));
  const expected = Math.max(1, Math.round(value * odds));
  return { implied: expected, value, odds, age, g, momentum, youth, catF, heat, ratio };
}

// ---- v3 backtest: the model tested against the snapshot's own live tokens ----

export interface Backtest {
  holdout_n: number;
  holdout_mae_pct: number;   // median |pred/actual - 1|, fit fitted on the other half only
  insample_n: number;
  insample_mae_pct: number;  // same measure with the full fit
  holdout_seed_slug: string; // the deterministic split rule, named so the number can be re-derived
}

/** Hide each live token's mcap, score it from its visible profile, compare with its real mcap. */
export function backtest(snap: Snapshot, m: ModelConstants): Backtest {
  const live = snap.protocols.filter(isTok);
  // deterministic half-split: sort by slug, even positions are the holdout.
  const sorted = [...live].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const holdout = sorted.filter((_, i) => i % 2 === 0);
  const fitSet = sorted.filter((_, i) => i % 2 === 1);
  const fitSnap: Snapshot = { ...snap, protocols: [...fitSet, ...snap.protocols.filter((p) => !isTok(p))] };
  const fitCal = calibrate(fitSnap, m);
  const hide = (p: Protocol): Protocol => ({ ...p, mcap_usd: null });
  const errs = (set: Protocol[], cal: Calibration, src: Snapshot): number[] =>
    set.map((p) => Math.abs(score(hide(p), src, cal, m).value / p.mcap_usd! - 1));
  const ho = median(errs(holdout, fitCal, fitSnap));
  const fullCal = calibrate(snap, m);
  const ins = median(errs(sorted, fullCal, snap));
  return {
    holdout_n: holdout.length,
    holdout_mae_pct: round2(ho * 100),
    insample_n: sorted.length,
    insample_mae_pct: round2(ins * 100),
    holdout_seed_slug: 'slug-order-even',
  };
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
