'use strict';
// Run with: node --test server/test.js   (no dependencies; starts its own server on a spare port with a throwaway database)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const PORT = 8800 + Math.floor(Math.random() * 100), BASE = `http://localhost:${PORT}`, TOKEN = 'test-key';
let proc, dir;
const call = (p, { method = 'GET', body, account } = {}) => fetch(`${BASE}${p}${p.includes('?') ? '&' : '?'}token=${TOKEN}`, {
  method, headers: { 'Content-Type': 'application/json', ...(account ? { 'X-Account': account } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ status: r.status, json: await r.json().catch(() => null) }));

before(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'cannonball-'));
  proc = spawn('node', ['--no-warnings', path.join(__dirname, 'server.js')], { env: { ...process.env, DB: path.join(dir, 't.db'), TOKEN, PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(`${BASE}/health`)).ok) return; } catch {} await new Promise(r => setTimeout(r, 100)); }
  throw new Error('server did not start');
});
after(() => { proc.kill(); rmSync(dir, { recursive: true, force: true }); });

test('rejects requests without the key', async () => {
  assert.equal((await fetch(`${BASE}/reports`)).status, 401);
  assert.equal((await fetch(`${BASE}/reports?token=wrong`)).status, 401);
});

test('creates an account with a chosen code, and refuses a malformed one', async () => {
  const ok = await call('/account', { method: 'POST', body: { nickname: 'Test Mango', serial: 'TR-ABCD-EFGH' } });
  assert.equal(ok.json.serial, 'TR-ABCD-EFGH');
  const bad = await call('/account', { method: 'POST', body: { nickname: 'x', serial: 'nope' } });
  assert.match(bad.json.serial, /^TR-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
});

test('the Warnings record stays locked until three strikes', async () => {
  const { json: a } = await call('/account', { method: 'POST', body: { nickname: 'Locked' } });
  const seg = [{ from: 'Giddings', to: 'Brenham', d: 40000, avg: 80, lim: 75 }];
  let r = await call('/trip', { method: 'POST', account: a.serial, body: { segs: seg, strikes: 1 } });
  assert.equal(r.json.unlocked, false); assert.deepEqual(r.json.stretches, []);
  r = await call('/trip', { method: 'POST', account: a.serial, body: { segs: seg, strikes: 2 } });
  assert.equal(r.json.unlocked, true); assert.equal(r.json.firstUnlock, true);
  assert.equal(r.json.stretches[0].n, 2);
  r = await call('/warnings/clear', { method: 'POST', account: a.serial, body: {} });
  assert.equal(r.json.unlocked, false); assert.equal(r.json.strikes, 0);
});

test('a source cannot confirm its own report', async () => {
  const first = await call('/report', { method: 'POST', body: { lat: 30.17, lng: -96.4, type: 'seen' } });
  const again = await call('/report', { method: 'POST', body: { lat: 30.1701, lng: -96.4001, type: 'seen' } });
  assert.ok(first.json.id); assert.equal(again.json.dup, true);
});

test('deleting an account removes its stretches', async () => {
  const { json: a } = await call('/account', { method: 'POST', body: { nickname: 'Gone' } });
  await call('/trip', { method: 'POST', account: a.serial, body: { segs: [{ from: 'A', to: 'B', d: 1000, avg: 50 }], strikes: 3 } });
  assert.equal((await call('/account', { method: 'POST', account: a.serial, body: { delete: true } })).json.ok, true);
  assert.equal((await call('/warnings', { account: a.serial })).status, 404);
});
