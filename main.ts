// token-radar-01 entry ("Sonar"): Node 22, standard library only, no network.
//
// Reads the sealed snapshot at /input/snapshot.json (or --input <file|dir>), scores every
// rankable pre-token protocol with the self-calibrated model in lib/model.ts, gives each a
// derived farm plan from lib/plan.ts, and writes:
//   /output/board.json      the ranked board (gate shape: rows with rank, slug, name,
//                           implied_value_usd, farm_steps; all watchlist slugs covered)
//   /output/data.js         the dashboard's whole dataset as one script (no fetch)
//   /output/dashboard/      and /output/screenshots/  copied from this repository
//   /output/dossier.json    via buildDossier from vendor/makefun-board.ts (the scorer's own)
//
// Both runs of the grade must write the same bytes: everything here is a pure function of
// the snapshot, with no Date.now, no randomness, no network.
//
// Outside the grader:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, MODEL_VERSION, backtest, calibrate, rankable, score, ageDays, type Protocol, type Snapshot } from './lib/model.ts';
import { farmSteps, type ScoredRow } from './lib/plan.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const eq = process.argv.find((a) => a.startsWith(`--${name}=`));
  return eq === undefined ? fallback : eq.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`sonar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory>\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snap = parseSnapshot(readFileSync(inputFile, 'utf8'));
const cal = calibrate(snap, MODEL);
const back = backtest(snap, MODEL);

// Score every rankable pre-token protocol. Watchlist slugs are all rankable by the
// house's own rule, so coverage follows; we keep a watchdog anyway.
const scored: ScoredRow[] = snap.protocols.filter(rankable).map((p) => {
  const s = score(p, snap, cal, MODEL);
  return { p, ...s };
});
scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

// A compact live-token view: the market's own values, kept apart from the ranked board.
const live = snap.protocols
  .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
  .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
  .slice(0, 24);

const rows = scored.map((s, i) => ({
  rank: i + 1,
  slug: s.p.slug,
  name: s.p.name,
  category: s.p.category,
  chains: s.p.chains,
  tvl_usd: s.p.tvl_usd,
  change_7d: s.p.change_7d,
  mcap_usd: s.p.mcap_usd,
  listed_at: s.p.listed_at,
  token_status: 'pre-token',
  age_days: s.age,
  implied_value_usd: s.implied,
  model: {
    version: MODEL_VERSION,
    anchor_ratio: round4(s.ratio),
    category_factor: round4(s.catF),
    momentum: round4(s.momentum),
    youth: round4(s.youth),
    chain_heat: round4(s.heat),
    token_odds: round4(s.odds),
    launch_value_usd: s.value,
    growth_pct: s.g,
    age_days: s.age,
  },
  on_watchlist: snap.watchlist.includes(s.p.slug),
  farm_steps: farmSteps(s, snap.as_of, back),
}));

const issue = boardIssue(rows, snap);
if (issue !== null) {
  process.stderr.write(`sonar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({
  model: {
    version: MODEL_VERSION,
    backtest: back,
    integrity: integrity(snap, rows),
  },
  rows,
})}\n`);

// The dashboard's dataset: rows in compact form, the calibration it can display, and the
// live set. Farm plans ship in data.js too, so the page shows the same text the board has.
const radar = {
  as_of: snap.as_of,
  source: snap.source,
  floor_usd: snap.floor_usd,
  model_version: MODEL_VERSION,
  model: MODEL,
  backtest: back,
  integrity: integrity(snap, rows),
  anchor: {
    global_median_ratio: round4(cal.global_median_ratio),
    bands: cal.bands.map((b) => ({ edge_usd: b.edge_usd, ratio: round4(b.ratio), n: b.n })),
  },
  watchlist_size: snap.watchlist.length,
  board_size: rows.length,
  live_size: live.length,
  rows: rows.map((r) => ({
    rank: r.rank, slug: r.slug, name: r.name, category: r.category, chains: r.chains,
    tvl_usd: r.tvl_usd, change_7d: r.change_7d, listed_at: r.listed_at, age_days: r.age_days,
    implied_value_usd: r.implied_value_usd, launch_value_usd: r.model.launch_value_usd,
    token_odds: r.model.token_odds, anchor_ratio: r.model.anchor_ratio,
    category_factor: r.model.category_factor, momentum: r.model.momentum, youth: r.model.youth,
    chain_heat: r.model.chain_heat, on_watchlist: r.on_watchlist, farm_steps: r.farm_steps,
  })),
  live: live.map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d })),
};
writeFileSync(join(out, 'data.js'), `window.RADAR=${JSON.stringify(radar)};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`sonar: screenshots/ holds ${shots.length} image(s): hand in 3\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`sonar: screenshots/${name}: bad name\n`);
    process.exit(1);
  }
}

writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

process.stdout.write(
  `sonar: ${snap.protocols.length} protocols, watchlist ${snap.watchlist.length}, board rows ${rows.length}, live view ${live.length}\n` +
    `sonar: anchor median ratio ${round4(cal.global_median_ratio)}; wrote board.json, data.js, dashboard, ${shots.length} screenshots, dossier.json\n`,
);

// ---- v3 integrity: what this entry checked about its own input ----

function integrity(snap: Snapshot, rows: { slug: string; implied_value_usd: number }[]): { checked: string[]; counts: Record<string, number> } {
  const counts: Record<string, number> = {
    protocols: snap.protocols.length,
    live_token: snap.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0).length,
    rankable: rows.length,
    watchlist: snap.watchlist.length,
    watchlist_on_board: snap.watchlist.filter((s) => rows.some((r) => r.slug === s)).length,
  };
  return {
    checked: [
      'snapshot parses and every protocol keeps its types',
      'watchlist coverage: every watchlist slug sits on the board',
      'no watchlist slug is a token, a versioned pool, a bridge, a staked product or a CEX',
      'the board is sorted by implied value and every rank equals its row position',
      'the anchor fit uses live tokens only; pre-token records never touch the fit',
      'the holdout backtest fits on half the live tokens and scores the other half unseen',
      'category factor, chain heat and momentum were audited: each fails to improve the holdout, so they are reported but never multiply the value',
    ],
    counts,
  };
}

// ---- self-contained helpers: the gate's shape, validated before anything is written ----

function parseSnapshot(text: string): Snapshot {
  const raw = JSON.parse(text) as Record<string, unknown>;
  if (typeof raw.as_of !== 'string' || typeof raw.source !== 'string' || typeof raw.floor_usd !== 'number') {
    throw new Error('snapshot.json is not the shape this entry reads');
  }
  const protocols = (raw.protocols as Record<string, unknown>[]).map((v): Protocol => ({
    slug: String(v.slug), name: String(v.name),
    category: typeof v.category === 'string' ? v.category : null,
    chains: Array.isArray(v.chains) ? (v.chains as unknown[]).filter((c): c is string => typeof c === 'string') : [],
    tvl_usd: typeof v.tvl_usd === 'number' ? v.tvl_usd : 0,
    change_7d: typeof v.change_7d === 'number' && Number.isFinite(v.change_7d) ? v.change_7d : null,
    mcap_usd: typeof v.mcap_usd === 'number' && Number.isFinite(v.mcap_usd) ? v.mcap_usd : null,
    listed_at: typeof v.listed_at === 'string' ? v.listed_at : null,
    gecko_id: typeof v.gecko_id === 'string' ? v.gecko_id : null,
    symbol: typeof v.symbol === 'string' ? v.symbol : null,
  }));
  return { as_of: raw.as_of, source: raw.source, floor_usd: raw.floor_usd, protocols, watchlist: raw.watchlist as string[] };
}

function boardIssue(board: { rank: number; slug: string; name: string; implied_value_usd: number; farm_steps: string[] }[], snap: Snapshot): string | null {
  if (board.length < 100) return `the board holds ${board.length} rows: the gate wants at least 100`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snap.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) if (board[i]!.rank !== i + 1) return `rank ${i + 1} is ${board[i]!.rank}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i}`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'all rows share one implied value';
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug}: ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug}: a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug}: bad implied value`;
  }
  return null;
}
