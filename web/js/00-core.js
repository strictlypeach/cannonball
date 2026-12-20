/* Cannonball: route risk + live cop-zone alerts.
 * Flow: load hotspot cells -> group into zones -> plan route -> score route -> drive with alerts.
 * Everything runs in the browser. Outside services (all free, no keys): OSRM (routing), Nominatim (address search),
 * Overpass (speed limits from OpenStreetMap), OpenFreeMap and OpenStreetMap map data. */
'use strict';
/* Cannonball, part 1 of 10: Core: settings, geometry, spatial index, state.
 * Scripts load in this order (see index.html) and share one global scope, so later files can use earlier ones. */
const $ = id => document.getElementById(id);
const M_PER_MI = 1609.34;
const COLORS = { mint: '#34c77b', butter: '#f6c343', peach: '#f5994e', rose: '#ec5f73', lav: '#2f7cf6' }; // maps-style traffic colors

// ---------- settings (remembered on this phone) ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('trtx.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('trtx.' + k, JSON.stringify(v)); } catch {} },
};
const PAL_OLD = { google: 'android', kitty: 'pastel', ghost: 'redline' };
const opt = Object.assign({ voice: true, time: true, heat: true, zones: true, osm: true, mine: true, dist: 800, drivePrompt: true, server: '', token: '', fx: 'standard', motion: 'full', share: true, mic: false, pal: 'ios', theme: 'auto', gps: true, speedometer: true, notify: true, warnSort: 'taken', onboarded: 0 }, store.get('opt', {}));
opt.gps = true; opt.share = true; // required, not switches
if (!opt.server && window.CANNONBALL) { opt.server = window.CANNONBALL.server; opt.token = opt.token || window.CANNONBALL.token; } // the shared report server
opt.pal = PAL_OLD[opt.pal] || opt.pal;
const optMap = { optVoice: 'voice', optTime: 'time', optHeat: 'heat', optZones: 'zones', optOsm: 'osm', optMine: 'mine', optDrivePrompt: 'drivePrompt', optMic: 'mic', optSpeed: 'speedometer', optNotify: 'notify' };
for (const [id, k] of Object.entries(optMap)) $(id).checked = opt[k];
$('optDist').value = String(opt.dist);

// ---------- geometry ----------
const R = 6371000, rad = d => d * Math.PI / 180;
function dist(a, b) { // meters, [lat,lng]
  const dLat = rad(b[0] - a[0]), dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function bearing(a, b) {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
const compass = deg => ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'][Math.round(deg / 45) % 8];
// resample a polyline every `step` meters -> [{p:[lat,lng], d:metersFromStart}]
function resample(coords, step) {
  const out = [{ p: coords[0], d: 0 }];
  let total = 0, carry = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1], b = coords[i], seg = dist(a, b);
    let t = step - carry;
    while (t <= seg) {
      const f = t / seg;
      out.push({ p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], d: total + t });
      t += step;
    }
    carry = (carry + seg) % step;
    total += seg;
  }
  out.push({ p: coords[coords.length - 1], d: total });
  return out;
}
const fmtMi = m => m < 160 ? `${Math.round(m * 3.281 / 10) * 10} ft` : `${(m / M_PER_MI).toFixed(m < 16000 ? 1 : 0)} mi`;

// ---------- spatial index for hotspot cells ----------
const BUCKET = 0.05; // ~5 km
class Grid {
  constructor(items) { this.m = new Map(); for (const it of items) this.add(it); }
  key(lat, lng) { return Math.floor(lat / BUCKET) + ':' + Math.floor(lng / BUCKET); }
  add(it) { const k = this.key(it.lat, it.lng); (this.m.get(k) || this.m.set(k, []).get(k)).push(it); }
  near(lat, lng, r) {
    const n = Math.ceil(r / 5000) , by = Math.floor(lat / BUCKET), bx = Math.floor(lng / BUCKET), out = [];
    for (let y = by - n; y <= by + n; y++) for (let x = bx - n; x <= bx + n; x++) {
      const b = this.m.get(y + ':' + x);
      if (b) for (const it of b) if (dist([lat, lng], [it.lat, it.lng]) <= r) out.push(it);
    }
    return out;
  }
}

// ---------- state ----------
let meta = {}, cells = [], cellGrid = new Grid([]), zones = [], zoneGrid = new Grid([]), maxStops = 1;
let route = null; // {coords, samples, km, zones:[{z,d}], drops:[{p,from,to,d}]}
let sheetState = 'peek'; // bottom sheet: peek | half | full
let mine = store.get('mine', []).map(m => ({ type: 'seen', ...m, lat: +(+m.lat).toFixed(4), lng: +(+m.lng).toFixed(4) })); // my reports [{lat,lng,t,type:'seen'|'stop'|'roadside'}]
let shared = []; // everyone's reports from the shared server
let viaStops = []; // stops in between (from a Google Maps link)
