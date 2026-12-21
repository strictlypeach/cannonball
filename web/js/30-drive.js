'use strict';
/* Cannonball, part 4 of 10: Speed limits from OpenStreetMap and drive mode.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
// ---------- OpenStreetMap: speed limits, highway names, exits ----------
const toMph = v => { const m = String(v).match(/(\d+)\s*(mph)?/); if (!m) return null; return m[2] ? +m[1] : Math.round(+m[1] / 1.609); };
const fmtRef = r => r ? r.split(';')[0].trim().replace(/^(IH|I)\s*-?\s*/i, 'I-').replace(/^(US|SH|TX|FM|RM|SL|SPUR|BU|BUS)\s+/i, (m, a) => a.toUpperCase() + '-') : '';
const OVERPASS_HOSTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']; // main + backup
let OVERPASS = OVERPASS_HOSTS[0];
async function overpass(q, retry = 1) {
  try { return await overpassOnce(q); } catch (e) { if (retry > 0) { OVERPASS = OVERPASS_HOSTS[(OVERPASS_HOSTS.indexOf(OVERPASS) + 1) % OVERPASS_HOSTS.length]; return overpass(q, retry - 1); } throw e; }
}
async function overpassOnce(q) {
  const r = await fetch(OVERPASS, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  if (!r.ok) throw new Error('overpass ' + r.status);
  return (await r.json()).elements || [];
}
function wayGrid(els) {
  const g = new Grid([]);
  for (const w of els) if (w.type !== 'node' && w.geometry) {
    const info = { mph: toMph(w.tags?.maxspeed), ref: fmtRef(w.tags?.ref), name: w.tags?.name };
    for (const n of w.geometry) g.add({ lat: n.lat, lng: n.lon, w: info });
  }
  return g;
}
function nearestWay(g, p, r = 60) {
  let best = null, bd = Infinity;
  for (const it of g.near(p[0], p[1], r)) { const d = dist(p, [it.lat, it.lng]); if (d < bd) { bd = d; best = it.w; } }
  return best;
}
async function fetchRoadInfo() {
  dropLayer.clearLayers(); route.drops = []; route.road = [];
  $('osmNote').textContent = 'Looking up speed limits and exits along the route…';
  const myRoute = route;
  try {
    const pts = resample(route.coords, 1000).filter((_, i, a) => i % Math.ceil(a.length / 400) === 0);
    const line = pts.map(s => `${s.p[0].toFixed(5)},${s.p[1].toFixed(5)}`).join(',');
    const hw = 'way[highway~"^(motorway|trunk|primary|secondary|motorway_link|trunk_link)$"]';
    const els = await overpass(`[out:json][timeout:40];(${hw}[maxspeed](around:40,${line});${hw}[ref](around:40,${line}););out tags geom;node[highway=motorway_junction](around:400,${line});out;`);
    if (route !== myRoute) return;
    const g = wayGrid(els);
    const exits = els.filter(e => e.type === 'node' && (e.tags?.ref || e.tags?.name)).map(e => ({ p: [e.lat, e.lon], ref: e.tags.ref, name: e.tags.exit_to || e.tags.name }));
    // per-200 m road profile: limit + highway name
    let prev = null, drops = [], lastRef = '';
    for (const s of resample(route.coords, 200)) {
      const w = nearestWay(g, s.p);
      const mph = w?.mph ?? prev?.mph ?? null, ref = w?.ref || lastRef;
      if (ref) lastRef = ref;
      route.road.push({ d: s.d, p: s.p, mph, ref });
      if (prev?.mph && mph && mph <= prev.mph - 10) drops.push({ p: s.p, d: s.d, from: prev.mph, to: mph });
      prev = { mph };
    }
    drops = drops.filter((x, i, a) => !a.slice(0, i).some(y => Math.abs(y.d - x.d) < 1000));
    route.drops = drops;
    drawDrops();
    for (const x of [])
      L.circleMarker(x.p, { radius: 7, color: '#fff', weight: 2, fillColor: '#5856d6', fillOpacity: 0.95 })
        .bindPopup(`<b>Speed limit drops ${x.from} → ${x.to} mph</b><br>Officers often sit just past drops like this.`).addTo(dropLayer);
    // name each zone on the route: highway + nearest exit, else highway + town
    for (const rz of route.zones) {
      const at = route.road.reduce((a, b) => Math.abs(b.d - rz.d) < Math.abs(a.d - rz.d) ? b : a, route.road[0]);
      const zp = [rz.z.lat, rz.z.lng];
      let ex = null, ed = 6000;
      for (const e of exits) { const d = dist(zp, e.p); if (d < ed) { ed = d; ex = e; } }
      const road = at?.ref;
      const exit = ex ? (ex.ref ? `Exit ${ex.ref}` : `near ${ex.name}`) + (ex.ref && ex.name ? ` (${ex.name.split(';')[0]})` : '') : '';
      if (road || exit) rz.label = [road, exit || rz.z.name].filter(Boolean).join(' · ');
    }
    renderResult();
    $('osmNote').textContent = drops.length ? `${drops.length} speed-limit drop${drops.length === 1 ? '' : 's'} on this route (purple dots). Officers often sit just past them.` : 'No big speed-limit drops found on this route.';
  } catch (e) {
    console.warn(e);
    if (route === myRoute) $('osmNote').textContent = 'Speed-limit lookup unavailable right now.';
  }
}

function drawDrops() {
  dropLayer.clearLayers();
  for (const x of route?.drops || [])
    L.circleMarker(x.p, { radius: 7, color: '#fff', weight: 2, fillColor: '#5856d6', fillOpacity: 0.95 })
      .bindPopup(`<b>Speed limit drops ${x.from} → ${x.to} mph</b><br>Officers often sit just past drops like this.`).addTo(dropLayer);
}
// speed limit where you are: from the route profile, or a quick lookup in free drive
let limitCache = { p: null, t: 0, mph: null, busy: false };
function limitAt(here) {
  if (route?.road?.length) {
    let best = null, bd = 120;
    for (const r of route.road) { const d = dist(here, r.p); if (d < bd) { bd = d; best = r; } }
    if (best) return best.mph;
  }
  if (!limitCache.busy && (!limitCache.p || dist(limitCache.p, here) > 400 || Date.now() - limitCache.t > 60000)) {
    limitCache.busy = true;
    const q = `[out:json][timeout:15];way[highway][maxspeed](around:60,${here[0].toFixed(5)},${here[1].toFixed(5)});out tags geom;`;
    overpass(q).then(els => { const w = nearestWay(wayGrid(els), here, 80); limitCache = { p: here, t: Date.now(), mph: w?.mph ?? null, busy: false }; })
      .catch(() => { limitCache = { ...limitCache, p: here, t: Date.now(), busy: false }; });
  }
  return limitCache.mph;
}

// ---------- drive mode ----------
let watchId = null, simTimer = null, wakeLock = null, muted = false, last = null;
const alerted = new Map(); // key -> time of last alert
const inside = new Set();

const VOICE_PAUSED = true; // spoken alerts are paused for now (too chatty); banner, vibration and notifications still work. Set false to bring them back.
function speak(text, urgent) {
  if (navigator.vibrate) navigator.vibrate(urgent ? [300, 120, 300] : 200);
  notify(text);
  if (VOICE_PAUSED || !opt.voice || muted || !('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/ · /g, ', ').replace(/\bmi\b/g, 'miles').replace(/\bft\b/g, 'feet'));
  u.rate = 1.02; u.lang = 'en-US';
  speechSynthesis.speak(u);
}
async function notify(text) {
  if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration();
  reg ? reg.showNotification('Cannonball', { body: text, tag: 'zone', renotify: true, icon: 'icon.svg' }) : new Notification('Cannonball', { body: text });
}
function cooled(key, ms = 10 * 60 * 1000) {
  const t = alerted.get(key);
  if (t && Date.now() - t < ms) return false;
  alerted.set(key, Date.now()); return true;
}

let heading = 0;
// speed color: green at/near the limit -> yellow -> orange -> red -> dark red -> smoking -> on fire
const RAMP = [[0, [34, 197, 94]], [0.06, [234, 179, 8]], [0.11, [249, 115, 22]], [0.16, [239, 68, 68]], [0.21, [127, 29, 29]]];
function paintSpeed(mph, limit) {
  const box = $('speedBox'), num = $('hudSpeed');
  if (!limit || mph == null) { box.className = 'speed'; num.style.color = ''; return; }
  const x = Math.max(0, mph - limit - 2) / limit; // up to 2 mph over still counts as green
  let c = RAMP[RAMP.length - 1][1];
  for (let i = 1; i < RAMP.length; i++) if (x <= RAMP[i][0]) {
    const [a, ca] = RAMP[i - 1], [b, cb] = RAMP[i], f = (x - a) / (b - a);
    c = ca.map((v, k) => Math.round(v + (cb[k] - v) * f)); break;
  }
  num.style.color = `rgb(${c})`;
  const over = (mph - limit) / limit;
  box.className = 'speed' + (opt.fx !== 'enhanced' ? '' : over >= 0.25 ? ' fire' : over >= 0.2 ? ' smoke' : '');
}
function onPosition(lat, lng, mps, src, gpsHeading) {
  const here = [lat, lng];
  if (mps == null && last) { const dt = (Date.now() - last.t) / 1000; if (dt > 0) mps = dist(last.p, here) / dt; }
  const approaching = z => !last || dist(here, [z.lat, z.lng]) < dist(last.p, [z.lat, z.lng]) - 1;
  const mph = mps != null ? Math.round(mps * 2.237) : null;
  // heading-up map: turn with direction of travel
  if (gpsHeading != null && !isNaN(gpsHeading) && mph > 3) heading = gpsHeading;
  else if (last && dist(last.p, here) > 15) heading = bearing(last.p, here);
  map.setBearing?.(opt.motion === 'reduced' ? 0 : -heading);
  if (!meMarker) meMarker = L.marker(here, { icon: L.divIcon({ className: '', html: '<div class="me-arrow"><svg viewBox="0 0 24 24"><path d="M12 2 4.5 20.3l.7.7L12 18l6.8 3 .7-.7Z"/></svg></div>', iconSize: [34, 34] }), zIndexOffset: 1000 }).addTo(map);
  meMarker.setLatLng(here);
  map.setView(here, map.getZoom(), { animate: src !== 'sim' && opt.motion !== 'reduced' });
  fadeMiles(here); heatAround(here);

  // speed, limit, fire
  const limit = testLimit ?? limitAt(here);
  trackTrip(here, mps, mph, limit);
  const sp = $('hudSpeed');
  sp.textContent = mph ?? '--';
  paintSpeed(mph, limit);
  $('limitSign').hidden = !limit; // the sign's space stays reserved, so the speed never shifts
  if (limit) $('limitNum').textContent = limit;
  // Cop here stays regular size at the limit and grows smoothly the further over it you are (full size at 25% over)
  document.documentElement.style.setProperty('--cop', Math.round(76 + (limit && mph > limit ? Math.min(1, (mph - limit) / (limit * 0.25)) * 54 : 0)) + 'px');

  // warn ~30 s ahead at your speed (never less than the setting)
  const warn = Math.max(opt.dist, (mps || 0) * 30);
  let state = 'clear', head = 'All clear', sub = 'No cop spots nearby', nextD = Infinity;
  const look = warn + 1000;
  const cand = [...zoneGrid.near(lat, lng, look)];
  // Move Over: someone reported a car pulled over in the last 45 min -> an officer is almost surely on the shoulder
  let moveOver = null;
  for (const m of allReports()) {
    if (!isLive(m)) continue;
    const d = dist(here, [m.lat, m.lng]), z = { lat: m.lat, lng: m.lng };
    if (d > Math.max(1600, warn) || !approaching(z)) continue;
    if (!moveOver || d < moveOver.d) moveOver = { d, m };
    if (cooled('mo' + m.t + m.lat, 15 * 60e3)) speak(m.type === 'crash' ? `Crash reported ahead in ${fmtMi(d)}. Slow down and move over.` : `Stopped vehicle ahead in ${fmtMi(d)}. Officer on the shoulder${m.confirmations ? ', confirmed' : ''}. Move over or slow down.`, true);
  }
  if (opt.mine) for (const m of allReports()) if (m.type !== 'roadside' && m.type !== 'crash' && alertable(m) && dist(here, [m.lat, m.lng]) < look)
    cand.push({ id: 'rep' + m.t + m.lat, lat: m.lat, lng: m.lng, r: 400, n: 0, mine: true, level: 1, name: m.type === 'stop' ? 'someone was pulled over here' : 'cop seen here recently' });
  const rzOf = z => route?.zones?.find(r => r.z === z);
  for (const z of cand) {
    const d = dist(here, [z.lat, z.lng]) - z.r;
    const rz = rzOf(z), name = z.mine ? z.name : rz ? zoneLabel(rz) : z.name;
    if (d <= 0) {
      state = 'in'; head = 'Cop zone · now'; sub = name;
      if (!inside.has(z.id)) { inside.add(z.id); if (cooled('in' + z.id)) speak(`Entering cop zone, ${name}. Watch your speed.`, true); }
    } else {
      if (inside.has(z.id) && d > 150) inside.delete(z.id);
      if (d <= warn && approaching(z)) {
        if (state !== 'in' && d < nextD) { nextD = d; state = 'near'; head = `Cop zone in ${fmtMi(d)}`; sub = name; }
        if (cooled('near' + z.id)) speak(`Cop zone ahead in ${fmtMi(d)}, ${name}.`);
      }
    }
  }
  if (moveOver && state !== 'in') { state = 'in'; head = `${moveOver.m.type === 'crash' ? 'Crash ahead' : 'Move over'} · ${fmtMi(moveOver.d)}`; sub = `${moveOver.m.type === 'crash' ? 'Crash' : 'Stopped vehicle'} reported ${ago(moveOver.m.t)}${moveOver.m.confirmations ? ' · ✓ confirmed' : ''}`; }
  if (opt.osm && route?.drops) for (const x of route.drops) {
    const d = dist(here, x.p);
    if (d < Math.max(500, (mps || 0) * 15) && (!last || d < dist(last.p, x.p))) {
      if (cooled('drop' + x.d, 30 * 60 * 1000)) speak(`Speed limit drops to ${x.to} ahead.`);
      if (state === 'clear') { state = 'near'; head = `Limit drops to ${x.to} in ${fmtMi(d)}`; sub = `from ${x.from} mph`; }
    }
  }
  if (state === 'clear' && route?.zones?.length) {
    let best = Infinity, brz = null;
    for (const rz of route.zones) { const d = dist(here, [rz.z.lat, rz.z.lng]) - rz.z.r; if (d > 0 && d < best && approaching(rz.z)) { best = d; brz = rz; } }
    if (brz) sub = `Next cop spot in ${fmtMi(best)} · ${zoneLabel(brz)}`;
  }
  $('hudBanner').className = state; $('hudState').textContent = head; $('hudNext').textContent = sub;
  last = { p: here, t: Date.now() };
}

async function startDrive(sim) {
  if (!opt.gps && !sim) return toast('Location is off. Turn it on in Settings.');
  document.body.classList.add('driving'); $('hud').hidden = false; if (route) drawRoute(); mileZoom(); heatLook(); styleZones(); // cop areas stand out while driving
  document.documentElement.style.setProperty('--attrY', '0px'); document.documentElement.style.setProperty('--toastY', '200px');
  alerted.clear(); inside.clear(); last = null; trip = { t0: Date.now(), segs: [], cur: null, prev: null, fire: false, fireOffAt: 0, reports: [], speedingAt: 0, stopAt: null, stopFromSpeeding: false, stopDropped: false }; logTrip();
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {}
  if (opt.notify && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
  // unlock speech on iOS: must start from a tap
  if (!VOICE_PAUSED && opt.voice && 'speechSynthesis' in window) speechSynthesis.speak(new SpeechSynthesisUtterance(sim ? 'Simulation started' : 'Trap radar on'));
  if (opt.mic) startListening(true);
  map.setZoom(14);
  if (sim) {
    if (!route) return toast('Check a route first');
    const simSpeeds = [64, 72, 81, 95, 70]; const pts = resample(route.coords, 150); let i = 0; // 150 m per tick at 250 ms = fast-forward (~20x)
    simTimer = setInterval(() => {
      if (i >= pts.length) return endDrive();
      const v = simSpeeds[Math.floor(i / 40) % simSpeeds.length]; // vary speed so the speed colors show
      onPosition(pts[i].p[0], pts[i].p[1], v / 2.237, 'sim'); i++;
    }, 250);
  } else {
    if (!navigator.geolocation) return toast('No GPS on this device');
    watchId = navigator.geolocation.watchPosition(
      p => onPosition(p.coords.latitude, p.coords.longitude, p.coords.speed, 'gps', p.coords.heading),
      e => toast('GPS: ' + e.message), { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  }
}
function endDrive() {
  window.dispatchEvent(new Event('trtx-drive-ended'));
  document.body.classList.remove('driving'); $('hud').hidden = true; if (route) drawRoute(); heatLook(); styleZones();
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  clearInterval(simTimer); watchId = simTimer = null;
  wakeLock?.release().catch(() => {}); wakeLock = null;
  speechSynthesis?.cancel();
  meMarker?.remove(); meMarker = null; $('locateBtn').classList.remove('on');
  map.setBearing?.(0); heading = 0; stopListening(); mileZoom(); heatAt = null; route ? heatCorridor() : heatAll();
  for (const m of mileMarks) { const el = m.mk.getElement(); if (el) el.style.opacity = ''; }
  setTimeout(() => { map.invalidateSize(); syncSheetY(); }, 50);
  if (route) map.fitBounds(L.latLngBounds(route.coords), fitPad());
  finishTrip();
  if (scoutUnlocked() && !store.get('scoutSeen', false)) { store.set('scoutSeen', true); setTimeout(() => toast('Badges unlocked'), 800); }
}
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden && $('hud').hidden === false && !wakeLock) { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch {} }
});
