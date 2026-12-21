'use strict';
/* Cannonball, part 10 of 10: UI wiring, bottom sheet, Google Maps import, driving prompt and start-up.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
// ---------- UI wiring ----------
let toastT;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3500); }
$('places').innerHTML = Object.keys(PLACES).sort().map(n => `<option value="${esc(n)}">`).join('');
$('routeForm').addEventListener('submit', planRoute);
$('swapBtn').onclick = () => { const a = $('from').value; $('from').value = $('to').value; $('to').value = a; };
$('meBtn').onclick = async () => {
  try { const p = await myLocation(); $('from').value = `${p[0].toFixed(5)},${p[1].toFixed(5)}`; map.setView(p, 12); }
  catch (e) { toast(e.message); }
};
$('startBtn').onclick = () => startDrive(false);
$('driveBtn').onclick = () => startDrive(false);
$('simBtn').onclick = () => startDrive(true);
$('endDriveBtn').onclick = endDrive;
$('muteBtn').onclick = () => { muted = !muted; $('muteBtn').classList.toggle('off', muted); $('muteBtn').setAttribute('aria-label', muted ? 'Unmute voice' : 'Mute voice'); if (muted) speechSynthesis?.cancel(); };
$('clearBtn').onclick = () => { route = null; viaStops = []; showVia(); routeLayer.clearLayers(); dropLayer.clearLayers(); mileLayer.clearLayers(); mileMarks = []; heatAll(); $('result').hidden = true; $('explore').hidden = false; setSheet('peek'); };

// ---------- bottom sheet: tap or drag the handle between peek / half / full ----------
const sheet = $('sheet'), STATES = ['peek', 'half', 'full'];
function setSheet(st) {
  sheetState = st; sheet.style.removeProperty('--h'); sheet.className = st;
  requestAnimationFrame(() => setTimeout(syncSheetY, 300));
}
function syncSheetY() { // keep map attribution and toasts above the sheet
  const h = innerWidth >= 900 ? 0 : sheet.offsetHeight;
  document.documentElement.style.setProperty('--attrY', h + 'px');
  document.documentElement.style.setProperty('--toastY', (h + 16) + 'px');
}
{
  let y0 = null, h0 = 0, moved = false;
  const grab = $('grab');
  grab.addEventListener('pointerdown', e => { y0 = e.clientY; h0 = sheet.offsetHeight; moved = false; sheet.classList.add('dragging'); grab.setPointerCapture(e.pointerId); });
  grab.addEventListener('pointermove', e => {
    if (y0 == null) return;
    const dy = y0 - e.clientY; if (Math.abs(dy) > 4) moved = true;
    sheet.style.setProperty('--h', Math.max(120, h0 + dy) + 'px');
  });
  grab.addEventListener('pointerup', e => {
    if (y0 == null) return;
    sheet.classList.remove('dragging');
    if (!moved) { setSheet(STATES[(STATES.indexOf(sheetState) + 1) % 3]); y0 = null; return; }
    const h = sheet.offsetHeight / innerHeight; y0 = null;
    setSheet(h < 0.36 ? 'peek' : h < 0.7 ? 'half' : 'full');
  });
  addEventListener('resize', syncSheetY);
}
$('locateBtn').onclick = async () => {
  try {
    const p = await myLocation();
    if (!meMarker) meMarker = L.marker(p, { icon: L.divIcon({ className: '', html: '<div class="me-dot"></div>', iconSize: [22, 22] }), zIndexOffset: 1000 }).addTo(map);
    meMarker.setLatLng(p); map.setView(p, 14); $('locateBtn').classList.add('on');
  } catch (e) { toast(e.message); }
};
$('settingsBtn').onclick = () => { renderScout(); $('settings').showModal(); };
$('settings').addEventListener('change', e => {
  if (optMap[e.target.id]) opt[optMap[e.target.id]] = e.target.checked;
  if (e.target.id === 'optDist') opt.dist = +e.target.value;
  store.set('opt', opt); applyLayers();
  if (e.target.id === 'optTime' && route) scoreRoute();
});
let clickN = 0;
map.on('contextmenu', e => {
  const v = `${e.latlng.lat.toFixed(5)},${e.latlng.lng.toFixed(5)}`;
  if (clickN++ % 2 === 0) { $('from').value = v; toast('From set. Long-press again for To.'); }
  else { $('to').value = v; planRoute(); }
});

// ---------- import directions from Google Maps (share or paste the link) ----------
function parseGmaps(text) {
  const m = String(text).match(/https?:\/\/[^\s]+/); if (!m) return null;
  let u; try { u = new URL(m[0]); } catch { return null; }
  if (/^(maps\.app\.goo\.gl|goo\.gl)$/.test(u.host)) return { short: u.href };
  if (!/(^|\.)google\.[a-z.]+$/.test(u.host) && u.host !== 'maps.google.com') return null;
  const q = u.searchParams;
  if (q.get('api') === '1' && q.get('destination')) return { stops: [q.get('origin') || '', ...(q.get('waypoints') || '').split('|').filter(Boolean), q.get('destination')] };
  if (q.get('daddr')) return { stops: [q.get('saddr') || '', ...q.get('daddr').split('+to:')] };
  const p = u.pathname.split('/'), i = p.indexOf('dir');
  if (i >= 0) {
    const stops = [];
    for (const seg of p.slice(i + 1)) { if (seg.startsWith('@') || seg.startsWith('data=')) break; stops.push(decodeURIComponent(seg.replace(/\+/g, ' '))); }
    while (stops.length && stops[stops.length - 1] === '') stops.pop();
    if (stops.length >= 2) return { stops };
  }
  return null;
}
async function importGmaps(text) {
  let g = parseGmaps(text);
  if (g?.short) {
    if (!opt.server) return toast('Short links need the alert server (Settings). Or open the link in a browser and copy the full address.');
    try { const r = await api('/resolve?url=' + encodeURIComponent(g.short)); g = parseGmaps((await r.json()).url); } catch { g = null; }
  }
  if (!g?.stops) return toast("That doesn't look like a Google Maps directions link");
  const [first, ...rest] = g.stops, lastStop = rest.pop();
  $('from').value = first || 'My location'; $('to').value = lastStop; viaStops = rest; showVia();
  $('importDlg').close?.();
  toast(`Copied from Google Maps${rest.length ? ` with ${rest.length} stop${rest.length > 1 ? 's' : ''}` : ''}`);
  planRoute();
}
function showVia() { $('viaChip').hidden = !viaStops.length; $('viaChip').textContent = `+ ${viaStops.length} stop${viaStops.length === 1 ? '' : 's'} in between`; }
$('viaChip').onclick = () => { viaStops = []; showVia(); toast('Stops removed'); };
$('importBtn').onclick = async () => {
  try { const t = await navigator.clipboard.readText(); if (parseGmaps(t)) return importGmaps(t); } catch {}
  $('importDlg').showModal(); $('importText').focus();
};
$('importForm').addEventListener('submit', e => { e.preventDefault(); importGmaps($('importText').value); });

// ---------- "Driving detected" prompt (opened from the car-Bluetooth text or a phone automation) ----------
$('dpStart').onclick = () => { $('drivePrompt').hidden = true; startDrive(false); };
$('dpRoute').onclick = () => { $('drivePrompt').hidden = true; $('to').focus(); };
$('dpNo').onclick = () => { $('drivePrompt').hidden = true; };
{
  const q = new URLSearchParams(location.search);
  const shareText = [q.get('url'), q.get('text'), q.get('title')].filter(Boolean).join(' ');
  if (shareText) setTimeout(() => importGmaps(shareText), 600); // shared from the Google Maps app (Android)
  else if (q.has('drive') && q.get('drive') !== 'end' && opt.drivePrompt) $('drivePrompt').hidden = false;
  if (q.toString()) history.replaceState(null, '', location.pathname);
}

applyLayers(); drawMine(); loadData(); syncSheetY(); syncReports();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
window.__trtx = { map, onPosition, reportCop, syncNow: syncReports, set testLimit(v) { testLimit = v; }, openWarnings, startTrip() { trip = { t0: Date.now(), segs: [], cur: null, prev: null, fire: false, fireOffAt: 0, reports: [], speedingAt: 0, stopAt: null, stopFromSpeeding: false, stopDropped: false }; logTrip(); }, skip(ms) { clockSkew += ms; }, importGmaps, get mine() { return mine; }, set last(v) { last = v; }, get route() { return route; }, get zones() { return zones; } }; // for testing

// ---------- browse mode: with no route and not driving, the sheet disappears and the whole map is free to pan ----------
{
  const result = $('result'), body = document.body;
  const update = () => { body.classList.toggle('browse', result.hidden && !body.classList.contains('driving')); syncSheetY(); showNow(); }; // the time pill follows the mode right away, not at its next minute tick
  new MutationObserver(update).observe(result, { attributes: true, attributeFilter: ['hidden'] });
  new MutationObserver(update).observe(body, { attributes: true, attributeFilter: ['class'] });
  $('dirFab').onclick = () => { if ($('to').value.trim()) $('routeForm').requestSubmit(); else $('to').focus(); };
  const badge = $('dataBadge'), chip = $('dataChip');
  new MutationObserver(() => { chip.textContent = badge.textContent; chip.hidden = !badge.textContent || !body.classList.contains('browse'); }).observe(badge, { childList: true, characterData: true, subtree: true });
  update();
}

// ---------- search box: picking a suggestion plans the trip from where you are ----------
$('to').addEventListener('input', () => { // a value that exactly matches a suggestion was picked from the list
  const v = $('to').value.trim(); if (v && PLACES[v] && document.body.classList.contains('browse')) { $('to').blur(); $('routeForm').requestSubmit(); }
});

// ---------- free drive starts by itself: once the phone is moving at driving speed, the speed and Cop here appear ----------
let idleWatch = null, moving = 0, needStop = false;
function startIdleWatch() {
  if (idleWatch != null || !navigator.geolocation || !opt.gps) return;
  idleWatch = navigator.geolocation.watchPosition(p => {
    if (document.body.classList.contains('driving')) { moving = 0; return; }
    const v = p.coords.speed;
    if (v != null && v < 1) needStop = false; // came to a stop after the last drive, so a new one may start
    if (needStop || v == null) return;
    moving = v >= 3.5 ? moving + 1 : 0; // about 8 mph, three fixes in a row
    if (moving >= 3) { moving = 0; startDrive(false); }
  }, () => {}, { enableHighAccuracy: true, maximumAge: 3000 });
}
window.addEventListener('trtx-drive-ended', () => { needStop = true; });
if (opt.onboarded) startIdleWatch(); else window.addEventListener('trtx-onboarded', startIdleWatch, { once: true });
