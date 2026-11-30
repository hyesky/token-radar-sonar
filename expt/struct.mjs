// Round 3: structural knobs, judged on BOTH 4-fold CV and the untouched even/odd holdout.
// A) winsorize the anchor fit's ratios at their p05/p95 (kill meme-cap outliers)
// B) trimmed mean instead of median for band ratios
// C) category factor by shrunk trimmed mean instead of shrunk median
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

// A: how many ratios would winsorizing change? and what does the p05/p95 spread look like?
const live = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
const ratios = live.map((p) => p.mcap_usd / Math.max(1, p.tvl_usd)).sort((a, b) => a - b);
const q = (f) => ratios[Math.min(ratios.length - 1, Math.floor(ratios.length * f))];
console.log('MC/TVL distribution: p05', q(0.05).toFixed(3), 'p25', q(0.25).toFixed(3), 'median', median(ratios).toFixed(3), 'p75', q(0.75).toFixed(3), 'p95', q(0.95).toFixed(3), 'max', ratios[ratios.length - 1].toFixed(1));

// B: log-normal view — is the error multiplicative and roughly symmetric in log space?
const lr = ratios.map(Math.log).sort((a, b) => a - b);
const lmean = lr.reduce((a, b) => a + b, 0) / lr.length;
const lsd = Math.sqrt(lr.reduce((a, b) => a + (b - lmean) ** 2, 0) / lr.length);
console.log('log-ratio mean', lmean.toFixed(3), 'sd', lsd.toFixed(3), '-> MAE of a median predictor ~', (2 * (1 - 0.5 ** (0.6745 / lsd * 0 + 0)) - 0).toFixed(0));
// expected median-MAE of a perfect-median predictor under lognormal: 1 - exp(-|z|*sd) integrated... simpler: sample
const sim = [];
for (let i = 0; i < 40000; i++) {
  const z = Math.sqrt(-2 * Math.log(Math.random())) * Math.cos(2 * Math.PI * Math.random());
  const actual = Math.exp(lmean + lsd * z);
  sim.push(Math.abs(median(ratios) / actual - 1));
}
console.log('irreducible MAE if the fit were PERFECT for this distribution: ~', (median(sim) * 100).toFixed(0), '%');
