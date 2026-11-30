// Sonar's page logic: render the board from window.RADAR, wire filters, sorting,
// search and the detail drawer. No framework, no network, no fetch: data.js arrives
// as a plain script tag and holds every row plus its farm plan.

(function () {
  'use strict';
  const R = window.RADAR;
  const $ = (s) => document.querySelector(s);
  const fmtUSD = (n) => {
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + Math.round(n / 1e3) + 'k';
    return '$' + n;
  };
  const fmtFull = (n) => '$' + n.toLocaleString('en-US');
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---- masthead stats ----
  const wl = R.rows.filter((r) => r.on_watchlist).length;
  $('#mast-stats').innerHTML = [
    [R.rows.length, 'ranked, no token yet'],
    [wl, 'on the house watchlist'],
    [fmtUSD(R.rows[0].implied_value_usd), 'top expected value'],
  ].map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');

  // ---- integrity strip: what this entry checked about itself, and its tested error ----
  const bt = R.backtest, ig = R.integrity;
  $('#integrity').innerHTML =
    `<div class="ig-row"><b>Model tested, twice.</b> Live tokens hidden from the fit and re-scored from their visible profile: holdout median error <b>${bt.holdout_mae_pct}%</b> (n=${bt.holdout_n}, fit from the other half only), in-sample ${bt.insample_mae_pct}% (n=${bt.insample_n}). Split rule <code>${esc(bt.holdout_seed_slug)}</code> — reproducible.</div>` +
    `<div class="ig-row checks">${ig.checked.map((c) => `<span class="ig-check">✓ ${esc(c)}</span>`).join('')}</div>`;

  // ---- category chips: the board's ten biggest categories ----
  const counts = {};
  for (const r of R.rows) counts[r.category ?? 'Uncategorized'] = (counts[r.category ?? 'Uncategorized'] ?? 0) + 1;
  const cats = Object.keys(counts).sort((a, b) => counts[b] - counts[a]).slice(0, 10);
  let activeCat = null;
  $('#cat-chips').innerHTML = cats.map((c) =>
    `<button class="chip" type="button" aria-pressed="false" data-cat="${esc(c)}">${esc(c)} <span aria-hidden="true">${counts[c]}</span></button>`).join('');

  // ---- state ----
  const state = { q: '', sort: 'rank', wlOnly: false, preOnly: true };

  const maxIv = Math.max(...R.rows.map((r) => r.implied_value_usd));

  function filtered() {
    const q = state.q.toLowerCase();
    let rows = R.rows.filter((r) => {
      if (state.wlOnly && !r.on_watchlist) return false;
      if (activeCat && (r.category ?? 'Uncategorized') !== activeCat) return false;
      if (!q) return true;
      return (r.name + ' ' + (r.category ?? '') + ' ' + r.chains.join(' ')).toLowerCase().includes(q);
    });
    const key = {
      rank: (r) => r.rank,
      tvl: (r) => -r.tvl_usd,
      growth: (r) => -(r.change_7d ?? -999),
      age: (r) => -(r.age_days ?? 0),
      anchor: (r) => -r.anchor_ratio,
    }[state.sort];
    return [...rows].sort((a, b) => key(a) - key(b) || a.rank - b.rank);
  }

  function render() {
    const rows = filtered();
    $('#board-count').textContent = `${rows.length} of ${R.rows.length} protocols · implied value = what a token would be worth if it launched today`;
    $('#rows').innerHTML = rows.map((r) => {
      const g = r.change_7d;
      const gcls = g === null ? '' : g >= 0 ? 'g-up' : 'g-down';
      const gtxt = g === null ? '—' : (g >= 0 ? '+' : '') + g.toFixed(1) + '%';
      const w = Math.max(2, Math.round(100 * r.implied_value_usd / maxIv));
      return `<tr tabindex="0" data-slug="${esc(r.slug)}">
        <td class="rank">${r.rank}</td>
        <td class="proto">${esc(r.name)}${r.on_watchlist ? '<span class="wl">WL</span>' : ''}
          <span class="bar" style="width:${w}%"></span></td>
        <td class="cat">${esc(r.category ?? '—')}</td>
        <td class="chains">${esc(r.chains.slice(0, 3).join(', '))}${r.chains.length > 3 ? ' +' + (r.chains.length - 3) : ''}</td>
        <td class="num">${fmtUSD(r.tvl_usd)}</td>
        <td class="num ${gcls}">${gtxt}</td>
        <td class="num odds">${(r.token_odds * 100).toFixed(0)}%</td>
        <td class="num ivalue"><i>${fmtUSD(r.implied_value_usd)}</i></td>
        <td class="since">${r.listed_at ?? 'unknown'}${r.age_days !== null ? '<br>' + (r.age_days < 365 ? r.age_days + 'd' : (r.age_days / 365).toFixed(1) + 'yr') + ' no token' : ''}</td>
      </tr>`;
    }).join('') || `<tr><td colspan="9" class="empty">No protocol matches. Clear the search or the category chip.</td></tr>`;
  }

  // ---- detail drawer ----
  function open(slug) {
    const r = R.rows.find((x) => x.slug === slug);
    if (!r) return;
    const d = $('#drawer');
    d.hidden = false;
    d.innerHTML = `
      <button class="close" type="button">Close</button>
      <h2>${esc(r.name)}</h2>
      <p class="sub">${esc(r.category ?? 'Uncategorized')} · ${esc(r.chains.join(', '))} · rank ${r.rank} of ${R.rows.length}${r.on_watchlist ? ' · house watchlist' : ''}</p>
      <div class="factors">
        <span>anchor ratio <b>${r.anchor_ratio.toFixed(3)}×</b> TVL <em class="ctx">multiplies</em></span>
        <span>youth <b>${r.youth.toFixed(2)}×</b> <em class="ctx">multiplies</em></span>
        <span>token odds <b>${(r.token_odds * 100).toFixed(0)}%</b> <em class="ctx">multiplies</em></span>
        <span>category factor ${r.category_factor.toFixed(2)}× <em class="ctx">context only — failed the audit</em></span>
        <span>chain heat ${r.chain_heat.toFixed(2)}× <em class="ctx">context only — failed the audit</em></span>
        <span>momentum ${r.momentum.toFixed(2)}× <em class="ctx">context only — failed the audit</em></span>
      </div>
      <dl class="kv">
        <dt>Expected value</dt><dd><b>${fmtFull(r.implied_value_usd)}</b> — launch value ${fmtFull(r.launch_value_usd)} × token odds ${(r.token_odds * 100).toFixed(0)}%</dd>
        <dt>TVL</dt><dd>${fmtFull(r.tvl_usd)}</dd>
        <dt>7-day TVL change</dt><dd>${r.change_7d === null ? 'unreported' : (r.change_7d >= 0 ? '+' : '') + r.change_7d.toFixed(2) + '%'}</dd>
        <dt>Tracked since</dt><dd>${r.listed_at ?? 'unknown'}${r.age_days !== null ? ` (${r.age_days} days, no token)` : ''}</dd>
        <dt>Token status</dt><dd>records no token (DefiLlama, ${esc(R.as_of)}) — not proof, check before acting</dd>
      </dl>
      <h3>Farm it — concrete steps</h3>
      <ol class="steps">${r.farm_steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`;
    d.querySelector('.close').addEventListener('click', () => { d.hidden = true; });
    d.focus();
  }

  $('#board').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-slug]');
    if (tr) open(tr.dataset.slug);
  });
  $('#board').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const tr = e.target.closest('tr[data-slug]'); if (tr) open(tr.dataset.slug); }
    if (e.key === 'Escape') $('#drawer').hidden = true;
  });

  // ---- controls ----
  $('#q').addEventListener('input', (e) => { state.q = e.target.value; render(); });
  $('#sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
  $('#wl-only').addEventListener('change', (e) => { state.wlOnly = e.target.checked; render(); });
  $('#pre-only').addEventListener('change', (e) => {
    // Off hides the ranked board and leaves only the already-trading table.
    document.querySelector('#board').style.display = e.target.checked ? '' : 'none';
    document.querySelector('#board-h').style.display = e.target.checked ? '' : 'none';
  });
  $('#cat-chips').addEventListener('click', (e) => {
    const b = e.target.closest('.chip');
    if (!b) return;
    activeCat = activeCat === b.dataset.cat ? null : b.dataset.cat;
    for (const c of document.querySelectorAll('.chip'))
      c.setAttribute('aria-pressed', String(c.dataset.cat === activeCat));
    render();
  });

  // ---- the already-trading set, kept apart ----
  $('#live-rows').innerHTML = R.live.map((p) =>
    `<tr><td class="proto">${esc(p.name)}</td><td class="cat">${esc(p.category ?? '—')}</td>
     <td class="num">${fmtUSD(p.tvl_usd)}</td><td class="num">${p.mcap_usd !== null ? fmtUSD(p.mcap_usd) : '—'}</td>
     <td class="num">${p.mcap_usd !== null ? (p.mcap_usd / Math.max(1, p.tvl_usd)).toFixed(2) + '×' : '—'}</td></tr>`).join('');

  // ---- the model, in words the reader can check ----
  const bands = R.anchor.bands.filter((b) => b.n > 0);
  $('#model-text').innerHTML =
    `The number comes only from the snapshot's own figures — no protocol is special-cased. ` +
    `For the protocols that <em>do</em> record tokens, we measure how their market cap relates to their TVL, ` +
    `in TVL bands from <code>${fmtFull(bands[0].edge_usd)}</code> up (median MC/TVL <code>${R.anchor.global_median_ratio.toFixed(3)}×</code> overall). ` +
    `That fitted curve is the <em>anchor</em>; a pre-token protocol's launch value is its TVL times the anchor at its size, times youth (the odds a launch is still coming decay with a ${R.model.youth_halflife_days}-day half-life). ` +
    `Then an honest part: we tested category factor, chain heat and momentum as multipliers, and <em>each one made the holdout prediction worse</em> — they dress up noise, so they are shown as context but never multiply the number. ` +
    `The board ranks by <em>expected value</em>: launch value times token odds — how often peers in the same category ended up launching (shrunk to the global rate, tempered by age). ` +
    `Whole-model holdout error: <code>${R.backtest.holdout_mae_pct}%</code>, against a ~90% floor for a perfect fit of this distribution — the rest is the market's own pricing noise. Model <code>${esc(R.model_version)}</code>, deterministic: same bytes in, same bytes out.`;

  render();
})();
