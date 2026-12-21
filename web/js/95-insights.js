// ---------- filter menu (bottom-right) + the Data lab tab ----------
(() => {
  const menu = $('filterMenu'), fab = $('filterFab');
  const draw = () => {
    menu.innerHTML = Object.entries(CATS).map(([k, v]) => `<button data-k="${k}" class="${k === catFilter ? 'on' : ''}"><i></i>${v}</button>`).join('') + `<hr><label class="inten">Intensity<input type="range" id="heatOp" min="15" max="100" value="${Math.round((opt.heatOp ?? 1) * 100)}"></label><hr><button data-k="_lab"><i></i>Data lab: patterns &amp; charts</button>`;
    $('filterDot').hidden = catFilter === 'all';
  };
  fab.onclick = e => { e.stopPropagation(); draw(); menu.hidden = !menu.hidden; };
  document.addEventListener('click', e => { if (!menu.contains(e.target)) menu.hidden = true; });
  menu.addEventListener('input', e => { if (e.target.id !== 'heatOp') return; opt.heatOp = e.target.value / 100; store.set('opt', opt); heat.redraw(); scheduleDots(); });
  menu.onclick = e => {
    const k = e.target.closest('button')?.dataset.k; if (!k) return;
    menu.hidden = true;
    if (k === '_lab') return openLab();
    catFilter = k; draw(); heatAt = null; refreshHeat(); scheduleDots();
    toast(k === 'all' ? 'Showing all stops' : 'Showing: ' + CATS[k]);
  };
  $('insClose').onclick = () => { $('insights').hidden = true; };

  // ---- Data lab. $1.50 lifetime; the promo code unlocks it free. (Checkout isn't wired yet: set CANNONBALL.payLink to a payment link.)
  const PROMO = 'peach', PRICE = '$1.50';
  let ins = null, metric = 'n', days = 'all';
  async function openLab() {
    $('insights').hidden = false;
    if (!opt.pro) return lock();
    if (!ins) { try { ins = await (await fetch('data/insights.json')).json(); } catch { $('insBody').innerHTML = '<p>Could not load the data.</p>'; return; } }
    body();
  }
  function lock(msg = '') {
    $('insBody').innerHTML = `<div class="lock"><h2>Data lab</h2><p>See how 30 million Texas traffic stops break down by hour, weekday, violation and year, how we built the map, and slice it yourself.</p>
      <button class="buy" id="buyBtn">Unlock for ${PRICE} (lifetime)</button><p>Have a promo code?</p><input id="promoIn" placeholder="promo code" autocapitalize="off" autocomplete="off"><button class="apply" id="promoGo">Apply</button><p id="promoMsg">${msg}</p></div>`;
    $('buyBtn').onclick = () => { const l = window.CANNONBALL?.payLink; l ? open(l, '_blank', 'noopener') : toast('Checkout is not live yet. A promo code works for now.'); };
    $('promoGo').onclick = () => { if ($('promoIn').value.trim().toLowerCase() === PROMO) { opt.pro = 1; store.set('opt', opt); toast('Unlocked. Welcome in.'); openLab(); } else $('promoMsg').textContent = 'That code did not work.'; };
  }
  const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const M = { n: ['Number of stops', r => r.n], sp: ['% speeding', r => r.sp / r.n], eq: ['% equipment', r => r.eq / r.n], pa: ['% paperwork', r => r.pa / r.n], mv: ['% other moving', r => r.mv / r.n], ci: ['% ticketed (not warned)', r => r.ntx ? r.cit / r.ntx : NaN] };
  const DAYSETS = { all: [0, 1, 2, 3, 4, 5, 6], wk: [1, 2, 3, 4], fri: [5, 6], sun: [0] };
  const rows = () => ins.hd.map(a => ({ d: a[0], h: a[1], n: a[2], sp: a[3], cit: a[4], eq: a[5], pa: a[6], mv: a[7], ntx: a[8] }));
  function agg(list) { const o = { n: 0, sp: 0, cit: 0, eq: 0, pa: 0, mv: 0, ntx: 0 }; for (const r of list) for (const k in o) o[k] += r[k]; return o; }
  const col = t => `hsl(${42 - 42 * t} 90% ${88 - 40 * t}%)`; // pale yellow -> orange-red
  function body() {
    const R = rows(), f = M[metric][1], ds = DAYSETS[days];
    $('insBody').innerHTML = `<p>${ins.rows.toLocaleString()} recorded vehicle stops, ${ins.years[0]}-${ins.years[1]}. Pick a measure and a set of days; the charts update.</p>
      <div class="chips" id="mChips">${Object.entries(M).map(([k, v]) => `<button data-m="${k}" class="${k === metric ? 'on' : ''}">${v[0]}</button>`).join('')}</div>
      <div class="chips" id="dChips">${[['all', 'Every day'], ['wk', 'Mon-Thu'], ['fri', 'Fri-Sat'], ['sun', 'Sunday']].map(([k, v]) => `<button data-d="${k}" class="${k === days ? 'on' : ''}">${v}</button>`).join('')}</div>
      <h3>When: ${M[metric][0]} by weekday and hour</h3><canvas id="c1" width="760" height="300"></canvas>
      <h3>By hour (days selected)</h3><canvas id="c2" width="760" height="220"></canvas>
      <h3>What kind of stop?</h3><canvas id="c3" width="760" height="200"></canvas><p>Ticketed share uses the statewide file only (it records warnings too; Houston and San Antonio list citations only).</p>
      <h3>Per year</h3><canvas id="c4" width="760" height="200"></canvas>
      <h3>How far over the limit (Houston citations)</h3><canvas id="c5" width="760" height="200"></canvas>
      <h3>Is anything over 10% a guaranteed ticket?</h3><p>Stops logged as "Speeding 10%+ over the limit" ended in a ticket ${ins.sev.find(x => x[0].startsWith('10'))?.[2]}% of the time; plain "Speeding" only ${ins.sev.find(x => x[0].startsWith('Speeding'))?.[2]}%. That shows how officers <i>recorded</i> the stop, which follows the outcome, so it is not a promise about any single driver.</p>
      <h3>How we got here</h3><ul><li>Merged three public files (Texas statewide 2006-2017, Houston and San Antonio to 2020) and kept vehicle stops only.</li><li>Placed every stop at its recorded position, grouped into 100 m cells, and drew each cell on its nearest road.</li><li>Tagged each stop speeding, equipment, paperwork or other from its violation text.</li><li>These are patterns in what was recorded, not proof of why police act, and older than today's roads and laws.</li></ul>`;
    $('mChips').onclick = e => { const k = e.target.dataset.m; if (k) { metric = k; body(); } };
    $('dChips').onclick = e => { const k = e.target.dataset.d; if (k) { days = k; body(); } };
    // 1. weekday x hour grid
    const c1 = $('c1').getContext('2d'), vals = [];
    for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) { const v = f(agg(R.filter(r => r.d === d && r.h === h))); vals.push(v); }
    const fin = vals.filter(Number.isFinite), lo = Math.min(...fin), hi = Math.max(...fin);
    c1.font = '13px system-ui'; c1.fillStyle = '#888';
    for (let d = 0; d < 7; d++) { c1.fillStyle = '#888'; c1.fillText(DN[d], 4, 20 + d * 38 + 12); for (let h = 0; h < 24; h++) { const v = vals[d * 24 + h]; c1.fillStyle = Number.isFinite(v) ? col((v - lo) / (hi - lo || 1)) : '#ddd'; c1.fillRect(44 + h * 29.5, 8 + d * 38, 28, 36); } }
    c1.fillStyle = '#888'; for (let h = 0; h < 24; h += 3) c1.fillText(h + ':00', 44 + h * 29.5, 294);
    // 2. by hour
    const hv = Array.from({ length: 24 }, (_, h) => f(agg(R.filter(r => r.h === h && ds.includes(r.d))))), c2 = $('c2').getContext('2d'), mx = Math.max(...hv.filter(Number.isFinite));
    hv.forEach((v, h) => { if (!Number.isFinite(v)) return; c2.fillStyle = col(v / mx); const bh = 170 * v / mx; c2.fillRect(8 + h * 31, 190 - bh, 26, bh); });
    c2.fillStyle = '#888'; c2.font = '12px system-ui'; for (let h = 0; h < 24; h += 3) c2.fillText(h, 14 + h * 31, 210);
    // 3. category bars
    const c3 = $('c3').getContext('2d'), names = ['Speeding', 'Equipment', 'Paperwork', 'Other moving'], tot = ins.cat.reduce((a, x) => a + x[1], 0);
    ins.cat.forEach((x, i) => { c3.fillStyle = col(.15 + i * .25); c3.fillRect(130, 14 + i * 44, 560 * x[1] / tot / .6, 30); c3.fillStyle = '#666'; c3.font = '13px system-ui'; c3.fillText(names[x[0]], 8, 34 + i * 44); c3.fillText(`${Math.round(100 * x[1] / tot)}% of stops · ${x[2]}% ticketed`, 136, 34 + i * 44); });
    // 4. per year
    const c4 = $('c4').getContext('2d'), ym = Math.max(...ins.year.map(y => y[1])), bw = 740 / ins.year.length;
    ins.year.forEach((y, i) => { c4.fillStyle = col(y[1] / ym * .8); c4.fillRect(10 + i * bw, 170 - 150 * y[1] / ym, bw - 6, 150 * y[1] / ym); c4.fillStyle = '#666'; c4.font = '11px system-ui'; c4.fillText(y[0], 10 + i * bw, 190); });
    // 5. how far over (Houston)
    const order = ['1-5', '6-10', '11-15', '16-20', '21-30', '31+'], H = Object.fromEntries(ins.houston_over.map(x => [x[0], x[1]])), ht = Object.values(H).reduce((a, b) => a + b, 0), c5 = $('c5').getContext('2d');
    order.forEach((k, i) => { const v = (H[k] || 0) / ht; c5.fillStyle = col(i / 5); c5.fillRect(14 + i * 122, 170 - 150 * v / .35, 100, 150 * v / .35); c5.fillStyle = '#666'; c5.font = '12px system-ui'; c5.fillText(`${k} mph over · ${Math.round(100 * v)}%`, 14 + i * 122, 190); });
  }
})();
