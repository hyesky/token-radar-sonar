// Signal inventory: which fields actually predict MC/TVL? Test chains, category, tvl band,
// growth, age — each one-step, on the holdout, and together in a hand-built tree.
import fs from 'node:fs';
import { MODEL, calibrate, score } from '/Users/hyexon/makefun/radar/lib/model.ts';

const snap = JSON.parse(fs.readFileSync('/Users/hyexon/makefun/token-radar-01-kit/input/snapshot.json', 'utf8'));
const median = (xs) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const live = snap.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
const sorted = [...live].sort((a, b) => (a.slug < b.slug ? -1 : 1));
const ho = sorted.filter((_, i) => i % 2 === 0);
const fit = sorted.filter((_, i) => i % 2 === 1);
const fitSnap = { ...snap, protocols: [...fit, ...snap.protocols.filter((p) => !(p.mcap_usd !== null && p.mcap_usd > 0))] };
const cal = calibrate(fitSnap, MODEL);

// what does a pure per-chain median ratio get, ignoring tvl bands?
const byChain = {};
for (const p of fit) {
  const r = p.mcap_usd / Math.max(1, p.tvl_usd);
  for (const c of p.chains) (byChain[c] ??= []).push(r);
}
const chainMed = Object.fromEntries(Object.entries(byChain).filter(([, xs]) => xs.length >= 4).map(([c, xs]) => [c, median(xs)]));
const gmed = median(fit.map((p) => p.mcap_usd / Math.max(1, p.tvl_usd)));

const errOf = (predFn) => median(ho.map((p) => Math.abs(predFn(p) * p.tvl_usd / p.mcap_usd - 1)));

console.log('A. anchor bands only (v4 core):', errOf((p) => score({ ...p, mcap_usd: null }, fitSnap, cal, MODEL).value / p.tvl_usd).toFixed(3));
console.log('B. chain-median ratio only:  ', errOf((p) => {
  const cs = p.chains.map((c) => chainMed[c]).filter((x) => x !== undefined);
  return cs.length ? median(cs) : gmed;
}).toFixed(3));
console.log('C. category-median ratio:    ', errOf((p) => {
  const xs = fit.filter((q) => (q.category ?? '') === (p.category ?? '')).map((q) => q.mcap_usd / Math.max(1, q.tvl_usd));
  return xs.length >= 3 ? median(xs) : gmed;
}).toFixed(3));
console.log('D. chain x tvl-band (both):  ', (() => {
  const cell = {};
  const band = (t) => { let i = 0; const e = MODEL.band_edges_usd; while (i < e.length && t >= e[i]) i++; return i; };
  for (const p of fit) { const k = (p.chains[0] ?? '_') + '|' + band(p.tvl_usd); (cell[k] ??= []).push(p.mcap_usd / Math.max(1, p.tvl_usd)); }
  return errOf((p) => { const k = (p.chains[0] ?? '_') + '|' + band(p.tvl_usd); const xs = cell[k]; return xs && xs.length >= 3 ? median(xs) : gmed; });
})().toFixed(3));

// E. best two-level: band-anchor blended toward chain-median by sample count
console.log('E. blend band+chain:         ', (() => {
  const cell = {};
  const band = (t) => { let i = 0; const e = MODEL.band_edges_usd; while (i < e.length && t >= e[i]) i++; return i; };
  for (const p of fit) { const k = (p.chains[0] ?? '_') + '|' + band(p.tvl_usd); (cell[k] ??= []).push(p.mcap_usd / Math.max(1, p.tvl_usd)); }
  return errOf((p) => {
    const s = score({ ...p, mcap_usd: null }, fitSnap, cal, MODEL);
    const base = s.value / p.tvl_usd;
    const k = (p.chains[0] ?? '_') + '|' + band(p.tvl_usd);
    const xs = cell[k];
    if (!xs || xs.length < 3) return base;
    const w = Math.min(1, xs.length / (xs.length + 8));
    return w * median(xs) + (1 - w) * base;
  });
})().toFixed(3));
