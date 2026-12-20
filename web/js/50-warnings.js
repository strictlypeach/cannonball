'use strict';
/* Cannonball, part 6 of 10: Warnings: town-to-town speed records, kept on the server under the account code.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
// ---------- Warnings: highest average speed town to town vs the limit (stored on the server under the account code) ----------
// Unlocks after 3 strikes: three separate times at 25%+ over the limit. Shown after the drive, never while moving.
let trip = null, testLimit = null;
const TOWN_R = 4000, STRIKES = 3;
function townAt(p) { for (const [n, q] of Object.entries(PLACES)) if (dist(p, q) < TOWN_R) return n; return null; }
function trackTrip(here, mps, mph, limit) {
  if (!trip || !opt.speedometer) return;
  const prev = trip.prev; trip.prev = here;
  // strikes: entering fire speed counts once; it re-arms after 60 s back under it
  const fire = limit && mph != null && mph >= limit * 1.25;
  if (fire && !trip.fire && Date.now() - trip.fireOffAt > 60e3) { trip.fire = true; trip.strikes = (trip.strikes || 0) + 1; } // held in memory until the drive ends, then sent to the account
  if (!fire && trip.fire) { trip.fire = false; trip.fireOffAt = Date.now(); }
  autoPulledOver(here, mph, limit);
  const town = townAt(here);
  if (town) { // inside a town: close the open stretch if it came from another town, then start fresh from here
    const c = trip.cur;
    if (c && c.from !== town && c.d > 3000 && c.time > 0) trip.segs.push({ from: c.from, to: town, d: c.d, avg: c.d / c.time * 2.237, lim: c.limT ? c.limSum / c.limT : null });
    trip.cur = { from: town, d: 0, time: 0, limSum: 0, limT: 0 };
    return;
  }
  if (!prev || !trip.cur || !mps || mps < 2.2) return; // only count moving time (5+ mph)
  const d = dist(prev, here), t = d / mps;
  trip.cur.d += d; trip.cur.time += t;
  if (limit) { trip.cur.limSum += limit * t; trip.cur.limT += t; }
}
// "pulled over" without touching the phone: speeding, then a sudden stop on a 40+ mph road that lasts 90 s.
// The pin is held on the phone (not shared) until the driver confirms it in the end-of-drive review.
let clockSkew = 0; const now = () => Date.now() + clockSkew; // clockSkew is for tests only
function autoPulledOver(here, mph, limit) {
  if (mph == null) return;
  if (limit && mph > limit + 2) trip.speedingAt = now();
  if (mph >= 3) { trip.stopAt = null; trip.stopDropped = false; return; }
  if (!trip.stopAt) { trip.stopAt = now(); trip.stopFromSpeeding = now() - trip.speedingAt < 45e3 && (limit || 0) >= 40; return; }
  if (trip.stopFromSpeeding && !trip.stopDropped && now() - trip.stopAt >= 90e3) {
    trip.stopDropped = true;
    const r = { lat: +here[0].toFixed(4), lng: +here[1].toFixed(4), t: Date.now(), type: 'stop', auto: true, hold: true };
    mine.push(r); store.set('mine', mine); trip.reports.push(r); logTrip(); drawMine(); // silent: no voice, no buzz during a stop
  }
}
function logTrip() { if (trip) store.set('tripLog', { t0: trip.t0, reports: trip.reports }); }
// Speed records are never kept on the phone. When a drive ends they go to the server under the account code (no account, no record).
let W = { unlocked: false, stretches: {} };
const setW = w => { W = { unlocked: !!w?.unlocked, stretches: Object.fromEntries((w?.stretches || []).map(g => [`${g.from}→${g.to}`, g])) }; $('warnSec').hidden = !W.unlocked; };
async function refreshWarn() {
  if (!acct || !opt.server) return setW(null);
  try { const r = await api('/warnings', { headers: { 'X-Account': acct.serial } }); setW(r.ok ? await r.json() : null); } catch {}
}
async function finishTrip() {
  if (!trip) return;
  const segs = trip.segs, strikes = trip.strikes || 0, log = { t0: trip.t0, reports: trip.reports }; trip = null;
  let first = false;
  if (acct && opt.server && (segs.length || strikes)) try {
    const r = await post('/trip', { segs: segs.map(g => ({ from: g.from, to: g.to, d: Math.round(g.d), avg: +g.avg.toFixed(1), lim: g.lim ? +g.lim.toFixed(1) : null })), strikes }, acct.serial);
    if (r.ok) { const j = await r.json(); first = !!j.firstUnlock; setW(j); }
  } catch {}
  const after = async () => {
    if (!W.unlocked) return;
    const need = Object.values(W.stretches).filter(g => !g.typ); // normal pace is looked up only once unlocked
    await Promise.race([Promise.all(need.map(async g => { const typ = await typicalFor(g); if (typ) { const r = await post('/warnings/typ', { from: g.from, to: g.to, typ }, acct.serial); if (r.ok) setW(await r.json()); } })), new Promise(r => setTimeout(r, 4000))]);
    if (first) $('strikeDlg').showModal();
  };
  showReview(log, after);
}
// end-of-drive review: keep or remove each spot from the drive (also shown on next launch if the app was closed mid-drive)
function showReview(log, then = () => {}) {
  store.set('tripLog', null);
  const items = (log?.reports || []).filter(r => mine.includes(r) || mine.some(m => m.t === r.t && m.lat === r.lat));
  if (!items.length) return then();
  const real = items.map(r => mine.find(m => m.t === r.t && m.lat === r.lat) || r);
  const label = r => r.auto ? 'Pulled over ' : { seen: 'Cop seen ', stop: 'Pulled over ', roadside: 'Someone pulled over', crash: 'Crash ' }[r.type];
  const row = (r, i) => `<div class="rvItem keep" data-i="${i}"><span>${label(r)}${r.auto ? '<span class="tag">auto</span>' : ''}<small>${new Date(r.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · ${esc(nearTown([r.lat, r.lng]) || 'open road')}</small></span><b class="mark">✓</b></div>`;
  const seen = real.map((r, i) => [r, i]).filter(([r]) => r.type !== 'stop'), stops = real.map((r, i) => [r, i]).filter(([r]) => r.type === 'stop');
  $('reviewSeen').innerHTML = seen.length ? `<div class="rvGroup"><h3>Cops</h3>${seen.map(([r, i]) => row(r, i)).join('')}</div>` : '';
  $('reviewStops').innerHTML = stops.length ? `<div class="rvGroup"><h3>Pulled over</h3>${stops.map(([r, i]) => row(r, i)).join('')}</div>` : '';
  // swipe left = remove, swipe right = keep (like email). Tap toggles too.
  $('reviewDlg').querySelectorAll('.rvItem').forEach(el => {
    const set = keep => { el.classList.toggle('keep', keep); el.classList.toggle('drop', !keep); el.querySelector('.mark').textContent = keep ? '✓' : '✕'; };
    let x0 = null, dx = 0;
    el.addEventListener('pointerdown', e => { x0 = e.clientX; dx = 0; el.classList.add('dragging'); el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', e => { if (x0 == null) return; dx = e.clientX - x0; el.style.transform = `translateX(${Math.max(-90, Math.min(90, dx))}px)`; });
    const up = () => { if (x0 == null) return; el.classList.remove('dragging'); el.style.transform = ''; if (Math.abs(dx) > 50) set(dx > 0); else if (Math.abs(dx) < 6) set(!el.classList.contains('keep')); x0 = null; };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
  $('reviewForm').onsubmit = e => {
    e.preventDefault();
    real.forEach((r, i) => {
      const keep = $('reviewForm').querySelector(`.rvItem[data-i="${i}"]`).classList.contains('keep');
      if (keep) { if (r.hold) { delete r.hold; sendReport(r); } return; }
      mine = mine.filter(m => m !== r);
      if (r.id && r.key && opt.server) api('/report/remove', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, key: r.key }) }).then(() => syncReports()).catch(() => {});
    });
    store.set('mine', mine); drawMine(); $('reviewDlg').close(); then();
  };
  $('reviewDlg').showModal();
}
// color vs the posted limit: green on it, yellow a bit slow, red too fast or way too slow
function rate(g) {
  const avg = Math.round(g.avg), lim = g.lim && Math.round(g.lim / 5) * 5;
  if (!lim) return { cls: '', avg };
  const over = avg - lim, fx = opt.fx === 'enhanced' ? (avg >= lim * 1.25 ? ' fx-fire' : avg >= lim * 1.2 ? ' fx-smoke' : '') : '';
  return { avg, cls: over > 2 ? 'w-red' + fx : over >= -5 ? 'w-green' : over >= -15 ? 'w-yellow' : 'w-red' };
}
const fmtDur = sec => { const m = Math.round(sec / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
// "normal" pace for a stretch: what the routing service expects between the two towns (no live traffic)
async function typicalFor(g) {
  const A = PLACES[g.from], B = PLACES[g.to]; if (!A || !B) return null;
  try {
    const j = await (await fetch(`https://router.project-osrm.org/route/v1/driving/${A[1]},${A[0]};${B[1]},${B[0]}?overview=false`)).json();
    const r = j.routes?.[0]; return r ? r.distance / r.duration * 2.237 : null;
  } catch { return null; }
}
async function openWarnings() {
  await refreshWarn();
  const MIN_TRIPS = 3, all = Object.entries(W.stretches).filter(([, g]) => (g.n || 1) >= MIN_TRIPS);
  const card = ([k, g]) => {
    const r = rate(g), you = g.d / (g.avg / 2.237), typ = g.typ ? g.d / (g.typ / 2.237) : null;
    return `<div class="tripCard" data-k="${esc(k)}"><div class="tHead"><b>${esc(g.from)} to ${esc(g.to)}</b><small>${(g.d / M_PER_MI).toFixed(0)} mi${g.lim ? ` · limit ${Math.round(g.lim / 5) * 5}` : ''} · ${g.n} trips</small></div>
      <div class="tCols"><div><span>You (top)</span><b class="${r.cls}">${r.avg}</b><small>mph · ${fmtDur(you)}</small></div><div><span>Normal</span><b>${g.typ ? Math.round(g.typ) : '-'}</b><small>mph${typ ? ' · ' + fmtDur(typ) : ''}</small></div></div></div>`;
  };
  const MAJOR = ['Austin', 'Houston', 'Dallas', 'San Antonio', 'Fort Worth', 'El Paso', 'Corpus Christi', 'Lubbock', 'Amarillo', 'Waco', 'Laredo'];
  const isLong = ([, g]) => g.d / (g.avg / 2.237) > 3600 || (MAJOR.includes(g.from) && MAJOR.includes(g.to)); // a major city to another major city, or over an hour
  all.sort({ taken: (a, b) => (b[1].n || 1) - (a[1].n || 1), fast: (a, b) => b[1].avg - a[1].avg, long: (a, b) => b[1].d - a[1].d }[opt.warnSort] || (() => 0));
  const city = all.filter(x => !isLong(x)), long = all.filter(isLong);
  $('warnList').innerHTML = all.length
    ? (city.length ? `<h3 class="grp">City trips</h3>${city.map(card).join('')}` : '') + (long.length ? `<h3 class="grp">Major cities</h3>${long.map(card).join('')}` : '')
    : '<p class="muted">Trips you make 3 or more times show up here.</p>';
  const ws = document.querySelector(`#warnSort [value=${opt.warnSort || 'taken'}]`); if (ws) ws.checked = true;
  $('warnDlg').showModal(); clearInterval(warnT); warnT = setInterval(warnCheck, 200); $('warnDlg').scrollTop = 0; $('warnEnd').classList.remove('atEnd');
}
const warnCheck = () => { const d = $('warnDlg'); $('warnEnd').classList.toggle('atEnd', d.scrollTop + d.clientHeight >= d.scrollHeight - 40); };
let warnT = null;
$('warnDlg').addEventListener('scroll', warnCheck);
$('warnDlg').addEventListener('close', () => clearInterval(warnT));
$('warnSort').onchange = e => { opt.warnSort = e.target.value; store.set('opt', opt); openWarnings(); };
$('warnList').onclick = e => { const r = e.target.closest('.tripCard'); if (r) openStretch(r.dataset.k); };
function openStretch(k) {
  const g = W.stretches[k]; if (!g) return;
  const r = rate(g), you = g.d / (g.avg / 2.237), typ = g.typ ? g.d / (g.typ / 2.237) : null, lim = g.lim ? Math.round(g.lim / 5) * 5 : null;
  const diff = typ ? Math.round((typ - you) / 60) : null;
  $('stTitle').textContent = `${g.from} to ${g.to}`;
  $('stBody').innerHTML = `<p class="muted">${(g.d / M_PER_MI).toFixed(0)} mi${lim ? ` · limit ${lim}` : ''}</p>
    <div class="stCard"><div><span class="k">You</span><div class="v ${r.cls}">${r.avg} mph</div></div><div style="text-align:right"><small>${fmtDur(you)}</small></div></div>
    <div class="stCard"><div><span class="k">Normal pace</span><div class="v">${g.typ ? Math.round(g.typ) + ' mph' : '-'}</div></div><div style="text-align:right"><small>${typ ? fmtDur(typ) : ''}</small></div></div>
    ${diff != null ? `<p class="muted">${diff > 0 ? `${diff} min faster than normal.` : diff < 0 ? `${-diff} min slower than normal.` : 'About the normal time.'}</p>` : ''}
    <p class="tiny muted">Estimate from GPS. Only your own drives are shown.</p>`;
  $('stretchDlg').showModal(); $('stretchDlg').scrollTop = 0;
}
$('warnDelBtn').onclick = async () => { if (!confirm('Delete all warnings? This cannot be undone.')) return; try { const r = await post('/warnings/clear', {}, acct.serial); setW(r.ok ? await r.json() : null); } catch {} $('warnDlg').close(); toast('Deleted'); };
$('warnOpenBtn').onclick = () => openWarnings(false);
$('warnSec').hidden = true; // shown once the server says 3 strikes have unlocked it
