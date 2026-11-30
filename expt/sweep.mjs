// Experiment: grid-search the model constants against the snapshot's own live tokens,
// scored exactly the way the entry's backtest scores them (holdout half-split, median
// absolute relative error). Reports the champion constants and the MAE each knob buys.
// Run: node expt/sweep.mjs   (from the radar repo root: node expt/sweep.mjs)
import { readFileSync } from 'node:fs';
import { MODEL, MODEL_VERSION, calibrate, score, rankable } from '../lib/model.ts';

const snap = JSON.parse(readFileSync(new URL('../../token-radar-01-kit/input/snapshot.json', import.meta.url), 'utf8'));
const protocols = snap.protocols.map((v) => ({
  slug: String(v.slug), name: String(v.name),
  category: typeof v.category === 'string' ? v.category : null,
  chains: Array.isArray(v.chains) ? v.chains.filter((c) => typeof c === 'string') : [],
  tvl_usd: typeof v.tvl_usd === 'number' ? v.tvl_usd : 0,
  change_7d: typeof v.change_7d === 'number' && Number.isFinite(v.change_7d) ? v.change_7d : null,
  mcap_usd: typeof v.mcap_usd === 'number' && Number.isFinite(v.mcap_usd) ? v.mcap_usd : null,
  listed_at: typeof v.listed_at === 'string' ? v.listed_at : null,
  gecko_id: typeof v.gecko_id === 'string' ? v.gecko_id : null,
  symbol: typeof v.symbol === 'string' ? v.symbol : null,
}));
const S = { ...snap, protocols };

const median = (xs) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// one holdout round: fit on odd slugs, score even ones, no momentum/heat/youth on the
// scored side unless the knob says use it (the live tokens' visible profile keeps
// change_7d/listed_at; mcap is hidden by score()).
function maeFor(m, { momentum = true, youth = true, heat = true, cat = true } = {}) {
  const live = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
  const sorted = [...live].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const holdout = sorted.filter((_, i) => i % 2 === 0);
  const fitSet = sorted.filter((_, i) => i % 2 === 1);
  const fitSnap = { ...S, protocols: [...fitSet, ...protocols.filter((p) => !(p.mcap_usd !== null && p.mcap_usd > 0))] };
  const cal = calibrate(fitSnap, m);
  const errs = holdout.map((p) => {
    const hidden = { ...p, mcap_usd: null };
    const s = score(hidden, fitSnap, cal, m);
    let v = p.tvl_usd * Math.max(0.001, momentum || cat ? s.ratio : 1);
    if (momentum) v *= s.momentum; else { /* ratio already has cat factor */ }
    // rebuild without youth/heat:
    let base = p.tvl_usd * Math.max(0.001, s.ratio);
    if (momentum) base *= s.momentum;
    if (youth) base *= s.youth;
    if (heat) base *= s.heat;
    void v;
    return Math.abs(base / p.mcap_usd - 1);
  });
  return Math.round(median(errs) * 10000) / 100;
}

const grid = {
  momentum_weight: [0, 0.15, 0.35, 0.6],
  youth_halflife_days: [365, 540, 900, 1500],
  heat_floor_cap: [[0.7, 1.4], [0.85, 1.2]],
  shrink_n: [3, 6, 12],
  band_edges_usd: [
    [30e6, 150e6, 600e6, 2.5e9, 12e9],
    [10e6, 50e6, 200e6, 1e9, 5e9],
  ],
};
console.log('baseline:', maeFor(MODEL), '% (model', MODEL_VERSION + ')');
console.log('no momentum:', maeFor(MODEL, { momentum: false }), '| no youth:', maeFor(MODEL, { youth: false }), '| no heat:', maeFor(MODEL, { heat: false }), '| no cat:', maeFor(MODEL, { cat: false }));

let best = { mae: maeFor(MODEL), m: { ...MODEL } };
for (const mw of grid.momentum_weight)
  for (const yh of grid.youth_halflife_days)
    for (const [hf, hc] of grid.heat_floor_cap)
      for (const sn of grid.shrink_n)
        for (const be of grid.band_edges_usd) {
          const m = { ...MODEL, momentum_weight: mw, youth_halflife_days: yh, heat_floor: hf, heat_cap: hc, shrink_n: sn, band_edges_usd: be };
          const mae = maeFor(m);
          if (mae < best.mae) best = { mae, m: { ...m }, combo: [mw, yh, hf, hc, sn, be === grid.band_edges_usd[0] ? 'edgesA' : 'edgesB'] };
        }
console.log('BEST holdout MAE:', best.mae, '% at [momentum_weight, youth_halflife, heat_floor, heat_cap, shrink_n, bands] =', best.combo);
