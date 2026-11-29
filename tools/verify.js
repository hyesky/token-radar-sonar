// Pre-submission self-check: determinism, no network addresses, and the gate's seven rows.
// Run from the repository root: node tools/verify.js
// This is a local harness — the site's own check command is the authority.

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const repo = path.join(__dirname, '..');
const snapshot = path.join(repo, '..', 'token-radar-01-kit', 'input', 'snapshot.json');
let fails = 0;
const ok = (name, pass, detail) => {
  console.log(`${pass ? 'PASS' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`);
  if (!pass) fails++;
};

// 1. determinism: two clean runs must write identical bytes everywhere.
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const runOnce = (dir) => {
  fs.rmSync(dir, { recursive: true, force: true });
  execSync(`node main.ts --input "${snapshot}"`, { cwd: repo, env: { ...process.env, MAKEFUN_OUTPUT_DIR: dir } });
  const files = [];
  const walk = (d, pre) => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p, pre + '/' + f);
      else files.push([pre + '/' + f, sha(p)]);
    }
  };
  walk(dir, '');
  return files;
};
const a = runOnce('out-a');
const b = runOnce('out-b');
ok('determinism (two runs, same bytes)', JSON.stringify(a) === JSON.stringify(b), `${a.length} files compared`);

// the repository's own main output must equal the reruns
const main = 'out';
fs.rmSync(main, { recursive: true, force: true });
execSync(`node main.ts --input "${snapshot}"`, { cwd: repo, env: { ...process.env, MAKEFUN_OUTPUT_DIR: main } });
const m = runOnceOf(main);
function runOnceOf(dir) {
  const files = [];
  const walk = (d, pre) => {
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f);
      if (fs.statSync(p).isDirectory()) walk(p, pre + '/' + f);
      else files.push([pre + '/' + f, sha(p)]);
    }
  };
  walk(dir, '');
  return files;
}
ok('main output equals reruns', JSON.stringify(m) === JSON.stringify(a));

// 2. dashboard files: presence, count, sizes, names, no network addresses.
const dash = path.join(repo, 'out/dashboard');
const names = fs.readdirSync(dash);
ok('dashboard holds index.html', names.includes('index.html'));
ok('dashboard holds a css and a js', names.some((n) => n.endsWith('.css')) && names.some((n) => n.endsWith('.js')));
const NAME_OK = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
ok('dashboard file names plain', names.every((n) => NAME_OK.test(n)), names.join(' '));
const totalBytes = names.reduce((s, n) => s + fs.statSync(path.join(dash, n)).size, 0);
ok('dashboard under 4 MiB', totalBytes < 4 * 1024 * 1024, totalBytes + ' bytes');
for (const n of names) {
  const t = fs.readFileSync(path.join(dash, n), 'utf8');
  const m2 = t.match(/https?:\/\//g);
  const attrBad = n.endsWith('.html') && /(href|src)="https?:\/\//.test(t);
  const jsBad = n.endsWith('.js') && /(import\s[^;]*from\s*['"]https?:|require\(['"]https?:|import\(['"]https?:)/.test(t);
  const cssBad = n.endsWith('.css') && /@import|url\(["']?https?:/.test(t);
  ok(`no network address in dashboard/${n}`, !m2 && !attrBad && !jsBad && !cssBad, m2 ? m2.length + ' http hits' : '');
}

// 3. board rows and coverage.
const board = JSON.parse(fs.readFileSync(path.join(repo, 'out/board.json'), 'utf8')).rows;
const snap = JSON.parse(fs.readFileSync(snapshot, 'utf8'));
const slugs = new Set(snap.protocols.map((p) => p.slug));
ok('board rows 100..4000', board.length >= 100 && board.length <= 4000, board.length + ' rows');
ok('every slug is a snapshot protocol', board.every((r) => slugs.has(r.slug)));
ok('watchlist fully covered', snap.watchlist.every((s) => board.some((r) => r.slug === s)), snap.watchlist.length + ' slugs');
let sorted = true, ranks = true;
for (let i = 0; i < board.length; i++) {
  if (board[i].rank !== i + 1) ranks = false;
  if (i > 0 && board[i].implied_value_usd > board[i - 1].implied_value_usd) sorted = false;
}
ok('ranks are exactly 1..N', ranks);
ok('implied value never rises with rank', sorted);
ok('not all values equal', board.length < 2 || board[0].implied_value_usd !== board[board.length - 1].implied_value_usd);
const stepsOk = board.every((r) => Array.isArray(r.farm_steps) && r.farm_steps.length >= 3 && r.farm_steps.length <= 12 && r.farm_steps.every((s) => typeof s === 'string' && s.trim().length >= 20 && s.trim().length <= 600));
ok('farm_steps 3..12 strings of 20..600', stepsOk);

// 4. screenshots: whole PNGs, named well, under 512 KiB.
const shots = fs.readdirSync(path.join(repo, 'out/screenshots'));
ok('3 or 4 screenshots', shots.length >= 3 && shots.length <= 4, shots.join(' '));
for (const f of shots) {
  const buf = fs.readFileSync(path.join(repo, 'out/screenshots', f));
  const png = buf[0] === 0x89 && buf[1] === 0x50;
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  ok(`screenshot ${f}`, png && buf.length <= 524288 && Math.max(w, h) <= 1440 && Math.min(w, h) >= 800, `${w}x${h}, ${(buf.length / 1024).toFixed(0)}KiB`);
}

// 5. the byte-for-byte dossier rule is the site's own check's job (kit CLI); nothing to do here.

console.log(fails === 0 ? '\nall local gate checks pass' : `\n${fails} local check(s) FAILED`);
process.exit(fails ? 1 : 0);
