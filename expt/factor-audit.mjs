// Confirm: do category factor and chain heat help or hurt? Same holdout, same split,
// add/remove factors one at a time on the experiment's clean anchor (median, no winsor).
import fs from 'node:fs';
import { MODEL, calibrate as calFull, score as scoreFull } from '/Users/hyexon/makefun/radar/lib/model.ts';

const snap = JSON.parse(fs.readFileSync('/Users/hyexon/makefun/token-radar-01-kit/input/snapshot.json', 'utf8'));
const med = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const live = snap.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0).sort((a, b) => (a.slug < b.slug ? -1 : 1));
const ho = live.filter((_, i) => i % 2 === 0), odd = live.filter((_, i) => i % 2 === 1);
const fitSnap = { ...snap, protocols: [...odd, ...snap.protocols.filter((p) => !(p.mcap_usd !== null && p.mcap_usd > 0))] };
const cal = calFull(fitSnap, MODEL);

const errs = (fn) => med(ho.map((p) => Math.abs(fn(p) / p.mcap_usd - 1)));

console.log('v4 full (catF + heat):        ', (errs((p) => scoreFull({ ...p, mcap_usd: null }, fitSnap, cal, MODEL).value) * 100).toFixed(1) + '%');
// strip: value without catF (ratio/catF) and without heat
console.log('minus category factor:        ', (errs((p) => { const s = scoreFull({ ...p, mcap_usd: null }, fitSnap, cal, MODEL); return s.value / (s.catF || 1); }) * 100).toFixed(1) + '%');
console.log('minus chain heat:             ', (errs((p) => { const s = scoreFull({ ...p, mcap_usd: null }, fitSnap, cal, MODEL); return s.value / (s.heat || 1); }) * 100).toFixed(1) + '%');
console.log('minus both:                   ', (errs((p) => { const s = scoreFull({ ...p, mcap_usd: null }, fitSnap, cal, MODEL); return s.value / ((s.catF || 1) * (s.heat || 1)); }) * 100).toFixed(1) + '%');
console.log('minus momentum:               ', (errs((p) => { const s = scoreFull({ ...p, mcap_usd: null }, fitSnap, cal, MODEL); return s.value / (s.momentum || 1); }) * 100).toFixed(1) + '%');
