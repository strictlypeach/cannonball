'use strict';
/* Cannonball database (SQLite, built into Node 22+; no install needed).
 *
 * Privacy rules are enforced here, not just promised:
 *  - accounts hold a random serial code + nickname. No email, phone, name or device id, ever.
 *  - reports hold a rounded location (~10 m), type, time and nearest town.
 *    The reporter's code is kept for 2 hours only (to credit confirmations), then erased by purge().
 *  - account_stats are weekly counts per town. Counts only, no locations, no times.
 *  - stretches are the Warnings record: per account and town-to-town stretch, the highest average speed, the
 *    distance, the number of trips and a strike count. Never a route, a path, a timestamp or a location trace.
 *    They live only here, under the account code, and are deleted with the account or on request.
 *
 * CLI:
 *   node server/db.js import web/data/hotspots.json [source-name]   load historical stop cells
 *   node server/db.js stats                                         row counts
 */
const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const R = 6371000, rad = d => d * Math.PI / 180;
function dist(a, b) {
  const h = Math.sin(rad(b[0] - a[0]) / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(rad(b[1] - a[1]) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Texas towns (same list the app uses) for naming a report's town
const PLACES = (() => {
  try {
    const src = fs.readFileSync(path.join(__dirname, '..', 'web', 'places.js'), 'utf8');
    return JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
  } catch { return {}; }
})();
function nearestTown(lat, lng) {
  let best = null, bd = 40000; // within 25 mi, else "Open road"
  for (const [name, p] of Object.entries(PLACES)) { const d = dist([lat, lng], p); if (d < bd) { bd = d; best = name; } }
  return best || 'Open road';
}

const HOUR = 3600e3;
const CONFIRM_RADIUS = 400;        // meters: two reports this close...
const CONFIRM_WINDOW = 45 * 60e3;  // ...within 45 minutes confirm each other
const KEEP_REPORTER = 2 * HOUR;    // reporter code erased after this
const KEEP_REPORTS = 365 * 24 * HOUR;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS accounts (
  serial      TEXT PRIMARY KEY,           -- e.g. TR-7K4M-Q9XD
  nickname    TEXT NOT NULL,
  created_day TEXT NOT NULL               -- date only (YYYY-MM-DD)
);
CREATE TABLE IF NOT EXISTS stretches (
  serial TEXT NOT NULL REFERENCES accounts (serial) ON DELETE CASCADE,
  a TEXT NOT NULL, b TEXT NOT NULL,        -- town to town
  d REAL NOT NULL, avg REAL NOT NULL, lim REAL, typ REAL, n INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (serial, a, b)
);
CREATE TABLE IF NOT EXISTS reports (
  id            INTEGER PRIMARY KEY,
  lat           REAL    NOT NULL,          -- rounded to 4 decimals (~10 m)
  lng           REAL    NOT NULL,
  type          TEXT    NOT NULL CHECK (type IN ('seen', 'stop', 'roadside', 'crash')),
  t             INTEGER NOT NULL,          -- ms since epoch
  town          TEXT    NOT NULL,
  confirmations INTEGER NOT NULL DEFAULT 0,
  reporter      TEXT,                      -- account serial; set to NULL after 2 hours
  del_key       TEXT,                      -- lets the phone that sent it take it back (end-of-drive review); erased after 12 hours
  gave          TEXT                       -- ids this report confirmed, so a removal can undo them; erased with del_key
);
CREATE INDEX IF NOT EXISTS reports_t   ON reports (t);
CREATE INDEX IF NOT EXISTS reports_geo ON reports (lat, lng);
CREATE TABLE IF NOT EXISTS account_stats (
  serial    TEXT NOT NULL REFERENCES accounts (serial) ON DELETE CASCADE,
  week      TEXT NOT NULL,                 -- ISO week, e.g. 2026-W51
  town      TEXT NOT NULL,
  reports   INTEGER NOT NULL DEFAULT 0,
  confirmed INTEGER NOT NULL DEFAULT 0,    -- times another driver confirmed this person's report
  PRIMARY KEY (serial, week, town)
);
CREATE TABLE IF NOT EXISTS hotspot_cells (
  lat REAL NOT NULL, lng REAL NOT NULL,
  stops INTEGER NOT NULL, speeding_pct INTEGER NOT NULL, bins TEXT,
  source TEXT NOT NULL,
  PRIMARY KEY (lat, lng, source)
);
`;

const BADGES = [
  { id: 'first',    name: 'First report',  need: s => s.reports >= 1,     hint: 'Make your first report' },
  { id: 'scout',    name: 'Scout',         need: s => s.confirmed >= 10,  hint: '10 of your reports confirmed by other drivers' },
  { id: 'lookout',  name: 'Lookout',       need: s => s.confirmed >= 50,  hint: '50 confirmed reports' },
  { id: 'guardian', name: 'Guardian',      need: s => s.confirmed >= 250, hint: '250 confirmed reports' },
  { id: 'local',    name: 'Local expert',  need: s => s.topTownCount >= 25, hint: '25 reports in one town' },
  { id: 'roadtrip', name: 'Road tripper',  need: s => s.towns >= 10,      hint: 'Reports in 10 different towns' },
];

function isoWeek(ms) {
  const d = new Date(ms); d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const y = d.getUTCFullYear(), w = Math.ceil(((d - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
function newSerial() {
  const b = crypto.randomBytes(8);
  let s = ''; for (const x of b) s += ALPHABET[x % ALPHABET.length];
  return `TR-${s.slice(0, 4)}-${s.slice(4)}`;
}
const cleanName = n => String(n || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 24) || 'Anonymous driver';

function open(file) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  try { db.exec('ALTER TABLE accounts ADD COLUMN strikes INTEGER NOT NULL DEFAULT 0'); } catch {}
  for (const c of ['del_key TEXT', 'gave TEXT']) try { db.exec(`ALTER TABLE reports ADD COLUMN ${c}`); } catch {} // older files
  const q = {
    insAcct: db.prepare('INSERT INTO accounts (serial, nickname, created_day) VALUES (?, ?, ?)'),
    getAcct: db.prepare('SELECT serial, nickname, created_day FROM accounts WHERE serial = ?'),
    renAcct: db.prepare('UPDATE accounts SET nickname = ? WHERE serial = ?'),
    delAcct: db.prepare('DELETE FROM accounts WHERE serial = ?'),
    strikes: db.prepare('SELECT strikes FROM accounts WHERE serial = ?'),
    addStrikes: db.prepare('UPDATE accounts SET strikes = strikes + ? WHERE serial = ?'),
    zeroStrikes: db.prepare('UPDATE accounts SET strikes = 0 WHERE serial = ?'),
    getStretch: db.prepare('SELECT d, avg, lim FROM stretches WHERE serial = ? AND a = ? AND b = ?'),
    insStretch: db.prepare('INSERT INTO stretches (serial, a, b, d, avg, lim, n) VALUES (?, ?, ?, ?, ?, ?, 1)'),
    updStretch: db.prepare('UPDATE stretches SET d = ?, avg = ?, lim = ?, n = n + 1 WHERE serial = ? AND a = ? AND b = ?'),
    listStretches: db.prepare('SELECT a AS "from", b AS "to", d, avg, lim, typ, n FROM stretches WHERE serial = ?'),
    typStretch: db.prepare('UPDATE stretches SET typ = ? WHERE serial = ? AND a = ? AND b = ?'),
    delStretches: db.prepare('DELETE FROM stretches WHERE serial = ?'),
    unlink: db.prepare('UPDATE reports SET reporter = NULL WHERE reporter = ?'),
    insRep: db.prepare('INSERT INTO reports (lat, lng, type, t, town, reporter, del_key, gave) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
    getDel: db.prepare('SELECT id, gave FROM reports WHERE id = ? AND del_key = ?'),
    delRep: db.prepare('DELETE FROM reports WHERE id = ?'),
    unConf: db.prepare('UPDATE reports SET confirmations = MAX(0, confirmations - 1) WHERE id = ?'),
    purgeDel: db.prepare('UPDATE reports SET del_key = NULL, gave = NULL WHERE del_key IS NOT NULL AND t < ?'),
    near: db.prepare(`SELECT id, lat, lng, reporter FROM reports
                      WHERE t >= ? AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?`),
    bumpConf: db.prepare('UPDATE reports SET confirmations = confirmations + 1 WHERE id = ?'),
    stat: db.prepare(`INSERT INTO account_stats (serial, week, town, reports, confirmed) VALUES (?, ?, ?, ?, ?)
                      ON CONFLICT (serial, week, town) DO UPDATE SET reports = reports + excluded.reports, confirmed = confirmed + excluded.confirmed`),
    since: db.prepare('SELECT lat, lng, type, t, town, confirmations FROM reports WHERE t >= ? ORDER BY t DESC LIMIT 20000'),
    purgeRep: db.prepare('UPDATE reports SET reporter = NULL WHERE reporter IS NOT NULL AND t < ?'),
    purgeOld: db.prepare('DELETE FROM reports WHERE t < ?'),
    totals: db.prepare(`SELECT COALESCE(SUM(reports),0) reports, COALESCE(SUM(confirmed),0) confirmed, COUNT(DISTINCT town) towns
                        FROM account_stats WHERE serial = ?`),
    topTown: db.prepare(`SELECT town, SUM(reports) n FROM account_stats WHERE serial = ? GROUP BY town ORDER BY n DESC LIMIT 1`),
    weekRow: db.prepare(`SELECT COALESCE(SUM(reports),0) reports, COALESCE(SUM(confirmed),0) confirmed FROM account_stats WHERE serial = ? AND week = ?`),
    board: db.prepare(`SELECT a.nickname, SUM(s.confirmed) confirmed, SUM(s.reports) reports
                       FROM account_stats s JOIN accounts a USING (serial)
                       WHERE s.week = ? AND (? IS NULL OR s.town = ?)
                       GROUP BY s.serial ORDER BY confirmed DESC, reports DESC LIMIT 20`),
    cells: db.prepare('SELECT lat, lng, stops, speeding_pct, bins FROM hotspot_cells'),
    stopCells: db.prepare(`SELECT ROUND(lat, 2) lat, ROUND(lng, 2) lng, COUNT(*) n FROM reports WHERE type IN ('stop', 'roadside') AND t >= ? GROUP BY 1, 2`),
    insCell: db.prepare(`INSERT INTO hotspot_cells (lat, lng, stops, speeding_pct, bins, source) VALUES (?, ?, ?, ?, ?, ?)
                         ON CONFLICT (lat, lng, source) DO UPDATE SET stops = excluded.stops, speeding_pct = excluded.speeding_pct, bins = excluded.bins`),
    counts: db.prepare(`SELECT (SELECT COUNT(*) FROM accounts) accounts, (SELECT COUNT(*) FROM reports) reports,
                        (SELECT COUNT(*) FROM reports WHERE reporter IS NOT NULL) linked, (SELECT COUNT(*) FROM hotspot_cells) cells`),
  };

  const api = {
    createAccount(nickname, wanted) { // the app may pick its own code so it can show it before the account exists
      for (let i = 0; i < 5; i++) {
        const serial = i === 0 && /^TR-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/.test(wanted || '') ? wanted : newSerial();
        try { q.insAcct.run(serial, cleanName(nickname), new Date().toISOString().slice(0, 10)); return { serial, nickname: cleanName(nickname) }; }
        catch (e) { if (!/UNIQUE/.test(e.message)) throw e; }
      }
      throw new Error('could not create account');
    },
    recordTrip(serial, segs, strikes) { // merge a finished drive: keep the highest average, count the trips, add strikes
      if (!api.account(serial)) return null;
      const num = x => Number.isFinite(+x) && +x >= 0 && +x < 1e7 ? +x : null, town = x => String(x || '').slice(0, 40);
      const before = q.strikes.get(serial).strikes;
      db.exec('BEGIN');
      try {
        for (const g of (Array.isArray(segs) ? segs : []).slice(0, 50)) {
          const a = town(g.from), b = town(g.to), d = num(g.d), avg = num(g.avg), lim = num(g.lim);
          if (!a || !b || d == null || avg == null || avg > 250) continue;
          const row = q.getStretch.get(serial, a, b);
          if (!row) q.insStretch.run(serial, a, b, d, avg, lim);
          else q.updStretch.run(avg > row.avg ? d : row.d, Math.max(avg, row.avg), avg > row.avg ? lim : row.lim, serial, a, b);
        }
        q.addStrikes.run(Math.min(Math.max(+strikes | 0, 0), 20), serial);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      const now = q.strikes.get(serial).strikes;
      return { ...api.warnings(serial), firstUnlock: before < 3 && now >= 3 };
    },
    warnings(serial) { // the record is only released once 3 strikes have unlocked it
      const s = q.strikes.get(serial); if (!s) return null;
      const unlocked = s.strikes >= 3;
      return { unlocked, strikes: s.strikes, stretches: unlocked ? q.listStretches.all(serial) : [] };
    },
    setTyp(serial, a, b, typ) { if (Number.isFinite(+typ) && +typ > 0 && +typ < 250) q.typStretch.run(+typ, serial, String(a), String(b)); return api.warnings(serial); },
    clearWarnings(serial) { q.delStretches.run(serial); q.zeroStrikes.run(serial); return api.warnings(serial); },
    account: serial => q.getAcct.get(String(serial || '')) || null,
    rename(serial, nickname) { q.renAcct.run(cleanName(nickname), serial); return api.account(serial); },
    deleteAccount(serial) { q.unlink.run(serial); q.delStretches.run(serial); return q.delAcct.run(serial).changes > 0; },

    addReport(r, serial) {
      const ok = typeof r.lat === 'number' && typeof r.lng === 'number' && Math.abs(r.lat) <= 90 && Math.abs(r.lng) <= 180 && ['seen', 'stop', 'roadside', 'crash'].includes(r.type);
      if (!ok) return null;
      const t = Math.min(Date.now(), Number(r.t) || Date.now());
      if (Date.now() - t > 24 * HOUR) return null; // only fresh reports
      const lat = +r.lat.toFixed(4), lng = +r.lng.toFixed(4), town = nearestTown(lat, lng), week = isoWeek(t);
      const acct = serial && api.account(serial) ? serial : null;
      // does this confirm someone else's recent report?
      const dLat = CONFIRM_RADIUS / 111000, dLng = dLat / Math.cos(rad(lat));
      let confirmedOthers = 0; const gave = [];
      for (const o of q.near.all(t - CONFIRM_WINDOW, lat - dLat, lat + dLat, lng - dLng, lng + dLng)) {
        if (dist([lat, lng], [o.lat, o.lng]) > CONFIRM_RADIUS || (acct && o.reporter === acct)) continue; // can't confirm yourself
        q.bumpConf.run(o.id); confirmedOthers++; gave.push(o.id);
        if (o.reporter && o.reporter !== acct) q.stat.run(o.reporter, week, nearestTown(o.lat, o.lng), 0, 1);
      }
      const key = crypto.randomBytes(12).toString('base64url');
      const id = Number(q.insRep.run(lat, lng, r.type, t, town, acct, key, JSON.stringify(gave)).lastInsertRowid);
      if (acct) q.stat.run(acct, week, town, 1, 0);
      return { id, key, town, confirmedOthers };
    },
    removeReport(id, key) { // "there wasn't a cop there after all": delete it and take back the confirmations it gave
      const row = q.getDel.get(Number(id), String(key || '')); if (!row) return false;
      for (const o of JSON.parse(row.gave || '[]')) q.unConf.run(o);
      q.delRep.run(row.id); return true;
    },
    reportsSince: since => q.since.all(Number(since) || 0),

    me(serial) {
      const a = api.account(serial); if (!a) return null;
      const tot = q.totals.get(serial), top = q.topTown.get(serial), wk = q.weekRow.get(serial, isoWeek(Date.now()));
      const s = { reports: tot.reports, confirmed: tot.confirmed, towns: tot.towns, topTown: top?.town || null, topTownCount: top?.n || 0 };
      const board = top ? q.board.all(isoWeek(Date.now()), top.town, top.town) : [];
      const rank = board.findIndex(b => b.nickname === a.nickname) + 1 || null;
      return { ...a, stats: s, week: wk, rankInTopTown: rank,
        badges: BADGES.map(b => ({ id: b.id, name: b.name, hint: b.hint, earned: b.need(s) })) };
    },
    leaderboard: (town, week) => q.board.all(week || isoWeek(Date.now()), town || null, town || null),

    hotspots() { // historical cells + "pulled over" reports from the last 2 years, in the app's format
      const m = new Map();
      for (const c of q.cells.all()) {
        const k = c.lat + ',' + c.lng, o = m.get(k);
        if (o) { o[2] += c.stops; } else m.set(k, [c.lat, c.lng, c.stops, c.speeding_pct, c.bins ? JSON.parse(c.bins) : null]);
      }
      for (const c of q.stopCells.all(Date.now() - 2 * 365 * 24 * HOUR)) {
        const k = c.lat + ',' + c.lng, o = m.get(k);
        if (o) o[2] += c.n; else m.set(k, [c.lat, c.lng, c.n, 0, null]);
      }
      const cells = [...m.values()].sort((a, b) => b[2] - a[2]);
      return { meta: { sample: false, source: 'Cannonball database', cells: cells.length, max_stops: cells[0]?.[2] || 0 }, cells };
    },
    importCells(json, source) {
      db.exec('BEGIN');
      try { for (const c of json.cells) q.insCell.run(c[0], c[1], c[2], c[3] || 0, c[4] ? JSON.stringify(c[4]) : null, source); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
      return json.cells.length;
    },
    purge() {
      const a = q.purgeRep.run(Date.now() - KEEP_REPORTER).changes; q.purgeDel.run(Date.now() - 12 * HOUR);
      const b = q.purgeOld.run(Date.now() - KEEP_REPORTS).changes;
      return { unlinked: a, deleted: b };
    },
    counts: () => q.counts.get(),
    close: () => db.close(),
  };
  return api;
}

module.exports = { open, isoWeek, newSerial, BADGES };

if (require.main === module) {
  const [cmd, file, source] = process.argv.slice(2);
  const db = open(process.env.DB || path.join(__dirname, 'trapradar.db'));
  if (cmd === 'import') {
    const json = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (json.meta?.sample) console.warn('warning: this file is SAMPLE data');
    console.log(`imported ${db.importCells(json, source || path.basename(file))} cells`);
  } else if (cmd === 'stats') console.log(db.counts());
  else console.log('usage: node server/db.js import <hotspots.json> [source] | stats');
}
