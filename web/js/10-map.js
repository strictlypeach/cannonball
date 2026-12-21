'use strict';
/* Cannonball, part 2 of 10: Map, hotspot data and heat layer.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
// ---------- map ----------
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
const map = L.map('map', { zoomControl: false, maxZoom: 21, preferCanvas: true, rotate: true, bearing: 0, touchRotate: false, rotateControl: false, shiftKeyRotate: false }).setView([30.6, -97.6], 7);
L.control.zoom({ position: 'bottomright' }).addTo(map);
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
  map.on('zoomanim', e => gl.easeTo({ center: [e.center.lng, e.center.lat], zoom: e.zoom - 1, bearing: -(map.getBearing?.() || 0), duration: 250 }));
  map.on('resize', () => gl.resize());
  map.attributionControl.addAttribution(ATTR); map.attributionControl.setPrefix(false);
  map.getContainer().classList.add('overGl');
} catch (e) {
  console.warn('vector map unavailable, using raster tiles', e);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 21, maxNativeZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
}
const heat = L.heatLayer([], { radius: 22, blur: 18, minOpacity: 0.12, maxZoom: 12,
  gradient: { 0.1: 'rgba(255,240,160,0.2)', 0.3: '#fff0a0', 0.5: '#ffb02e', 0.7: '#e8590c', 0.88: '#e03131', 1: '#8e0a0a' } }); // pale yellow, orange, dark orange, red, dark red = more likely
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
function nearestPlace(lat, lng) {
  let best = null, bd = Infinity;
  for (const [name, p] of Object.entries(PLACES)) { const d = dist([lat, lng], p); if (d < bd) { bd = d; best = name; } }
  if (bd < 3000) return `in ${best}`;
  return `${fmtMi(bd)} ${compass(bearing(PLACES[best], [lat, lng]))} of ${best}`;
}

function setData(json, label) {
  meta = json.meta || {};
  cells = json.cells.map(c => ({ lat: c[0], lng: c[1], n: c[2], spd: c[3], bins: c[4] }));
  const ns = cells.map(c => c.n).sort((a, b) => a - b);
  maxStops = Math.max(1, ns[Math.floor(ns.length * 0.99)] || 1); // 99th percentile, so a few huge city cells don't wash out every other road
  cellGrid = new Grid(cells);
  buildZones();
  route ? heatCorridor() : heatAll();
  const b = $('dataBadge');
  b.textContent = meta.sample ? 'Demo data' : (label || 'Real data');
  b.classList.toggle('real', !meta.sample);
  b.title = `${meta.source || ''} · ${cells.length.toLocaleString()} hotspot cells`;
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
      hit.n = w;
    } else {
      const z = { id: zones.length, lat: c.lat, lng: c.lng, n: c.n, spd: c.spd, bins: c.bins ? [...c.bins] : null };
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
function heatLook() {
  const d = document.body.classList.contains('driving'), t = zoomPct();
  const wide = Math.min(46, Math.max(16, 52 - (map.getZoom() - 5) * 4)) + (d ? 6 : 0);
  const [r, b] = t < 0.25 ? [wide, wide * 0.95] : t < 0.5 ? [22, 18] : [(22 + wide) / 2, (18 + wide * 0.95) / 2];
  const showHeat = opt.heat && t < 0.75, opts = { radius: r, blur: b, minOpacity: d ? 0.3 : 0.12, max: Math.max(1, Math.pow(2, (13 - map.getZoom()) / 1.2)) }; // far out, thousands of cells overlap: raise the ceiling so only the truly busy places turn red
  if (showHeat) { if (!map.hasLayer(heat)) { L.setOptions(heat, opts); heat.addTo(map); } else heat.setOptions(opts); } else heat.remove();
  if (opt.zones && t >= 0.75) zoneLayer.addTo(map); else zoneLayer.remove();
}
function styleZones() { // circles only show in the last quarter of zoom, so they can be fully clear
  const d = document.body.classList.contains('driving');
  zoneLayer.eachLayer(c => c.setStyle({ weight: 2, opacity: 0.9, fillOpacity: d ? 0.3 : 0.22 }));
}
map.on('zoomend', () => { styleZones(); heatLook(); });
setTimeout(heatLook, 0);
// ---------- heat: whole state when exploring, a fading corridor once a route is picked, a fading circle around you while driving
const heatW = c => Math.min(1, Math.sqrt(c.n / maxStops) * 1.15);
const fade = (d, a, b) => d <= a ? 1 : d >= b ? 0 : (1 - (d - a) / (b - a)) ** 2;
// Close-up detail: 100 m cells in 1-degree tiles, fetched only for what's on screen (data/fine/)
const FINE_ZOOM = 12;
const fine = { idx: null, tiles: new Map() }; // tile key -> [[lat, lng, weight]] once loaded
const tileKey = (lat, lng) => `${Math.floor(Math.round(lat * 1000) / 1000)}_${Math.floor(Math.round(lng * 1000) / 1000)}`;
let fineShown = false;
async function loadFine() {
  if (route || document.body.classList.contains('driving')) return;
  if (map.getZoom() < FINE_ZOOM) { if (fineShown) { fineShown = false; heatAll(); } return; }
  try {
    fine.idx ||= await (await fetch('data/fine/index.json')).json();
    const b = map.getBounds().pad(0.2), want = [];
    for (let y = Math.floor(b.getSouth()); y <= Math.floor(b.getNorth()); y++)
      for (let x = Math.floor(b.getWest()); x <= Math.floor(b.getEast()); x++) {
        const k = `${y}_${x}`;
        if (fine.idx.tiles.includes(k) && !fine.tiles.has(k)) want.push([k, y, x]);
      }
    if (!want.length) return;
    await Promise.all(want.map(async ([k, y, x]) => {
      fine.tiles.set(k, []);
      try {
        const rows = await (await fetch(`data/fine/${k}.json`)).json();
        fine.tiles.set(k, rows.map(r => [y + r[0] / 1000, x + r[1] / 1000, Math.min(1, Math.sqrt(r[2] / fine.idx.max) * 1.15)]));
      } catch { fine.tiles.delete(k); }
    }));
    fineShown = true; heatAll();
  } catch (e) { console.warn('fine data unavailable', e); }
}
map.on('moveend zoomend', loadFine);
function heatAll() {
  const near = !route && map.getZoom() >= FINE_ZOOM, loaded = near ? [...fine.tiles].filter(([, v]) => v.length) : [];
  const have = new Set(loaded.map(([k]) => k));
  const pts = cells.filter(c => !have.has(tileKey(c.lat, c.lng))).map(c => [c.lat, c.lng, heatW(c)]);
  for (const [, v] of loaded) for (const p of v) pts.push(p);
  heat.setLatLngs(pts);
}
function corridor(r) { // cell -> distance to route (only cells within 6 km)
  const best = new Map();
  for (const s of resample(r.coords, 1000)) for (const c of cellGrid.near(s.p[0], s.p[1], 6000)) {
    const d = dist(s.p, [c.lat, c.lng]), b = best.get(c);
    if (b === undefined || d < b) best.set(c, d);
  }
  return best;
}
function heatCorridor() {
  route.corr ||= corridor(route);
  heat.setLatLngs([...route.corr].map(([c, d]) => [c.lat, c.lng, heatW(c) * fade(d, 700, 6000)]).filter(x => x[2] > 0.01));
}
let heatAt = null;
function heatAround(here) {
  if (heatAt && dist(heatAt, here) < 400) return;
  heatAt = here;
  const pts = [];
  for (const c of cellGrid.near(here[0], here[1], 15000)) {
    let w = heatW(c) * fade(dist(here, [c.lat, c.lng]), 2500, 15000);
    if (route?.corr) w *= 0.35 + 0.65 * fade(route.corr.get(c) ?? 9e9, 700, 6000); // keep side roads visible but softer
    if (w > 0.01) pts.push([c.lat, c.lng, w]);
  }
  heat.setLatLngs(pts);
}
// one five-step ramp for every cop-level color: pale yellow, orange, dark orange, red, dark red
const COP_RAMP = ['#fff0a0', '#ffb02e', '#e8590c', '#e03131', '#8e0a0a'];
const levelColor = l => COP_RAMP[l > 0.75 ? 4 : l > 0.5 ? 3 : l > 0.3 ? 2 : l > 0.12 ? 1 : 0];
const zoneColor = levelColor;
function zonePopup(z) {
  const tf = timeFactor(z.bins);
  const now = tf > 1.2 ? '<br><b>Busier than usual at this hour</b>' : tf < 0.7 ? '<br>Usually quieter at this hour' : '';
  return `<b>Cop zone ${esc(z.name)}</b><br>${z.n.toLocaleString()} stops on record · ${z.spd}% speeding${now}`;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function loadData() {
  try {
    const r = await fetch('data/hotspots.json', { cache: 'no-cache' });
    setData(await r.json());
  } catch (e) { toast('Could not load hotspot data'); console.error(e); }
}
