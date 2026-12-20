'use strict';
/* Cannonball, part 5 of 10: Reports: cop seen, pulled over, mine and everyone's.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
// ---------- reports: "cop seen" (tap) and "pulled over" (hold), mine + everyone's ----------
const HOUR = 3600e3;
const liveUntil = m => m.t + (m.type === 'roadside' ? 10 + (m.confirmations || 0) : m.type === 'crash' ? 30 + 5 * (m.confirmations || 0) : 0) * 60e3;
const isLive = m => Date.now() < liveUntil(m);
const ago = t => { const a = Date.now() - t; return a < HOUR ? `${Math.max(1, Math.round(a / 60000))} min ago` : a < 48 * HOUR ? `${Math.round(a / HOUR)} h ago` : `${Math.round(a / 24 / HOUR)} days ago`; };
const same = (a, b) => a.t === b.t && Math.abs(a.lat - b.lat) < 2e-4 && Math.abs(a.lng - b.lng) < 2e-4;
const allReports = () => [...mine.map(m => ({ ...shared.find(s => same(s, m)), ...m, confirmations: shared.find(s => same(s, m))?.confirmations || 0, own: true })),
  ...shared.filter(s => !mine.some(m => same(s, m)))];
const alertable = m => m.type === 'stop' || m.type === 'roadside' || (m.type === 'seen' && Date.now() - m.t < 3 * HOUR); // sightings expire, stops become history
const WHAT = { seen: 'Cop seen here', stop: 'Driver pulled over here (ticket spot)', roadside: 'Car pulled over by police', crash: 'Crash reported' };
function nearTown(p) { let best = null, bd = 40000; for (const [n, q] of Object.entries(PLACES)) { const d = dist(p, q); if (d < bd) { bd = d; best = n; } } return best; }
function drawMine() {
  mineLayer.clearLayers();
  for (const m of allReports()) {
    const age = Date.now() - m.t;
    const live = (m.type === 'roadside' || m.type === 'crash') && isLive(m), recent = m.type === 'seen' && age < 3 * HOUR;
    const cls = live ? 'rep road' : m.type === 'crash' ? 'rep seen' : m.type !== 'seen' ? 'rep stop' : recent ? 'rep seen recent' : 'rep seen';
    // fade as it ages: full for the first 30 min, down to 35% at 3 h (sightings) or 30 days (stops)
    const life = m.type === 'seen' ? 3 * HOUR : 30 * 24 * HOUR;
    const op = Math.max(0.35, 1 - 0.65 * Math.max(0, age - 30 * 60e3) / life);
    const c = m.confirmations || 0, ck = c ? `<b class="ck${c > 1 ? ' two' : ''}">${c > 1 ? '✓✓' : '✓'}</b>` : '';
    const when = new Date(m.t).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const where = m.town || nearTown([m.lat, m.lng]);
    L.marker([m.lat, m.lng], { opacity: op, icon: L.divIcon({ className: '', iconSize: null, html: `<div class="${cls}"><i></i>${ck}</div>` }), zIndexOffset: live ? 900 : recent ? 800 : 300 })
      .bindPopup(`<div class="repPop"><b>${WHAT[m.type]}</b>${when} · ${ago(m.t)}<br>${where ? `Near ${esc(where)} · ` : ''}${m.lat.toFixed(4)}, ${m.lng.toFixed(4)}<br>${c ? `✓ Confirmed by ${c} other driver${c > 1 ? 's' : ''}` : 'Not confirmed yet'}${m.own ? ' · your report' : ''}</div>`).addTo(mineLayer);
  }
  $('mineCount').textContent = `${mine.length} report${mine.length === 1 ? '' : 's'} saved on this phone${shared.length ? `, ${shared.length} from everyone` : ''}.`;
}
// a report waits on the phone for the undo window, then goes to the shared database
const UNDO_MS = 3200;
let pending = null; // {r, timer}
function reportCop(type, byVoice) {
  if (!last) return toast('Waiting for GPS');
  const dup = mine.at(-1);
  if (dup && dup.type === type && Date.now() - dup.t < 30e3 && dist(last.p, [dup.lat, dup.lng]) < 300) return toast('Already reported');
  flushPending();
  const r = { lat: +last.p[0].toFixed(4), lng: +last.p[1].toFixed(4), t: Date.now(), type };
  mine.push(r); store.set('mine', mine); drawMine(); if (trip) { trip.reports.push(r); logTrip(); }
  navigator.vibrate?.(type === 'seen' ? 80 : [60, 60, 60]);
  const msg = { seen: 'Cop spot saved', stop: 'Pulled-over spot saved', roadside: 'Move-over alert sent', crash: 'Crash alert sent' }[type];
  toast(msg); if (byVoice) speak(`Got it. ${msg}. Say undo to take it back.`);
  const b = $('copHereBtn'); b.classList.add('undoing'); // turns into Undo right away, then fades back
  clearTimeout(b._t1); clearTimeout(b._t2);
  b._t2 = setTimeout(() => b.classList.remove('undoing'), UNDO_MS);
  pending = { r, timer: setTimeout(flushPending, UNDO_MS + 400) };
}
function flushPending() { if (!pending) return; clearTimeout(pending.timer); const { r } = pending; pending = null; if (!r.hold) sendReport(r); }
function undoReport(byVoice) {
  if (!pending) return false;
  clearTimeout(pending.timer); mine = mine.filter(m => m !== pending.r); if (trip) { trip.reports = trip.reports.filter(m => m !== pending.r); logTrip(); } pending = null;
  store.set('mine', mine); drawMine();
  const b = $('copHereBtn'); clearTimeout(b._t2); b.classList.remove('undoing', 'done');
  navigator.vibrate?.([30, 40, 30]); toast('Report removed'); if (byVoice) speak('Removed.');
  return true;
}
{ // tap = cop seen, hold = I got pulled over; while it shows Undo, a tap takes the last report back
  const b = $('copHereBtn'); let t = null, held = false;
  b.addEventListener('pointerdown', () => { held = false; if (b.classList.contains('undoing')) return; t = setTimeout(() => { held = true; reportCop('stop'); }, 650); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) b.addEventListener(ev, () => clearTimeout(t));
  b.addEventListener('click', () => { if (held) return; if (b.classList.contains('undoing')) undoReport(); else reportCop('seen'); });
  b.addEventListener('contextmenu', e => e.preventDefault());
}
// shared database: the alert server keeps everyone's reports (location, type, time only)
const api = (path, init) => fetch(`${opt.server.replace(/\/$/, '')}${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(opt.token)}`, init);
async function sendReport(r) {
  if (!opt.server) return;
  const headers = { 'Content-Type': 'application/json' }; if (acct) headers['X-Account'] = acct.serial;
  try {
    const j = await (await api('/report', { method: 'POST', headers, body: JSON.stringify({ lat: r.lat, lng: r.lng, t: r.t, type: r.type }) })).json();
    if (j.id) { r.id = j.id; r.key = j.key; store.set('mine', mine); logTrip(); } // the key lets this phone take it back in the end-of-drive review
  } catch { /* kept on the phone */ }
}
async function syncReports() {
  if (!opt.server) return;
  try { const r = await api(`/reports?since=${Date.now() - 30 * 24 * HOUR}`); if (r.ok) { shared = await r.json(); drawMine(); } } catch {}
}
setInterval(syncReports, 2 * 60 * 1000);

// pixel fire and smoke particles around the speed digits (shown by the .fire / .smoke classes)
{
  const mk = (box, n, colors, rise, sizes) => { for (let k = 0; k < n; k++) { const i = document.createElement('i');
    i.style.cssText = `--x:${Math.random() * 100}%;--y:${Math.random() * 55}%;--s:${sizes[Math.random() * sizes.length | 0]}px;--c:${colors[Math.random() * colors.length | 0]};--t:${0.7 + Math.random() * 0.7}s;--d:${-Math.random() * 1.4}s;--r:-${rise + Math.random() * 14}px`; box.append(i); } };
  const f = document.querySelector('.pxfire'), sm = document.querySelector('.pxsmoke');
  if (f) mk(f, 44, ['#ffd23f', '#ffb52e', '#ff7a1a', '#e8431a', '#b8231a'], 0, [3, 4, 4, 5, 6]);
  if (sm) mk(sm, 10, ['#9aa0a6', '#b8bdc4', '#7d8289'], 40, [4, 5, 6]);
}
