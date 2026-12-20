#!/usr/bin/env node
/* Cannonball alert server: sends alerts when the web app is CLOSED.
 *
 * Why a server: phones stop running web pages in the background. A small free app
 * (OwnTracks, iOS/Android) shares your GPS in the background and posts it here;
 * this server checks it against the cop zones and sends you an alert.
 *
 * Alert channels (use one or both):
 *   NTFY_TOPIC   free push notification via the ntfy app (no account). Recommended.
 *   TWILIO_*     real SMS text message (~$1/mo number + ~$0.01 per text).
 * Android Auto / CarPlay read both aloud, so you never have to look at the phone.
 *
 * Zero dependencies: Node 22.5+ (built-in SQLite).  Run:  node --no-warnings server/server.js
 * Also:
 *   POST /report, GET /reports   shared "cop seen" / "pulled over" reports from everyone (SQLite, see db.js)
 *   POST /account, GET /me       optional anonymous account (random code + nickname only), badges
 *   POST /trip  GET /warnings  POST /warnings/typ|clear   the account's Warnings record (needs X-Account; locked until 3 strikes)
 *   GET  /leaderboard?town=      weekly top reporters (confirmed reports, never speed)
 *   GET  /hotspots               historical stop cells + "pulled over" reports, in the app's format
 *   GET  /drive-start            call from a car-Bluetooth automation -> texts you "Driving detected. Start the cop tracker?"
 *   GET  /resolve?url=           expands a maps.app.goo.gl short link so the app can copy Google Maps directions
 *
 * Env: PORT, TOKEN (required), NTFY_TOPIC, NTFY_SERVER, TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM, ALERT_TO,
 *      WARN_METERS (default 800), DATA (path to hotspots.json), DB (default server/trapradar.db),
 *      APP_URL (where the web app is hosted, for the link in the driving text)
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const env = process.env;
const PORT = +env.PORT || 8787;
const TOKEN = env.TOKEN;
const WARN = +env.WARN_METERS || 800;
const DATA = env.DATA || path.join(__dirname, '..', 'web', 'data', 'hotspots.json');
if (!TOKEN) { console.error('Set TOKEN=<a long random string> so strangers cannot post to your server.'); process.exit(1); }

// ---------- zones (same rules as the app: top 15% of cells, merged within 1.5 km) ----------
const R = 6371000, rad = d => d * Math.PI / 180;
function dist(a, b) {
  const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function loadZones() {
  const { cells } = JSON.parse(fs.readFileSync(DATA, 'utf8'));
  const sorted = cells.map(c => ({ lat: c[0], lng: c[1], n: c[2], spd: c[3] })).sort((a, b) => b.n - a.n);
  const cut = Math.max(12, sorted[Math.floor(sorted.length * 0.15)]?.n || 0);
  const zones = [];
  for (const c of sorted) {
    if (c.n < cut) break;
    const hit = zones.find(z => dist([z.lat, z.lng], [c.lat, c.lng]) < 1500);
    if (hit) { const w = hit.n + c.n; hit.lat = (hit.lat * hit.n + c.lat * c.n) / w; hit.lng = (hit.lng * hit.n + c.lng * c.n) / w; hit.n = w; }
    else zones.push({ id: zones.length, lat: c.lat, lng: c.lng, n: c.n, spd: c.spd });
  }
  const max = Math.max(1, ...zones.map(z => z.n));
  for (const z of zones) z.r = Math.round(450 + 450 * Math.sqrt(z.n / max));
  return zones;
}
let zones = loadZones();
fs.watchFile(DATA, () => { try { zones = loadZones(); console.log(`reloaded ${zones.length} zones`); } catch (e) { console.error(e.message); } });
console.log(`${zones.length} cop zones loaded from ${DATA}`);

// ---------- database (SQLite: anonymous accounts, shared reports, badges) ----------
const db = require('./db').open(env.DB || path.join(__dirname, 'trapradar.db'));
setInterval(() => db.purge(), 10 * 60e3).unref(); db.purge(); // erase reporter links older than 2 h
const serialOf = req => String(req.headers['x-account'] || '').toUpperCase() || null;

// ---------- per-device state ----------
const devices = new Map(); // id -> {last:[lat,lng], inside:Set, alerted:Map}
const COOLDOWN = 10 * 60 * 1000;

function check(id, lat, lng) {
  const s = devices.get(id) || { last: null, inside: new Set(), alerted: new Map() };
  devices.set(id, s);
  const here = [lat, lng], out = [];
  for (const z of zones) {
    const center = [z.lat, z.lng], d = dist(here, center) - z.r;
    if (d > WARN + 2000) { s.inside.delete(z.id); continue; }
    const approaching = !s.last || dist(here, center) < dist(s.last, center) - 1;
    const fresh = k => { const t = s.alerted.get(k); if (t && Date.now() - t < COOLDOWN) return false; s.alerted.set(k, Date.now()); return true; };
    if (d <= 0) {
      if (!s.inside.has(z.id)) { s.inside.add(z.id); if (fresh('in' + z.id)) out.push(`Entering cop zone. ${z.n} stops on record here, ${z.spd}% speeding. Watch your speed.`); }
    } else {
      if (d > 150) s.inside.delete(z.id);
      if (d <= WARN && approaching && fresh('near' + z.id)) out.push(`Cop zone ahead in ${(d / 1609).toFixed(1)} miles (${z.n} stops on record).`);
    }
  }
  s.last = here;
  return out;
}

// ---------- senders ----------
async function send(text) {
  const jobs = [];
  if (env.NTFY_TOPIC) jobs.push(fetch(`${env.NTFY_SERVER || 'https://ntfy.sh'}/${env.NTFY_TOPIC}`, {
    method: 'POST', body: text, headers: { Title: 'Cannonball', Priority: 'high', Tags: 'rotating_light' } }));
  if (env.TWILIO_SID && env.ALERT_TO) jobs.push(fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_SID}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${env.TWILIO_SID}:${env.TWILIO_TOKEN}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: env.ALERT_TO, From: env.TWILIO_FROM, Body: 'Cannonball: ' + text }) }));
  if (!jobs.length) console.log('[no channel configured]', text);
  for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected' || !r.value.ok) console.error('send failed', r.reason || r.value.status);
}

// ---------- http ----------
function body(req) {
  return new Promise((ok, no) => { let b = ''; req.on('data', c => { b += c; if (b.length > 1e5) req.destroy(); }); req.on('end', () => ok(b)); req.on('error', no); });
}
// abuse protection, in memory only (never written to the database): 40 writes a minute per source, and one source
// cannot confirm its own report by sending a second one nearby within 10 minutes
const hits = new Map(), lastRep = new Map();
const srcOf = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
const limited = req => { const k = srcOf(req), now = Date.now(); let h = hits.get(k); if (!h || now - h.t0 > 60e3) { h = { n: 0, t0: now }; hits.set(k, h); } return ++h.n > 40; };
const dupSource = (req, r) => { const k = srcOf(req), now = Date.now(), list = (lastRep.get(k) || []).filter(x => now - x.t < 10 * 60e3);
  const dup = list.some(x => dist([x.lat, x.lng], [r.lat, r.lng]) < 400); if (!dup) list.push({ lat: r.lat, lng: r.lng, t: now }); lastRep.set(k, list); return dup; };
setInterval(() => { const c = Date.now() - 11 * 60e3; for (const [k, v] of hits) if (v.t0 < c) hits.delete(k); for (const [k, v] of lastRep) if (!v.some(x => x.t > c)) lastRep.delete(k); }, 60e3).unref();
const sameToken = given => { // constant-time compare, so the key cannot be guessed from response timing
  const a = Buffer.from(String(given)), b = Buffer.from(String(TOKEN));
  return a.length === b.length && require('node:crypto').timingSafeEqual(a, b);
};
function authed(req, url) {
  if (sameToken(url.searchParams.get('token') ?? '')) return true;
  const a = req.headers.authorization || ''; // OwnTracks uses basic auth: any user, password = TOKEN
  return a.startsWith('Basic ') && sameToken(Buffer.from(a.slice(6), 'base64').toString().split(':').slice(1).join(':'));
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  // the web app lives on another domain (e.g. GitHub Pages), so allow cross-origin calls
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Account');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  const json = (o, code = 200) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
  if (req.method === 'GET' && url.pathname === '/health') return json({ ok: true, zones: zones.length, ...db.counts() });
  if (!authed(req, url)) { res.statusCode = 401; return res.end('unauthorized'); }
  if (req.method === 'GET' && url.pathname === '/reports') {
    const since = url.searchParams.has('since') ? Number(url.searchParams.get('since')) : Date.now() - 30 * 24 * 3600e3;
    return json(db.reportsSince(since));
  }
  if (req.method === 'GET' && url.pathname === '/warnings') { // the account's Warnings record, only once 3 strikes unlock it
    if (limited(req)) return json({ error: 'slow down' }, 429);
    const w = db.warnings(serialOf(req)); return w ? json(w) : json({ error: 'no such account' }, 404);
  }
  if (req.method === 'GET' && url.pathname === '/me') {
    if (limited(req)) return json({ error: 'slow down' }, 429);
    const me = db.me(serialOf(req)); return me ? json(me) : json({ error: 'no such account' }, 404);
  }
  if (req.method === 'GET' && url.pathname === '/leaderboard') return json(db.leaderboard(url.searchParams.get('town'), url.searchParams.get('week')));
  if (req.method === 'GET' && url.pathname === '/hotspots') return json(db.hotspots());
  if (req.method === 'GET' && url.pathname === '/drive-start') {
    const link = `${env.APP_URL || 'https://YOUR-APP-URL/'}?drive=1`;
    await send(`Driving detected. Start the cop tracker? ${link}`);
    return json({ ok: true });
  }
  if (req.method === 'GET' && url.pathname === '/resolve') {
    const target = url.searchParams.get('url') || '';
    if (!/^https:\/\/(maps\.app\.goo\.gl|goo\.gl)\//.test(target)) return json({ error: 'only Google Maps short links' }, 400);
    try { const r = await fetch(target, { redirect: 'follow' }); return json({ url: r.url }); }
    catch { return json({ error: 'could not expand link' }, 502); }
  }
  if (req.method !== 'POST') { res.statusCode = 404; return res.end(); }
  if (limited(req)) return json({ ok: false, error: 'slow down' }, 429);
  try {
    if (url.pathname === '/report/remove') { const j = JSON.parse(await body(req) || '{}'); return json({ ok: db.removeReport(j.id, j.key) }); }
    if (url.pathname === '/report') { const j = JSON.parse(await body(req) || '{}'); if (typeof j.lat === 'number' && dupSource(req, j)) return json({ ok: true, dup: true }); const r = db.addReport(j, serialOf(req)); return json({ ok: !!r, ...r }); }
    if (url.pathname === '/account') { // create (no body needed), rename ({nickname}) or delete ({delete:true})
      const j = JSON.parse(await body(req) || '{}'), me = serialOf(req);
      if (!me) return json(db.createAccount(j.nickname, j.serial));
      if (j.delete) return json({ ok: db.deleteAccount(me) });
      return json(db.rename(me, j.nickname) || { error: 'no such account' });
    }
    if (url.pathname === '/trip' || url.pathname === '/warnings/typ' || url.pathname === '/warnings/clear') {
      const j = JSON.parse(await body(req) || '{}'), me = serialOf(req);
      const out = !me ? null : url.pathname === '/trip' ? db.recordTrip(me, j.segs, j.strikes) : url.pathname === '/warnings/typ' ? db.setTyp(me, j.from, j.to, j.typ) : db.clearWarnings(me);
      return out ? json(out) : json({ error: 'no such account' }, 404);
    }
    const j = JSON.parse(await body(req) || '{}');
    let id, lat, lng;
    if (url.pathname === '/owntracks') { // OwnTracks HTTP mode
      if (j._type !== 'location') { res.setHeader('Content-Type', 'application/json'); return res.end('[]'); }
      id = (req.headers['x-limit-u'] || 'me') + '/' + (req.headers['x-limit-d'] || j.tid || 'phone'); lat = j.lat; lng = j.lon;
    } else if (url.pathname === '/ping') { id = j.id || 'me'; lat = j.lat; lng = j.lng; } // generic: Tasker, iOS Shortcuts, etc.
    else { res.statusCode = 404; return res.end(); }
    if (typeof lat !== 'number' || typeof lng !== 'number') { res.statusCode = 400; return res.end('lat/lng required'); }
    const alerts = check(id, lat, lng);
    for (const a of alerts) { console.log(new Date().toISOString(), id, a); send(a); }
    res.setHeader('Content-Type', 'application/json');
    res.end(url.pathname === '/owntracks' ? '[]' : JSON.stringify({ alerts }));
  } catch (e) { res.statusCode = 400; res.end('bad request'); }
}).listen(PORT, () => console.log(`alert server on :${PORT}`));
