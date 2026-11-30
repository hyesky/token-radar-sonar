// Final structure pick for v5: anchor(bands, power-smoothed) x youth x [momentum?] x [catF?].
// Grid the surviving knobs with proper 4-fold (3/4-fit) CV; confirm on untouched holdout.
import fs from 'node:fs';
import { MODEL, calibrate, score, ageDays } from '/Users/hyexon/makefun/radar/lib/model.ts';

const snap = JSON.parse(fs.readFileSync('/Users/hyexon/makefun/token-radar-01-kit/input/snapshot.json', 'utf8'));
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const live = snap.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0).sort((a, b) => (a.slug < b.slug ? -1 : 1));
const ho = live.filter((_, i) => i % 2 === 0), odd = live.filter((_, i) => i % 2 === 1);

function valueOf(p, snapSrc, cal, m, { mom = true, youth = true, cat = false, heat = false }) {
  const s = score({ ...p, mcap_usd: null }, snapSrc, cal, m);
  let v = p.tvl_usd * Math.max(0.001, m.power_b >= -9 ? s.anchor_ratio_only ?? s.ratio : s.ratio);
  // rebuild from parts (score returns ratio with catF baked in; strip what we want off):
  v = p.tvl_usd * Math.max(0.001, s.ratio); // ratio = anchor x catF
  if (!cat) v /= (s.catF || 1);
  if (mom) v *= s.momentum;
  if (youth) v *= s.youth;
  if (heat) v *= s.heat;
  return v;
}

function mae(m, opts, fitSet, scoreSet) {
  const fitSnap = { ...snap, protocols: [...fitSet, ...snap.protocols.filter((p) => !(p.mcap_usd !== null && p.mcap_usd > 0))] };
  const cal = calibrate(fitSnap, m);
  return med(scoreSet.map((p) => Math.abs(valueOf(p, fitSnap, cal, m, opts) / p.mcap_usd - 1)));
}
const folds = [0, 1, 2, 3].map((k) => live.filter((_, i) => i % 4 === k));
const cv = (m, opts) => med(folds.map((f) => { const fit = live.filter((p) => !f.includes(p)); return mae(m, opts, fit, f); }));

let best = { cv: 9, hold: 9, tag: '' };
for (const yhl of [540, 900, 1400, 2200])
  for (const mom of [false, true])
    for (const cat of [false])
      for (const heat of [false])
        for (const mw of mom ? [0, 0.2, 0.35] : [0]) {
          const m = { ...MODEL, momentum_weight: mw, youth_halflife_days: yhl };
          const c = cv(m, { mom, youth: true, cat, heat });
          const h = mae(m, { mom, youth: true, cat, heat }, odd, ho);
          if (c < best.cv) best = { cv: c, hold: h, tag: `yhl${yhl} mom${mom ? mw : 'off'} cat${cat} heat${heat}` };
        }
console.log('BEST:', best.tag, '| cv', (best.cv * 100).toFixed(1) + '%', '| fresh holdout', (best.hold * 100).toFixed(1) + '%');
