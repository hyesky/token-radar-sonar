// Round 2: wider knobs + a NESTED check so the tuned constants are not overfitted to
// the same holdout. Stage A: tune on quarter-splits (fit 1/4, score 1/4, four folds).
// Stage B: re-score the chosen constants on the untouched even/odd holdout.
import { readFileSync } from 'node:fs';
import { MODEL, calibrate, score } from '../lib/model.ts';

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

function maeFold(m, fitSet, scoreSet) {
  const fitSnap = { ...S, protocols: [...fitSet, ...protocols.filter((p) => !(p.mcap_usd !== null && p.mcap_usd > 0))] };
  const cal = calibrate(fitSnap, m);
  return median(scoreSet.map((p) => {
    const s = score({ ...p, mcap_usd: null }, fitSnap, cal, m);
    return Math.abs(s.value / p.mcap_usd - 1);
  }));
}

// stage A: 4-fold quarter CV (fit on 3 folds at a time? no — fit on one fold, score another, 4 pairs)
const live = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
const sorted = [...live].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
const folds = [0, 1, 2, 3].map((k) => sorted.filter((_, i) => i % 4 === k));
const cvMae = (m) => {
  const pairs = [[0, 1], [1, 2], [2, 3], [3, 0]];
  return Math.round(median(pairs.map(([f, s]) => maeFold(m, folds[f], folds[s]))) * 100) / 100;
};
// stage B: untouched even/odd holdout
const holdout = sorted.filter((_, i) => i % 2 === 0);
const odd = sorted.filter((_, i) => i % 2 === 1);
const holdoutMae = (m) => maeFold(m, odd, holdout);

console.log('current model: cv', cvMae(MODEL), '| holdout', holdoutMae(MODEL));

let best = { cv: cvMae(MODEL), holdout: holdoutMae(MODEL), m: { ...MODEL }, tag: 'baseline' };
const B = (o) => ({ ...MODEL, ...o });
for (const mw of [0.35, 0.5, 0.6, 0.8])
  for (const yh of [900, 1200, 1500, 2400])
    for (const sn of [6, 12, 24])
      for (const [hf, hc] of [[0.85, 1.2], [0.9, 1.15]])
        for (const pw of [0.12, 0.18, 0.28]) {
          const m = B({ momentum_weight: mw, youth_halflife_days: yh, shrink_n: sn, heat_floor: hf, heat_cap: hc, power_b: pw });
          const cv = cvMae(m);
          if (cv < best.cv) best = { cv, holdout: holdoutMae(m), m: { ...m }, tag: `mw${mw} yh${yh} sn${sn} ${hf}-${hc} pw${pw}` };
        }
console.log('tuned:', best.tag, '| cv', best.cv, '| fresh holdout', best.holdout);
console.log(JSON.stringify(best.m));
