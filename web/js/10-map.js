'use strict';
/* Cannonball, part 2 of 10: Map, hotspot data and heat layer.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
// ---------- map ----------
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const map = L.map('map', { zoomControl: false, zoomSnap: 0, zoomDelta: 0.5, wheelPxPerZoomLevel: 90, wheelDebounceTime: 10, maxZoom: 21, preferCanvas: true, rotate: true, bearing: 0, touchRotate: false, rotateControl: false, shiftKeyRotate: false }).setView([30.6, -97.6], 7);
const zoomCtl = L.control.zoom({ position: 'bottomright' }).addTo(map);
// bottom-right stack, top to bottom: scale bar (miles + km, like Google Maps), zoom level readout, then + / -
L.control.scale({ position: 'bottomright', maxWidth: 90, metric: true, imperial: true }).addTo(map);
new (L.Control.extend({ onAdd() { const d = L.DomUtil.create('div', 'leaflet-control'); d.id = 'zoomRead'; return d; } }))({ position: 'bottomright' }).addTo(map);
zoomCtl.getContainer().parentNode.appendChild(zoomCtl.getContainer());
// Base map: OpenFreeMap (free, no key), drawn by MapLibre underneath the Leaflet layers and kept in step
// with position, zoom and heading. It has buildings and roads sized by type. Plain OSM tiles if the phone can't draw it.
const ATTR = '<a href="https://openfreemap.org">OpenFreeMap</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';
let gl = null;
try {
  if (!window.maplibregl || !document.createElement('canvas').getContext('webgl2')) throw new Error('no webgl');
  const c0 = map.getCenter();
  gl = new maplibregl.Map({ container: 'basemap', style: `https://tiles.openfreemap.org/styles/${dark ? 'dark' : 'liberty'}`,
    interactive: false, attributionControl: false, center: [c0.lng, c0.lat], zoom: map.getZoom() - 1, fadeDuration: 0 });
  let syncQueued = false; // at most one base-map update per frame, so panning stays smooth
  const sync = () => { if (syncQueued) return; syncQueued = true; requestAnimationFrame(() => { syncQueued = false; const c = map.getCenter(); gl.jumpTo({ center: [c.lng, c.lat], zoom: map.getZoom() - 1, bearing: -(map.getBearing?.() || 0) }); }); };
  map.on('move zoom rotate viewreset resize', sync);
  map.on('zoomanim', e => gl.easeTo({ center: [e.center.lng, e.center.lat], zoom: e.zoom - 1, bearing: -(map.getBearing?.() || 0), duration: 250, easing: t => 1 - Math.pow(1 - t, 3) }));
  map.on('resize', () => gl.resize());
  map.attributionControl.addAttribution(ATTR); map.attributionControl.setPrefix(false);
  map.getContainer().classList.add('overGl');
} catch (e) {
  console.warn('vector map unavailable, using raster tiles', e);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 21, maxNativeZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
}
const heatFade = z => z <= 12 ? 1 : z <= 14 ? 1 - 0.65 * (z - 12) / 2 : Math.max(0.05, 0.35 - 0.25 * (z - 14) / 2); // one steady glow to zoom 12, then it recedes so the dots/strips lead
 // edge softness per zoom (5..14): crispest zoomed out, blurriest at 8, then tightening as you zoom in
let heatLive = { w: 3, l: 20, d0: 6500, boost: 1 }; // set by heatLook(); the layer reads it fresh on every draw
const heat = L.roadHeat([], {
  light: () => !dark,
  opacity: () => (opt.heatOp ?? 1) * heatFade(map.getZoom()), // the driver's intensity slider (filter menu)
  look() { // physical scale: stops per km², so the same crowding gets the same colour at every zoom
    const z = map.getZoom(), mpp = 156543 * Math.cos(map.getCenter().lat * Math.PI / 180) / Math.pow(2, z), w = heatLive.w, l = heatLive.l, rkm = Math.sqrt(w * l) * mpp / 1000;
    const d0 = heatLive.d0 * Math.pow(Math.max(rkm, 0.5) / 0.5, -0.7); // wide views average over more ground, so lean a little toward visibility
    return { w, l, k: heatLive.boost * 0.9 / (d0 * rkm * rkm), snap: z >= 5, soft: z <= 8 ? .2 : .35, gamma: z >= 11 ? 1 : z <= 8 ? 0.72 : 0.72 + 0.28 * (z - 8) / 3 }; // wide views lift quiet roads so every road reads as one unbroken line
  },
  roads: () => roadIndex(), snap: (roads, la, ln, maxM) => { const s = snapToRoad(roads, la, ln, maxM || Math.min(700, Math.max(260, 3 * 156543 * Math.cos(la * Math.PI / 180) / Math.pow(2, map.getZoom())))); if (!s) return null; const l = roads.lines[s.id], a = l.pts[s.seg], b = l.pts[s.seg + 1]; return { ll: s.ll, id: s.id, s: s.s, de: (b[1] - a[1]) * Math.cos(la * Math.PI / 180), dn: b[0] - a[0] }; } });
const mileLayer = L.layerGroup().addTo(map); let mileMarks = [];
const zoneLayer = L.layerGroup(), routeLayer = L.layerGroup().addTo(map), dropLayer = L.layerGroup(), mineLayer = L.layerGroup();
let pinA = null, pinB = null, meMarker = null;

function pin(lat, lng, label, color) {
  return L.marker([lat, lng], { icon: L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 26],
    html: `<div class="pin" style="background:${color}"><span>${label}</span></div>` }) });
}
function applyLayers() {
  for (const [on, layer] of [[opt.osm, dropLayer], [opt.mine, mineLayer]])
    on ? layer.addTo(map) : layer.remove();
  heatLook(); // heat and zone circles also depend on zoom
}

// ---------- data ----------
const hourBin = () => Math.floor(new Date().getHours() / 4);
function timeFactor(bins) {
  if (!opt.time || !bins) return 1;
  const s = bins.reduce((a, b) => a + b, 0);
  return s ? Math.max(0.3, Math.min(2.5, bins[hourBin()] / (s / 6))) : 1;
}
// "Right now" lift: how much busier this place is at today's weekday and 4-hour slot than its own average (1 = usual). Fine cells borrow their 1 km parent's pattern.
const nowSlot = () => new Date().getDay() * 8 + hourBin();
function liftOf(c) {
  const sl = nowSlot(); if (c._ls === sl) return c._l;
  let l = 1;
  if (c.bins && c.dow) { const t = c.dow.reduce((a, b) => a + b, 0) || 1; l = timeFactor(c.bins) * Math.max(0.4, Math.min(2.5, c.dow[new Date().getDay()] / (t / 7))); }
  c._ls = sl; return c._l = Math.max(0.35, Math.min(3, l));
}
let coarseMap = null, coarseN = -1;
function coarseAt(lat, lng) { // the 1 km cell a street-level cell sits in: one table lookup instead of a search
  if (!coarseMap || coarseN !== cells.length) { coarseMap = new Map(cells.map(c => [Math.round(c.lat * 100) + ':' + Math.round(c.lng * 100), c])); coarseN = cells.length; }
  return coarseMap.get(Math.round(lat * 100) + ':' + Math.round(lng * 100)) || coarseMap.get(Math.round(lat * 100 - 0.5) + ':' + Math.round(lng * 100 - 0.5)) || null;
}
function nowLift(c) {
  if (!opt.time) return 1;
  if (!c.fine) return liftOf(c);
  if (c._p === undefined) c._p = coarseAt(c.lat, c.lng);
  return c._p ? liftOf(c._p) : 1;
}
const lw = c => Math.pow(nowLift(c), 1); // heat weight: busy-now places glow more, quiet-now places less
const PEAK = 1.5; // lift at which a spot counts as a peak window right now
function nearestPlace(lat, lng) {
  let best = null, bd = Infinity;
  for (const [name, p] of Object.entries(PLACES)) { const d = dist([lat, lng], p); if (d < bd) { bd = d; best = name; } }
  if (bd < 3000) return `in ${best}`;
  return `${fmtMi(bd)} ${compass(bearing(PLACES[best], [lat, lng]))} of ${best}`;
}

// Category filter (bottom-right menu): all stops, or just one kind. Houston/San Antonio style records only count what was cited.
const CATS = { all: 'All stops', speed: 'Speeding', equip: 'Equipment (lights, tires, tint)', paper: 'Paperwork (license, plates, insurance)', moving: 'Other moving (signals, lanes, belts)' };
const catIdx = { speed: 0, equip: 1, paper: 2, moving: 3 };
let catFilter = 'all', maxBy = {};
const cnt = c => catFilter === 'all' ? c.n : (c.cat ? c.cat[catIdx[catFilter]] : 0);
function setData(json, label) {
  meta = json.meta || {};
  cells = json.cells.map(c => ({ lat: c[0], lng: c[1], n: c[2], spd: c[3], bins: c[4], dow: c[5], cit: c[6] >= 0 ? c[6] : null, cat: c[7] }));
  const ns = cells.map(c => c.n).sort((a, b) => a - b);
  maxStops = Math.max(1, ns[Math.floor(ns.length * 0.99)] || 1); // 99th percentile, so a few huge city cells don't wash out every other road
  maxBy = { all: maxStops };
  for (const k in catIdx) { const v = cells.map(c => c.cat?.[catIdx[k]] || 0).filter(x => x > 0).sort((a, b) => a - b); maxBy[k] = Math.max(1, v[Math.floor(v.length * 0.99)] || 1); }
  cellGrid = new Grid(cells);
  buildZones();
  route ? heatCorridor() : heatAll();
  const b = $('dataBadge');
  const yrs = dataYears();
  b.textContent = meta.sample ? 'Demo data' : (label || 'Real data') + (yrs ? ` · stops ${yrs}` : '');
  b.classList.toggle('real', !meta.sample);
  b.title = `${meta.source || ''} · ${cells.length.toLocaleString()} hotspot cells. Past stops, not where police are now.`;
  if (route) scoreRoute();
}

// Group busy cells into "zones" (what alerts fire on). Lean: few, meaningful alerts beat many noisy ones.
function buildZones() {
  const sorted = [...cells].sort((a, b) => b.n - a.n);
  const cut = Math.max(12, sorted[Math.floor(sorted.length * 0.15)]?.n || 0); // top ~15% of cells
  zones = [];
  const zg = new Grid([]);
  for (const c of sorted) {
    if (c.n < cut) break;
    const hit = zg.near(c.lat, c.lng, 1500)[0];
    if (hit) {
      const w = hit.n + c.n;
      hit.lat = (hit.lat * hit.n + c.lat * c.n) / w; hit.lng = (hit.lng * hit.n + c.lng * c.n) / w;
      hit.spd = Math.round((hit.spd * hit.n + c.spd * c.n) / w);
      if (c.bins) hit.bins = hit.bins.map((v, i) => v + c.bins[i]);
      if (c.dow && hit.dow) hit.dow = hit.dow.map((v, i) => v + c.dow[i]);
      if (c.cit != null) hit.cit = Math.round(((hit.cit ?? c.cit) * hit.n + c.cit * c.n) / w);
      hit.n = w;
    } else {
      const z = { id: zones.length, lat: c.lat, lng: c.lng, n: c.n, spd: c.spd, cit: c.cit, dow: c.dow ? [...c.dow] : null, bins: c.bins ? [...c.bins] : null };
      zones.push(z); zg.add(z);
    }
  }
  const zn = zones.map(z => z.n).sort((a, b) => a - b), zmax = Math.max(1, zn[Math.floor(zn.length * 0.9)] || 1);
  for (const z of zones) {
    z.level = Math.min(1, z.n / zmax); // 0..1
    z.r = Math.round(450 + 450 * Math.sqrt(z.level)); // 450..900 m
    z.name = nearestPlace(z.lat, z.lng);
  }
  zoneGrid = new Grid(zones);
  zoneLayer.clearLayers();
  for (const z of zones) {
    L.circle([z.lat, z.lng], { radius: z.r, color: zoneColor(z.level), fillColor: zoneColor(z.level), weight: 2, opacity: 0.9, fillOpacity: 0.22 })
      .bindPopup(zonePopup(z)).addTo(zoneLayer);
  }
  styleZones();
}
// zones are drawn on a canvas, so the slightly stronger driving look is set here rather than in CSS
// weather-map look, by how far in you are (zoom 5 = 0%, zoom 18 = 100%):
//   under 25%   widest blur       25-50%  the earlier, tighter blur
//   50-75%      halfway between   75-100% no blur, just the individual zone circles
const zoomPct = () => Math.min(1, Math.max(0, (map.getZoom() - 5) / 16));
// One smooth curve for every setting, so a single zoom step never changes the look much:
//   radius/blur shrink as data gets more precise; the saturation ceiling falls ~2.5x per zoom step
//   (a blob covers 4x less ground each step); fine street-level data takes over smoothly at zoom 12.
const DOT_ZOOM = 14, HEAT_END = 16; // road dots + strips start faintly at 14; the heat hands over to them by 16
const lerp = (a, b, t) => a + (b - a) * Math.min(1, Math.max(0, t));
function heatLook() {
  const d = document.body.classList.contains('driving'), z = map.getZoom();
  const mpp = 156543 * Math.cos(map.getCenter().lat * Math.PI / 180) / Math.pow(2, z); // metres per pixel
  // Zoom 13 is the reference. Going out, lines get progressively thinner (w) and longer along the road (l), so they join up like capillaries.
  const ZS = [5, 6, 7, 8, 9, 10, 11, 12, 13], W = [0.5, 0.6, 0.7, 0.85, 1.05, 1.3, 1.6, 2.0, 2.4], Ln = [16, 16, 18, 20, 22, 25, 28, 31, 34];
  const at = (arr) => { if (z <= ZS[0]) return arr[0]; for (let i = 1; i < ZS.length; i++) if (z <= ZS[i]) return arr[i - 1] + (arr[i] - arr[i - 1]) * (z - ZS[i - 1]) / (ZS[i] - ZS[i - 1]); return null; };
  const w = at(W) ?? Math.min(4, 2.4 + 0.4 * (z - 13)), l = at(Ln) ?? Math.max(34, 6 * 100 / mpp); // longer reach smooths the beads; width stays as it was
  heatLive = { w: w * (d ? 1.3 : 1), l, d0: 6500, boost: d ? 1.25 : 1 };
  const showHeat = opt.heat && z < HEAT_END;
  if (showHeat) { if (!map.hasLayer(heat)) heat.addTo(map); else heat.redraw(); } else heat.remove();
  zoneLayer.remove(); // the big 1 km circles were the grid; close in, dots on the road itself take over (below)
  scheduleDots();
}
// ---------- close-up dots + strips (zoom 16+): small circles on the road itself, joined along the road into "zones" ----------
const dotLayer = L.layerGroup(), STRIP_GAP = 260; // dots closer than this along the same road are joined into one strip
let dotTimer = 0;
let roadMemo = null;
function roadIndex() { // memoised for a few seconds: panning no longer rebuilds it on every pause
  const b = gl && map.getBounds(), key = b ? [map.getZoom(), b.getSouth().toFixed(3), b.getWest().toFixed(3)].join() : '';
  if (roadMemo && roadMemo.k === key && Date.now() - roadMemo.t < 5000) return roadMemo.v;
  const v = buildRoads(); if (v) roadMemo = { k: key, t: Date.now(), v }; return v;
}
function buildRoads() { // the road lines the base map is drawing right now, as short pieces bucketed on a grid, plus whole lines for strips
  if (!gl || !gl.isStyleLoaded()) return null;
  const ids = gl.getStyle().layers.filter(l => l['source-layer'] === 'transportation' && l.type === 'line').map(l => l.id);
  if (!ids.length) return null;
  const B = 0.001, idx = new Map(), lines = [], skip = /^(path|track|rail|transit|ferry|pier|service)$/;
  const addLine = ln => {
    const id = lines.length, ky = 111320, kx = 111320 * Math.cos(ln[0][1] * Math.PI / 180), cum = [0], pts = ln.map(q => [q[1], q[0]]);
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot((pts[i][1] - pts[i - 1][1]) * kx, (pts[i][0] - pts[i - 1][0]) * ky));
    lines.push({ pts, cum });
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.max(Math.abs(a[1] - b[1]), Math.abs(a[0] - b[0])) / B));
      for (let j = 0; j < n; j++) { const p = [a[0] + (b[0] - a[0]) * j / n, a[1] + (b[1] - a[1]) * j / n], q = [a[0] + (b[0] - a[0]) * (j + 1) / n, a[1] + (b[1] - a[1]) * (j + 1) / n];
        const k = Math.floor(p[0] / B) + ':' + Math.floor(p[1] / B); (idx.get(k) || idx.set(k, []).get(k)).push([p, q, id, i - 1, j / n, (j + 1) / n]); }
    }
  };
  for (const f of gl.queryRenderedFeatures({ layers: ids })) {
    if (skip.test(f.properties?.class || '')) continue;
    const g = f.geometry;
    for (const ln of g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []) if (ln.length > 1) addLine(ln);
  }
  return { idx, lines };
}
function snapToRoad(roads, lat, lng, maxM = 150) { // nearest point on a drawn road within maxM metres: { ll, id, s (metres along that road) }, or null. Searches outward ring by ring and stops as soon as nothing nearer can exist.
  const B = 0.001, ky = 111320, kx = 111320 * Math.cos(lat * Math.PI / 180), by = Math.floor(lat / B), bx = Math.floor(lng / B), cell = B * Math.min(kx, ky);
  let best = null, bd = maxM * maxM; const nb = Math.ceil(maxM / (cell * 0.9));
  const scan = (y, x) => { for (const [p, q, id, seg, f0, f1] of roads.idx.get(y + ':' + x) || []) {
    const ax = (p[1] - lng) * kx, ay = (p[0] - lat) * ky, dx = (q[1] - p[1]) * kx, dy = (q[0] - p[0]) * ky, L2 = dx * dx + dy * dy;
    const t = L2 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / L2)) : 0, ex = ax + t * dx, ey = ay + t * dy, d = ex * ex + ey * ey;
    if (d < bd) { bd = d; const ln = roads.lines[id], segLen = ln.cum[seg + 1] - ln.cum[seg]; best = { ll: [lat + ey / ky, lng + ex / kx], id, seg, s: ln.cum[seg] + segLen * (f0 + (f1 - f0) * t) }; }
  } };
  for (let r = 0; r <= nb; r++) {
    if (best && bd <= (Math.max(0, r - 1) * cell) ** 2) break; // everything left is farther than what we have
    if (r === 0) scan(by, bx);
    else { for (let x = bx - r; x <= bx + r; x++) { scan(by - r, x); scan(by + r, x); } for (let y = by - r + 1; y <= by + r - 1; y++) { scan(y, bx - r); scan(y, bx + r); } }
  }
  return best;
}
function pathBetween(roads, a, b) { // the stretch of road between two snapped dots, following its curves
  const ln = roads.lines[a.id], pts = [a.ll];
  for (let i = 0; i < ln.pts.length; i++) if (ln.cum[i] > a.s && ln.cum[i] < b.s) pts.push(ln.pts[i]);
  pts.push(b.ll); return pts;
}
function drawDots() {
  dotLayer.clearLayers();
  const z = map.getZoom();
  if (!opt.zones || z < DOT_ZOOM || !fine.idx || !fine.grid.m.size) { dotLayer.remove(); return; }
  if (!map.hasLayer(dotLayer)) dotLayer.addTo(map);
  const c = map.getCenter(), vb = map.getBounds().pad(0.05), rad = c.distanceTo(vb.getNorthEast());
  const mpp = 156543 * Math.cos(c.lat * Math.PI / 180) / Math.pow(2, z), r = Math.min(26, Math.max(4, 10 / mpp)); // ~10 m wide, never bigger than 26 px
  const roads = roadIndex(), dots = [];
  for (const cell of fine.grid.near(c.lat, c.lng, rad)) {
    const w = fineW(cell); if (!w) continue;
    const sn = roads ? snapToRoad(roads, cell.lat, cell.lng) : null;
    if (!sn || !vb.contains(sn.ll)) continue;
    const lf = nowLift(cell); dots.push({ cell, lvl: Math.min(1, w * Math.pow(lf, 0.6)), lift: lf, ...sn });
  }
  // strips first (underneath): consecutive dots on the same road, close together, are one monitored stretch
  const byRoad = new Map();
  for (const d of dots) (byRoad.get(d.id) || byRoad.set(d.id, []).get(d.id)).push(d);
  for (const list of byRoad.values()) {
    list.sort((p, q) => p.s - q.s);
    for (let i = 1; i < list.length; i++) {
      const p = list[i - 1], q = list[i];
      if (q.s - p.s > STRIP_GAP) continue;
      L.polyline(pathBetween(roads, p, q), { color: levelColor((p.lvl + q.lvl) / 2), weight: r * ((p.lift + q.lift) / 2 >= PEAK ? 1.9 : 1.5), opacity: ((p.lift + q.lift) / 2 >= PEAK ? 0.62 : 0.42) * (opt.heatOp ?? 1), lineCap: 'round', lineJoin: 'round', interactive: false }).addTo(dotLayer);
    }
  }
  for (const d of dots) {
    const cell = d.cell;
    L.circleMarker(d.ll, { radius: d.lift >= PEAK ? r * 1.25 : r, stroke: false, fillColor: levelColor(d.lvl), fillOpacity: Math.min(1, (0.4 + 0.45 * d.lvl) * (d.lift >= PEAK ? 1.2 : 1)) * (opt.heatOp ?? 1) })
      .on('click', e => { const area = cellGrid.near(cell.lat, cell.lng, 1000)[0], pat = area ? pattern(area) : '';
        L.popup().setLatLng(e.latlng).setContent(`<b>Cop spot</b><br>${cell.n.toLocaleString()} stops on record here<br><small>speeding ${cell.k[0]} · equipment ${cell.k[1]} · paperwork ${cell.k[2]} · other ${cell.k[3]}</small>${area ? `${d.lift >= PEAK ? '<br><b>Peak window right now</b> (' + d.lift.toFixed(1) + 'x its usual for this day and hour)' : ''}<br>area: ${area.spd}% speeding${area.cit != null ? ', ' + area.cit + '% ticketed' : ''}` : ''}${pat ? '<br>' + pat : ''}${AGE_NOTE()}`).openOn(map); })
      .addTo(dotLayer);
  }
}
function scheduleDots() { clearTimeout(dotTimer); dotTimer = setTimeout(() => { if (gl) gl.once('idle', drawDots); drawDots(); }, 250); }
map.on('moveend zoomend', scheduleDots);
function styleZones() { // circles only show in the last quarter of zoom, so they can be fully clear
  const d = document.body.classList.contains('driving');
  zoneLayer.eachLayer(c => c.setStyle({ weight: 2, opacity: 0.9, fillOpacity: d ? 0.3 : 0.22 }));
}
map.on('zoomend', () => { styleZones(); heatLook(); });
setTimeout(heatLook, 0);
// Close-up detail: 100 m cells in 1-degree tiles (data/fine/), fetched only where you're looking or driving.
// Wherever a tile is loaded it replaces the coarse 1 km cells, in browse, route and drive views alike.
const FINE_ZOOM = 10;
const fine = { idx: null, tiles: new Map(), grid: new Grid([]) }; // tile key -> loaded flag; grid holds the fine cells
const tileKey = (lat, lng) => `${Math.floor(Math.round(lat * 1000) / 1000)}_${Math.floor(Math.round(lng * 1000) / 1000)}`;
const fineHas = c => fine.tiles.get(tileKey(c.lat, c.lng)) === true;
const coarseLeft = cs => cs.filter(c => !fineHas(c));
async function needTiles(keys) { // resolves true if anything new arrived
  fine.idx ||= await (await fetch('data/fine/index.json')).json();
  const want = [...new Set(keys)].filter(k => fine.idx.tiles.includes(k) && !fine.tiles.has(k));
  await Promise.all(want.map(async k => {
    fine.tiles.set(k, false);
    try {
      const [y, x] = k.split('_').map(Number), rows = await (await fetch(`data/fine/${k}.json`)).json();
      for (const r of rows) fine.grid.add({ lat: y + r[0] / fine.idx.scale, lng: x + r[1] / fine.idx.scale, k: r.slice(2, 6), n: r[2] + r[3] + r[4] + r[5], fine: 1 });
      fine.tiles.set(k, true);
    } catch { fine.tiles.delete(k); }
  }));
  return want.length > 0;
}
const tilesBox = (s, w, n, e) => { const k = []; for (let y = Math.floor(s); y <= Math.floor(n); y++) for (let x = Math.floor(w); x <= Math.floor(e); x++) k.push(`${y}_${x}`); return k; };
const fineW = c => { const v = catFilter === 'all' ? c.n : c.k[catIdx[catFilter]]; return v ? Math.min(1, Math.sqrt(v / (fine.idx.max[catFilter] || 1)) * 1.15) : 0; };
const cw = c => (c.fine ? (catFilter === 'all' ? c.n : c.k[catIdx[catFilter]] || 0) : cnt(c)) * lw(c); // stops in the cell: the heat layer turns them into stops per km²
let fineBusy = false, lastHere = null;
async function loadFine() { // what's on screen (browse), or the corridor / circle around you
  if (fineBusy || map.getZoom() < FINE_ZOOM && !route && !document.body.classList.contains('driving')) return;
  fineBusy = true;
  try {
    let keys;
    if (route) keys = resample(route.coords, 8000).flatMap(s => tilesBox(s.p[0] - .08, s.p[1] - .08, s.p[0] + .08, s.p[1] + .08));
    else if (document.body.classList.contains('driving') && lastHere) keys = tilesBox(lastHere[0] - .2, lastHere[1] - .2, lastHere[0] + .2, lastHere[1] + .2);
    else { const b = map.getBounds().pad(0.2); keys = tilesBox(b.getSouth(), b.getWest(), b.getNorth(), b.getEast()); }
    if (await needTiles(keys)) { if (route) { route.corr = null; heatCorridor(); } heatAt = null; refreshHeat(); scheduleDots(); }
  } catch (e) { console.warn('fine data unavailable', e); }
  fineBusy = false;
}
map.on('moveend zoomend', loadFine);
map.on('zoomend', () => { if (cells.length) { heatAt = null; refreshHeat(); scheduleDots(); } }); // swap coarse <-> fine as you cross the line
function refreshHeat() { route ? heatCorridor() : document.body.classList.contains('driving') && lastHere ? heatAround(lastHere) : heatAll(); }
// ---------- heat: whole state when exploring, a fading corridor once a route is picked, a fading circle around you while driving
const fade = (d, a, b) => d <= a ? 1 : d >= b ? 0 : (1 - (d - a) / (b - a)) ** 2;
function heatAll() {
  const z = map.getZoom() >= FINE_ZOOM, b = map.getBounds().pad(0.3);
  const pts = (z ? coarseLeft(cells) : cells).filter(c => cnt(c) > 0).map(c => [c.lat, c.lng, cw(c)]);
  if (z && fine.grid.m.size) for (const c of fine.grid.near(map.getCenter().lat, map.getCenter().lng, map.getCenter().distanceTo(b.getNorthEast()))) { const w = cw(c); if (w) pts.push([c.lat, c.lng, w]); }
  heat.setLatLngs(pts);
}
const allNear = (lat, lng, r) => [...coarseLeft(cellGrid.near(lat, lng, r)), ...fine.grid.near(lat, lng, r)];
function corridor(r) { // cell -> distance to route (only cells within 6 km)
  const best = new Map();
  for (const s of resample(r.coords, 1000)) for (const c of allNear(s.p[0], s.p[1], 6000)) {
    const d = dist(s.p, [c.lat, c.lng]), b = best.get(c);
    if (b === undefined || d < b) best.set(c, d);
  }
  return best;
}
function heatCorridor() {
  route.corr ||= corridor(route);
  heat.setLatLngs([...route.corr].map(([c, d]) => [c.lat, c.lng, cw(c) * fade(d, 700, 6000)]).filter(x => x[2] > 0.05));
  loadFine();
}
let heatAt = null;
function heatAround(here) {
  lastHere = here;
  if (heatAt && dist(heatAt, here) < 400) return;
  heatAt = here;
  const pts = [];
  for (const c of allNear(here[0], here[1], 15000)) {
    let w = cw(c) * fade(dist(here, [c.lat, c.lng]), 2500, 15000);
    if (route?.corr) w *= 0.35 + 0.65 * fade(route.corr.get(c) ?? 9e9, 700, 6000); // keep side roads visible but softer
    if (w > 0.05) pts.push([c.lat, c.lng, w]);
  }
  heat.setLatLngs(pts);
  loadFine();
}
// one five-step ramp for every cop-level color: pale yellow, orange, dark orange, red, dark red
const COP_RAMP = ['#fff0a0', '#ffb02e', '#e8590c', '#e03131', '#8e0a0a', '#6a1b9a'];
const levelColor = l => COP_RAMP[l > 0.92 ? 5 : l > 0.75 ? 4 : l > 0.5 ? 3 : l > 0.3 ? 2 : l > 0.12 ? 1 : 0];
const zoneColor = levelColor;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], SLOTS = ['midnight-4am', '4-8am', '8am-noon', 'noon-4pm', '4-8pm', '8pm-midnight'];
function pattern(c) { // when this place is busiest, from its recorded stops
  const top = a => a.indexOf(Math.max(...a)), out = [];
  if (c.bins) { const tot = c.bins.reduce((a, b) => a + b, 0) || 1, i = top(c.bins); out.push(`busiest ${SLOTS[i]} (${Math.round(100 * c.bins[i] / tot)}% of stops)`); }
  if (c.dow) { const tot = c.dow.reduce((a, b) => a + b, 0) || 1, fs = c.dow[5] + c.dow[6] + c.dow[0], wk = 100 * fs / tot; out.push(wk > 50 ? `Fri-Sun heavy (${Math.round(wk)}%)` : wk < 36 ? 'mostly weekdays' : `peak ${DAYS[top(c.dow)]}`); }
  return out.join(' · ');
}
// How old the stop data is, from the pipeline's meta (from/to years) or the years named in its source line: "2006-2020".
function dataYears() {
  const ys = meta.from && meta.to ? [+String(meta.from).slice(0, 4), +String(meta.to).slice(0, 4)] : (String(meta.source || '').match(/\b(19|20)\d{2}\b/g) || []).map(Number);
  if (!ys.length) return '';
  const a = Math.min(...ys), b = Math.max(...ys); return a === b ? String(a) : `${a}-${b}`;
}
const AGE_NOTE = () => `<br><small class="age">${dataYears() ? 'Stops recorded ' + dataYears() + '. ' : ''}Past stops, not live police positions.</small>`;
function zonePopup(z) {
  const tf = timeFactor(z.bins);
  const pat = pattern(z), now = tf > 1.2 ? '<br><b>Busier than usual at this hour</b>' : tf < 0.7 ? '<br>Usually quieter at this hour' : '';
  return `<b>Cop zone ${esc(z.name)}</b><br>${z.n.toLocaleString()} stops on record · ${z.spd}% speeding${z.cit != null ? ' · ' + z.cit + '% ticketed' : ''}${pat ? '<br>' + pat : ''}${now}${AGE_NOTE()}`;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function loadData() {
  try {
    const r = await fetch('data/hotspots.json', { cache: 'no-cache' });
    setData(await r.json());
  } catch (e) { toast('Could not load hotspot data'); console.error(e); }
}

// zoom readout (right edge): exact level + where it sits on our 0-100% scale (zoom 5 = 0%, zoom 21 = 100%), for tuning each level
function showZoom() { const el = document.getElementById('zoomRead'); if (el) el.textContent = `z${map.getZoom().toFixed(1)} · ${Math.round(zoomPct() * 100)}%`; }
map.on('zoom zoomend', showZoom); setTimeout(showZoom, 0);

// ---------- 'right now' pill: names the day/hour windows where the record shows the most stops, and refreshes the glow when the slot changes ----------
const nowPill = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'nowPill', hidden: true }));
let lastSlot = nowSlot();
function showNow() {
  const d = new Date().getDay(), h = new Date().getHours(), wk = d >= 1 && d <= 5;
  const t = !opt.time ? '' : (d === 5 || d === 6) && h >= 17 ? `Peak window: ${DAYS[d]} night` : wk && (h >= 7 && h < 9 || h >= 16 && h < 18) ? 'Commute window' : wk && h >= 9 && h < 16 ? 'Weekday daytime' : '';
  const intro = $('intro'), introUp = intro && !intro.hidden; // never on top of the first-launch cards
  nowPill.hidden = !t || t === store.get('pillGone', '') || introUp || !document.body.classList.contains('browse'); // not while driving: it would sit on the speed readout nowPill.textContent = t ? t + ' · spots that run hot now glow brighter' : '';
}
setInterval(() => { const sl = nowSlot(); if (sl !== lastSlot) { lastSlot = sl; heatAt = null; refreshHeat(); scheduleDots(); } showNow(); }, 60000);
setTimeout(showNow, 1500);
// tap it, or swipe it sideways, to dismiss; it stays gone until the next time window (e.g. weekday daytime -> commute)
{ let x0 = null;
  const gone = dir => { store.set('pillGone', nowPill.textContent.split(' · ')[0]); nowPill.style.transition = 'transform .2s, opacity .2s'; nowPill.style.transform = `translateX(${dir * 120}%)`; nowPill.style.opacity = 0;
    setTimeout(() => { nowPill.hidden = true; nowPill.style.cssText = ''; }, 200); };
  nowPill.addEventListener('pointerdown', e => { x0 = e.clientX; nowPill.setPointerCapture(e.pointerId); });
  nowPill.addEventListener('pointermove', e => { if (x0 != null) nowPill.style.transform = `translateX(${e.clientX - x0}px)`; });
  nowPill.addEventListener('pointerup', e => { if (x0 == null) return; const dx = e.clientX - x0; x0 = null; Math.abs(dx) > 60 || Math.abs(dx) < 8 ? gone(Math.sign(dx) || -1) : nowPill.style.transform = ''; });
  nowPill.addEventListener('pointercancel', () => { x0 = null; nowPill.style.transform = ''; }); }
window.addEventListener('trtx-onboarded', () => setTimeout(showNow, 0));
