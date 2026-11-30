// Anchor-shape experiment: geometric-mean fit + winsorized inputs, judged on the
// untouched even/odd holdout AND a proper 3/4-fit 4-fold CV. Only adopt what improves both.
import fs from 'node:fs';

const snap = JSON.parse(fs.readFileSync('/Users/hyexon/makefun/token-radar-01-kit/input/snapshot.json', 'utf8'));
const P = (v) => ({
  slug: String(v.slug), name: String(v.name),
  category: typeof v.category === 'string' ? v.category : null,
  chains: Array.isArray(v.chains) ? v.chains.filter((c) => typeof c === 'string') : [],
  tvl_usd: typeof v.tvl_usd === 'number' ? v.tvl_usd : 0,
  change_7d: typeof v.change_7d === 'number' && Number.isFinite(v.change_7d) ? v.change_7d : null,
  mcap_usd: typeof v.mcap_usd === 'number' && Number.isFinite(v.mcap_usd) ? v.mcap_usd : null,
  listed_at: typeof v.listed_at === 'string' ? v.listed_at : null,
  gecko_id: null, symbol: null,
});
const protocols = snap.protocols.map(P);
const isTok = (p) => p.mcap_usd !== null && p.mcap_usd > 0;
const EDGES = [30e6, 150e6, 600e6, 2.5e9, 12e9];
const DAY = 86400000;
const ageDays = (a, b) => b === null ? null : Math.max(0, Math.floor((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY));

// variant knobs: anchor statistic ('median' | 'geo'), winsorize q (0 = off), and the usual multipliers
function calibrate(protos, { wq = 0, stat = 'median' }) {
  const live = protos.filter(isTok);
  let pairs = live.map((p) => ({ tvl: p.tvl_usd, r: p.mcap_usd / Math.max(1, p.tvl_usd) }));
  if (wq > 0) {
    const rs = pairs.map((x) => x.r).sort((a, b) => a - b);
    const lo = rs[Math.floor(rs.length * wq)], hi = rs[Math.min(rs.length - 1, Math.floor(rs.length * (1 - wq)))];
    pairs = pairs.map((x) => ({ tvl: x.tvl, r: Math.min(hi, Math.max(lo, x.r)) }));
  }
  const agg = (xs) => {
    if (!xs.length) return 0;
    if (stat === 'geo') return Math.exp(xs.reduce((a, b) => a + Math.log(Math.max(1e-6, b)), 0) / xs.length);
    const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const gm = agg(pairs.map((x) => x.r));
  const edges = [0, ...EDGES, Infinity];
  const bands = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const inB = pairs.filter((x) => x.tvl >= edges[i] && x.tvl < edges[i + 1]);
    bands.push({ lo: edges[i], hi: edges[i + 1], ratio: agg(inB.map((x) => x.r)), n: inB.length });
  }
  // power trend through bands with n>=4
  const mid = (b) => b.hi === Infinity ? b.lo * 2 : Math.sqrt(Math.max(1, b.lo) * Math.max(2, b.hi));
  const used = bands.filter((b) => b.n >= 4 && b.ratio > 0);
  if (used.length >= 2) {
    const xs = used.map((b) => Math.log(mid(b))), ys = used.map((b) => Math.log(b.ratio));
    const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let num = 0, den = 0;
    for (let i = 0; i < used.length; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }
    const bExp = den > 0 ? Math.max(-0.5, Math.min(0.5, num / den)) : 0, a = my - bExp * mx;
    for (const band of bands) band.smooth = Math.exp(a + bExp * Math.log(mid(band)));
  }
  return { bands, gm, mid };
}

function predict(p, snapAsOf, cal, { mw = 0.35, yhl = 900, yfloor = 0.25 }) {
  let band = cal.bands.find((b) => p.tvl_usd >= b.lo && p.tvl_usd < b.hi) ?? cal.bands[cal.bands.length - 1];
  const w = Math.min(1, band.n / 4);
  const base = (w * (band.smooth ?? band.ratio) + (1 - w) * cal.gm);
  const g = Math.min(100, Math.max(-50, p.change_7d ?? 0));
  const age = ageDays(snapAsOf, p.listed_at) ?? 365;
  const youth = Math.max(yfloor, 0.5 ** (age / yhl));
  return p.tvl_usd * Math.max(0.001, base) * (1 + (g / 100) * mw) * youth;
}

const med = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mae = (fitSet, scoreSet, opts) => {
  const cal = calibrate(fitSet, opts);
  return med(scoreSet.map((p) => Math.abs(predict(p, snap.as_of, cal, opts) / p.mcap_usd - 1)));
};

const live = protocols.filter(isTok).sort((a, b) => (a.slug < b.slug ? -1 : 1));
const ho = live.filter((_, i) => i % 2 === 0), odd = live.filter((_, i) => i % 2 === 1);
const folds = [0, 1, 2, 3].map((k) => live.filter((_, i) => i % 4 === k));
const cv = (opts) => { // proper 3/4-fit CV: each fold scored against the other three
  const per = folds.map((f) => { const fit = live.filter((p) => !f.includes(p)); return mae(fit, f, opts); });
  return med(per);
};

for (const stat of ['median', 'geo'])
  for (const wq of [0, 0.02, 0.05, 0.1]) {
    const opts = { stat, wq };
    console.log(`stat=${stat} winsor=${wq}: cv=${(cv(opts) * 100).toFixed(1)}% holdout=${(mae(odd, ho, opts) * 100).toFixed(1)}%`);
  }
