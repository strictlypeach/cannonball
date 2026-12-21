'use strict';
/* Cannonball, part 3 of 10: Geocoding, routing and mile markers.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
// ---------- geocoding ----------
const pickedPlaces = new Map(); // suggestions the user tapped keep their exact coordinates
async function geocode(q) {
  q = q.trim();
  if (pickedPlaces.has(q)) return pickedPlaces.get(q);
  const ll = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
  if (ll) return { p: [+ll[1], +ll[2]], label: q };
  if (q.toLowerCase() === 'my location') return { p: await myLocation(), label: 'My location' };
  const key = Object.keys(PLACES).find(k => k.toLowerCase() === q.toLowerCase().replace(/,?\s*(tx|texas)$/, ''));
  if (key) return { p: PLACES[key], label: key };
  const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=us&viewbox=-106.7,36.6,-93.5,25.8&q=' + encodeURIComponent(q);
  const r = await fetch(url, { headers: { 'Accept-Language': 'en' } });
  const j = await r.json();
  if (!j[0]) throw new Error(`Couldn't find "${q}"`);
  return { p: [+j[0].lat, +j[0].lon], label: j[0].display_name.split(',').slice(0, 2).join(',') };
}
function myLocation() {
  return new Promise((ok, no) => navigator.geolocation
    ? navigator.geolocation.getCurrentPosition(p => ok([p.coords.latitude, p.coords.longitude]), () => no(new Error('Location permission denied')), { enableHighAccuracy: true, timeout: 15000 })
    : no(new Error('No GPS on this device')));
}

function fitPad() {
  const wide = innerWidth >= 900;
  return { paddingTopLeft: [wide ? 420 : 30, wide ? 40 : 150], paddingBottomRight: [wide ? 40 : 30, wide ? 40 : Math.round(innerHeight * 0.52) + 20] };
}
// ---------- routing: up to 4 options, including the one with the fewest cop spots ----------
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
async function osrm(points, alts) {
  const url = OSRM + points.map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(';') + `?overview=full&geometries=geojson&steps=true${alts ? '&alternatives=3' : ''}`;
  const j = await (await fetch(url)).json();
  if (j.code !== 'Ok') throw new Error(j.message || j.code);
  return j.routes.map(r => ({ coords: r.geometry.coordinates.map(c => [c[1], c[0]]), secs: r.duration, real: true, via: viaName(r), toll: r.legs.some(l => l.steps.some(st => st.intersections?.some(i => i.classes?.includes('toll')))) ? true : undefined }));
}
function viaName(r) { // "I-35 N and US-290": the two roads that carry most of the distance
  const d = new Map();
  for (const l of r.legs) for (const st of l.steps) { const n = (st.ref || st.name || '').split(';')[0].trim(); if (n) d.set(n, (d.get(n) || 0) + st.distance); }
  const top = [...d].sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]);
  return top.length ? top.join(' and ') : '';
}
// Toll check: asks OpenStreetMap which toll roads the route touches. Best effort; if it can't answer, no toll chip is shown.
async function tollCheck(r) {
  if (r.toll !== undefined && r.toll !== null || r.tollTried) return; r.tollTried = true;
  const pts = resample(r.coords, 2500).slice(0, 80).map(s => `${s.p[0].toFixed(4)},${s.p[1].toFixed(4)}`).join(',');
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 9000);
  try {
    const j = await (await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: 'data=' + encodeURIComponent(`[out:json][timeout:20];way(around:30,${pts})["toll"="yes"]["highway"];out tags 8;`), signal: ctl.signal })).json();
    r.toll = j.elements.length > 0; r.tollName = j.elements.map(e => e.tags.ref || e.tags.name).find(Boolean) || '';
  } catch { r.toll = null; } finally { clearTimeout(t); }
}
function offsetPt(p, brg, m) { // point m meters from p on bearing brg
  const d = m / R, b = rad(brg), la = rad(p[0]), lo = rad(p[1]);
  const la2 = Math.asin(Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(b));
  const lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(la2));
  return [la2 * 180 / Math.PI, lo2 * 180 / Math.PI];
}
function similar(a, b) { // share > 85% of their path
  const g = new Grid(b.samples.map(s => ({ lat: s.p[0], lng: s.p[1] })));
  const pts = a.samples.filter((_, i) => i % 4 === 0);
  return pts.filter(s => g.near(s.p[0], s.p[1], 300).length).length / pts.length > 0.85;
}
async function getOptions(points) {
  let opts;
  try { opts = await osrm(points, points.length === 2); }
  catch (e) {
    console.warn('routing failed, using straight line', e);
    toast('Routing service unreachable, showing a straight line');
    const r = { coords: points, secs: null, real: false }; analyze(r); return [r];
  }
  opts.forEach(analyze);
  const base = opts[0];
  if (points.length === 2 && base.zones.length) {
    // try detours around the two hottest spots of the fastest route, on both sides
    const tries = [];
    for (const rz of [...base.zones].sort((a, b) => b.z.n - a.z.n).slice(0, 2)) {
      const i = base.samples.findIndex(s => s.d >= rz.d);
      const a = base.samples[Math.max(0, i - 8)].p, b = base.samples[Math.min(base.samples.length - 1, i + 8)].p;
      for (const side of [90, -90]) tries.push(offsetPt([rz.z.lat, rz.z.lng], bearing(a, b) + side, 9000));
    }
    const extra = await Promise.allSettled(tries.map(v => osrm([points[0], v, points[1]], false)));
    for (const x of extra) if (x.status === 'fulfilled') {
      const r = x.value[0]; analyze(r);
      if (r.secs < base.secs * 1.4) opts.push(r);
    }
  }
  const out = [];
  for (const r of opts.sort((a, b) => a.secs - b.secs)) if (!out.some(o => similar(o, r))) out.push(r);
  const calm = out.reduce((a, b) => b.cop < a.cop ? b : a);
  const keep = out.slice(0, 4);
  if (!keep.includes(calm)) keep[3] = calm;
  tagOptions(keep);
  return keep;
}
// Minutes-equivalent cost of a route: its time, plus a penalty per cop spot (hot ones count triple). Lowest cost is the "Best balance".
const balanceScore = o => (o.secs || 0) / 60 + 3 * o.zones.filter(({ z }) => z.level > HOT).length + o.zones.filter(({ z }) => z.level <= HOT).length;
function tagOptions(list) {
  list.forEach(o => { delete o.tag; });
  const fast = list.reduce((a, b) => (b.secs || 9e9) < (a.secs || 9e9) ? b : a), calm = list.reduce((a, b) => b.cop < a.cop ? b : a);
  const ok = list.filter(o => !(opt.avoidToll && o.toll)), best = (ok.length ? ok : list).reduce((a, b) => balanceScore(b) < balanceScore(a) ? b : a);
  fast.tag = 'Fastest';
  if (calm !== fast) calm.tag = 'Fewest cops';
  if (best !== fast && best !== calm) best.tag = 'Best balance';
  else if (best === calm && calm !== fast) calm.tag = 'Best balance · fewest cops';
  list.rec = best;
}

async function planRoute(ev) {
  ev?.preventDefault();
  const btn = $('routeBtn');
  btn.disabled = true; btn.classList.add('busy');
  try {
    if (!$('from').value.trim()) $('from').value = 'My location'; // the start is wherever you are, unless you typed one
    const stops = await Promise.all([$('from').value, ...viaStops, $('to').value].map(geocode));
    const A = stops[0], B = stops[stops.length - 1];
    const options = await getOptions(stops.map(s => s.p));
    const rec = options.rec; for (const o of options) Object.assign(o, { A, B, options }); options.rec = rec;
    saveRecent?.(A); saveRecent?.(B);
    selectRoute(options.rec || options[0], true);
    options.forEach(o => tollCheck(o).then(() => { if (route?.options === options) { tagOptions(options); renderResult(); } }));
  } catch (e) { toast(e.message); } finally { btn.disabled = false; btn.classList.remove('busy'); }
}
function selectRoute(r, fit) {
  route = r; heatAt = null;
  renderResult(); drawRoute(); heatCorridor();
  if (fit) map.fitBounds(L.latLngBounds(route.options.flatMap(o => o.coords)), fitPad());
  if (!route.road) fetchRoadInfo(); // async: speed limits, highway names, exits
  else drawDrops();
}

function analyze(r) {
  const samples = resample(r.coords, 250);
  r.samples = samples;
  r.len = samples[samples.length - 1].d;
  // zones the route passes through (closest approach < zone radius + 150 m)
  const best = new Map();
  for (const s of samples) for (const z of zoneGrid.near(s.p[0], s.p[1], 1100)) {
    const d = dist(s.p, [z.lat, z.lng]);
    if (d <= z.r + 150 && (!best.has(z.id) || d < best.get(z.id).off)) best.set(z.id, { z, d: s.d, off: d });
  }
  r.zones = [...best.values()].sort((a, b) => a.d - b.d);
  // risk strip: 40 equal chunks, heat of stop cells within 400 m
  const N = 40, chunk = new Array(N).fill(0);
  for (const s of samples) {
    const i = Math.min(N - 1, Math.floor(s.d / r.len * N));
    for (const c of cellGrid.near(s.p[0], s.p[1], 400)) chunk[i] += c.n * timeFactor(c.bins);
  }
  const per = r.len / N / 250;
  r.chunks = chunk.map(v => v / Math.max(1, per));
  r.cop = r.zones.reduce((a, { z }) => a + z.n * timeFactor(z.bins), 0);
  r.perMile = r.cop / Math.max(1, r.len / M_PER_MI);
  r.corr = null;
}
function scoreRoute() { (route.options || [route]).forEach(analyze); renderResult(); drawRoute(); heatCorridor(); }

function chunkColor(v) {
  const l = v / maxStops;
  return l > 0.35 ? COLORS.rose : l > 0.15 ? COLORS.peach : l > 0.04 ? COLORS.butter : COLORS.mint;
}
function drawRoute() {
  routeLayer.clearLayers();
  for (const o of route.options || []) if (o !== route) {
    L.polyline(o.coords, { color: '#ffffff', weight: 9, opacity: 0.9 }).addTo(routeLayer);
    L.polyline(o.coords, { color: '#8fa3bf', weight: 6, opacity: 1 }).on('click', () => selectRoute(o)).addTo(routeLayer);
  }
  const s = route.samples, N = route.chunks.length;
  // road-style line: dark casing, white edge, then risk-colored segments (like traffic colors)
  L.polyline(route.coords, { color: '#1b3d7a', weight: 13, opacity: 0.25, lineJoin: 'round' }).addTo(routeLayer);
  L.polyline(route.coords, { color: '#ffffff', weight: 10, opacity: 1, lineJoin: 'round' }).addTo(routeLayer);
  if (document.body.classList.contains('driving')) { // driving: the road stays blue, only the cop zones on it are coloured
    L.polyline(route.coords, { color: COLORS.lav, weight: 6.5, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
    for (const { z } of route.zones) {
      const seg = s.filter(x => dist(x.p, [z.lat, z.lng]) <= z.r).map(x => x.p);
      if (seg.length > 1) L.polyline(seg, { color: levelColor(Math.max(0.35, z.level)), weight: 7.5, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
    }
  } else for (let i = 0; i < N; i++) {
    const seg = s.filter(x => x.d >= route.len * i / N && x.d <= route.len * (i + 1) / N + 250).map(x => x.p);
    const c = route.chunks[i] / maxStops > 0.04 ? chunkColor(route.chunks[i]) : COLORS.lav; // quiet stretches stay blue
    if (seg.length > 1) L.polyline(seg, { color: c, weight: 6.5, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(routeLayer);
  }
  pinA?.remove(); pinB?.remove();
  pinA = L.marker(route.A.p, { icon: L.divIcon({ className: '', html: '<div class="startDot"></div>', iconSize: [18, 18] }) }).addTo(routeLayer);
  pinB = pin(...route.B.p, '', COLORS.rose).addTo(routeLayer);
  drawMiles();
}

// ---------- mile markers along the route ----------
// Zoomed in: every mile, always visible. Zoomed out: faint, then hidden, except the three markers
// around each hot spot (1 before, at it, 1 after). While driving they fade in as you get closer.
function hotSpots() { // one marker per hot cluster (skip ones within 3 mi of a hotter neighbour)
  const hs = route.zones.filter(({ z }) => z.level > HOT).sort((a, b) => b.z.n - a.z.n), keep = [];
  for (const h of hs) if (!keep.some(k => Math.abs(k.d - h.d) < 3 * M_PER_MI)) keep.push(h);
  return keep.map(({ d }) => Math.round(d / M_PER_MI));
}
function drawMiles() {
  mileLayer.clearLayers(); mileMarks = [];
  const pts = resample(route.coords, M_PER_MI), hot = new Map();
  for (const m of hotSpots()) { hot.set(m, 'at'); for (const k of [m - 1, m + 1]) if (!hot.has(k)) hot.set(k, 'side'); }
  pts.forEach((s, i) => {
    if (i === 0 || i === pts.length - 1) return;
    const h = hot.get(i), cls = ['mm', i % 5 ? '' : 'm5', i % 10 ? '' : 'm10', h ? 'hot ' + h : ''].join(' ');
    const mk = L.marker(s.p, { interactive: false, keyboard: false, zIndexOffset: h === 'at' ? 600 : h ? 500 : 0,
      icon: L.divIcon({ className: '', iconSize: null, html: `<div class="${cls}">${i}</div>` }) }).addTo(mileLayer);
    mileMarks.push({ mk, p: s.p, hot: !!h });
  });
  mileZoom();
}
function mileZoom() {
  const z = map.getZoom(), el = map.getContainer();
  el.dataset.mz = document.body.classList.contains('driving') ? 'drive' : z >= 12 ? 'near' : z >= 10 ? 'mid' : 'far';
  declutter();
}
// labels never pile up: when two collide, the more important one stays (hot center > hot side > every 10 > every 5 > 1)
function declutter() {
  const rank = m => { const c = m.mk.getElement()?.firstChild?.className || ''; return c.includes('at') ? 5 : c.includes('hot') ? 4 : c.includes('m10') ? 3 : c.includes('m5') ? 2 : 1; };
  const shown = [], size = map.getContainer().dataset.mz === 'near' ? 30 : 46;
  for (const m of [...mileMarks].sort((a, b) => rank(b) - rank(a))) {
    const el = m.mk.getElement(); if (!el) continue;
    const pt = map.latLngToContainerPoint(m.p);
    const hit = shown.some(q => Math.abs(q.x - pt.x) < size && Math.abs(q.y - pt.y) < 24);
    el.classList.toggle('clash', hit);
    if (!hit && getComputedStyle(el.firstChild).opacity !== '0') shown.push(pt);
  }
}
map.on('zoomend', mileZoom);
function fadeMiles(here) { // drive mode: clear up close, faint far away
  for (const m of mileMarks) {
    const el = m.mk.getElement(); if (!el) continue;
    const d = dist(here, m.p) / M_PER_MI;
    el.style.opacity = d > 12 ? 0 : Math.max(m.hot ? 0.35 : 0.12, Math.min(1, 1.15 - d / 6)).toFixed(2);
  }
}

const HOT = 0.6; // top tier of zones = "hot"
const zoneLabel = rz => rz.label || rz.z.name;
function renderResult() {
  $('result').hidden = false; $('explore').hidden = true;
  if (!document.body.classList.contains('driving') && sheetState === 'peek') setSheet('half');
  const pm = route.perMile, n = route.zones.length, hot = route.zones.filter(({ z }) => z.level > HOT).length;
  $('gradePill').innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4Z"/></svg>'; $('gradePill').className = 'pill ' + (pm < 2 ? '' : pm < 6 ? 'g2' : pm < 14 ? 'g3' : 'g4');
  $('gradeText').textContent = hot ? `${hot} hot spot${hot === 1 ? '' : 's'} on this drive` : n ? `${n} cop spot${n === 1 ? '' : 's'}, none hot` : 'No cop spots on this drive';
  const mi = route.len / M_PER_MI, mins = route.secs ? Math.round(route.secs / 60) : null;
  const t = mins == null ? '' : mins < 60 ? ` · ${mins} min` : ` · ${Math.floor(mins / 60)} h ${mins % 60} min`;
  const yrs = dataYears();
  $('routeMeta').textContent = `${n} spot${n === 1 ? '' : 's'} total · ${mi.toFixed(0)} mi${t}`;
  $('routeMeta').title = `Spots come from past stops${yrs ? ' recorded ' + yrs : ''}, not live police positions.`;
  $('ageNote').textContent = `Based on past stops${yrs ? ' (' + yrs + ')' : ''}, not where police are now.`;
  // strip: risk colors + hot-spot pins + mile ticks
  const step = [1, 2, 5, 10, 20, 25, 50].find(x => mi / x <= 12) || 100;
  let ticks = '';
  for (let m = step; (mi - m) / mi > 0.12; m += step) ticks += `<span style="left:${(m / mi * 100).toFixed(2)}%">${m}</span>`;
  const pins = route.zones.filter(({ z }) => z.level > HOT).map(({ d }) => `<b style="left:${(d / route.len * 100).toFixed(2)}%"></b>`).join('');
  $('strip').innerHTML = route.chunks.map(v => `<i style="background:${chunkColor(v)}"></i>`).join('') + pins;
  $('stripTicks').innerHTML = '<span style="left:0">0</span>' + ticks + `<span style="left:100%">${mi.toFixed(0)} mi</span>`;
  $('stripA').textContent = route.A.label; $('stripB').textContent = route.B.label;
  const opts = route.options || [route];
  $('options').hidden = opts.length < 2;
  const fastest = opts.reduce((a, b) => (b.secs || 9e9) < (a.secs || 9e9) ? b : a), recO = opts.rec;
  const hhmm = secs => new Date(Date.now() + secs * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const reco = recO && recO !== fastest && fastest.secs ? (() => { const dz = fastest.zones.length - recO.zones.length, dm = Math.round((recO.secs - fastest.secs) / 60); return dz > 0 ? `Recommended: ${dz} fewer cop spot${dz === 1 ? '' : 's'} for ${dm < 1 ? 'about the same time' : '+' + dm + ' min'}.` : ''; })() : '';
  $('options').innerHTML = (reco ? `<p class="reco">${reco}</p>` : '') + opts.map((o, i) => {
    const m = o.secs ? Math.round(o.secs / 60) : null, tm = m == null ? '' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
    const dm = o !== fastest && o.secs && fastest.secs ? Math.round((o.secs - fastest.secs) / 60) : 0;
    const hotN = o.zones.filter(({ z }) => z.level > HOT).length, chips = [`${hotN} hot spot${hotN === 1 ? '' : 's'}`, `${(o.len / M_PER_MI).toFixed(0)} mi`, o.toll ? `<i class="toll">Toll${o.tollName ? ' ' + esc(o.tollName) : ''}</i>` : o.toll === false ? '<i class="free">No tolls</i>' : ''].filter(Boolean).join(' · ');
    return `<button class="opt${o === route ? ' on' : ''}" data-i="${i}"><b>${tm}${dm > 0 ? `<small class="dm"> +${dm} min</small>` : ''}</b>
      <span class="vn">${o.via ? 'via ' + esc(o.via) : ''}${o.secs ? ` · arrive ${hhmm(o.secs)}` : ''}</span><span>${chips}</span>${o.tag ? `<em class="${/cops|balance/i.test(o.tag) ? 'calm' : ''}">${o.tag}</em>` : ''}</button>`;
  }).join('') + `<label class="avoid"><input type="checkbox" id="avoidToll"${opt.avoidToll ? ' checked' : ''}> Avoid tolls</label>`;
  const top = [...route.zones].sort((a, b) => b.z.n * timeFactor(b.z.bins) - a.z.n * timeFactor(a.z.bins)).slice(0, 5);
  $('zoneList').innerHTML = top.length ? top.map((rz, k) => {
    const { z, d } = rz, tf = timeFactor(z.bins);
    return `<li data-id="${z.id}"><span class="dot" style="background:${levelColor(z.level)}">${k + 1}</span>
      <span><b>${esc(zoneLabel(rz))}</b><small>${z.n.toLocaleString()} stops · ${z.spd}% speeding${tf > 1.2 ? ' · busier now' : ''}</small></span>
      <span class="mi">mile ${(d / M_PER_MI).toFixed(0)}</span></li>`;
  }).join('') : '<li><span></span><span>No recorded cop spots on this route.</span></li>';
}
$('options').addEventListener('change', e => { if (e.target.id === 'avoidToll') { opt.avoidToll = e.target.checked; store.set('opt', opt); tagOptions(route.options); const ok = route.options.filter(o => !(opt.avoidToll && o.toll)); if (opt.avoidToll && route.toll && ok.length) selectRoute(route.options.rec); else renderResult(); } });
$('options').addEventListener('click', e => { const b = e.target.closest('.opt'); if (b) selectRoute(route.options[+b.dataset.i]); });
$('zoneList').addEventListener('click', e => {
  const li = e.target.closest('li[data-id]'); if (!li) return;
  const z = zones[+li.dataset.id];
  map.setView([z.lat, z.lng], 13);
  L.popup().setLatLng([z.lat, z.lng]).setContent(zonePopup(z)).openOn(map);
});
